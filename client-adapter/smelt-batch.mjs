// Opt-in host seam for resumable batches, separate from the pinned monolithic
// smeltItem executor. It must never un-fence an interrupted native actor.
import { furnaceBatchStep } from '../minds/crafting/furnace.js';
export { initialFurnaceBatch, furnaceBatchStep } from '../minds/crafting/furnace.js';

// save must durably commit BEFORE returning. view obtains authorized fresh
// mc.view_container + inventory observations; transfer owns slot-specific native
// effects and existing claim/reach/metadata/cursor/deadline fences. quiesce proves
// the previous transport/executor can no longer write. No closure is serialized.
export async function runSmeltBatch({memory,save,view,transfer,quiesce,maxSteps=12}) {
  if (![save,view,transfer,quiesce].every(f=>typeof f==='function') || !Number.isSafeInteger(maxSteps) || maxSteps<1 || maxSteps>64) throw new TypeError('bounded durable smelt host required');
  if (await quiesce(structuredClone(memory)) !== true) throw new Error('previous smelt writer is not quiescent');
  // Always obtain a new read after restart, never await an obsolete correlation.
  let state=structuredClone(memory);state.readId=null;
  let out=furnaceBatchStep({kind:'resume',quiescent:true},state);
  for(let i=0;i<maxSteps;i++) {
    state=out.memory;
    await save(structuredClone(state));
    const action=out.actions[0];
    if (!action) return state;
    if (action.kind==='mc.view_container') {
      const payload=await view(structuredClone(action));
      out=furnaceBatchStep({kind:'mc.result',correlation_id:action.correlation_id,payload},state);
    } else {
      // A rejection/transport exception leaves the pre-effect intent durable.
      // The next invocation reconciles inventory/furnace instead of resending it.
      await transfer(structuredClone(action));
      out=furnaceBatchStep({kind:'transfer.result',correlation_id:action.correlation_id},state);
    }
  }
  // Checkpoint any newly created intent even when this pump hits its work bound.
  // It has not executed yet; the next fresh observation proves a zero delta.
  await save(structuredClone(out.memory));
  return out.memory;
}
