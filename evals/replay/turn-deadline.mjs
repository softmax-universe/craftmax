// Offline authored timing replay, not live inference or Paper evidence.
import {createModelPort, scriptedBackend} from '../../minds/model-port/index.js';
import {initialMemory as instructionMemory, step as instructionStep} from '../../minds/instructions/index.js';
import {initialMemory as replyMemory, step as replyStep} from '../../minds/replies/index.js';
import {FakeClock} from '../../minds/test-support/stream-clock.js';
import {body, owner, context, heard, move} from '../instructions/cases.mjs';

// Recorded fake: an authored valid job becomes available after 30 seconds.
// It deliberately ignores abort so the port, not provider cooperation, fences it.
export const stalledTurn = Object.freeze({delayMs:30_000, reply:move()});
export async function turnDeadlineAudit({entrypoint='instructions', deadlineMs=1_000,
  recording=stalledTurn, reject=false, cancel=null}={}) {
  if (!['instructions','replies'].includes(entrypoint)) throw new TypeError('Unknown mind');
  if (!Number.isSafeInteger(recording.delayMs) || recording.delayMs<0) throw new TypeError('Invalid recorded delay');
  if (cancel!==null && !['stop','custody'].includes(cancel)) throw new TypeError('Unknown cancellation');
  const clock=new FakeClock(), controller=new AbortController();
  const step=entrypoint==='instructions'?instructionStep:replyStep;
  const policy={data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:{minor:120,adult:320}};
  let memory=entrypoint==='instructions'?instructionMemory(body,owner,context):replyMemory(body,owner,context,policy);
  const actions=[], events=[], calls=[];
  const deliver=event=>{
    const out=step(event,memory);memory=out.memory;actions.push(...out.actions);
    return out;
  };
  const out=deliver(heard('deadline-turn','Move stone from source to target.'));
  const request=out.actions.find(a=>a.kind==='llm.complete');
  if (!request || out.actions.length!==1) throw new Error('Expected exactly one model request');
  let providerSignal, providerSettled=false, deliveryTime=null;
  const port=createModelPort({mode:'live',clock,maxWallMs:deadlineMs,maxRetries:0,
    usageLogger:{record() {}},backend:scriptedBackend((input, options)=>{
      calls.push(structuredClone(input));providerSignal=options.signal;
      return new Promise((resolve,rejectReply)=>clock.setTimeout(()=>{
        providerSettled=true;
        if (reject) rejectReply(new Error('Authored late provider rejection'));
        else resolve(structuredClone(recording.reply));
      },recording.delayMs));
    })});
  const pending=port.dispatch(request,{signal:controller.signal}).then(event=>{
    deliveryTime=clock.now();events.push(event);deliver({...event,body});return event;
  });
  await clock.flush();
  let cancellationActions=[];
  if (cancel) {
    await clock.advance(Math.min(100,Math.floor(deadlineMs/2)));
    // Trusted host cancellation invalidates reducer custody and aborts model I/O.
    cancellationActions=deliver({kind:cancel==='stop'?'instruction.cancel':'body.gone',body,payload:{}}).actions;
    controller.abort();await clock.flush();
  } else await clock.advance(deadlineMs);
  // Never await an unbounded broken dispatch: report missing deadline delivery.
  const beforeLate={deliveryTime,events:structuredClone(events),actions:structuredClone(actions),
    providerSettled,aborted:providerSignal?.aborted??false};
  await clock.advance(Math.max(0,recording.delayMs-clock.now()));
  // Allow Node's unhandled-rejection turn to run (the test runner treats one as failure).
  await new Promise(resolve=>setImmediate(resolve));
  await clock.flush();
  if (events.length) await pending;
  // Independently probe reducer fencing too: even a host delivering a stale
  // successful envelope cannot revive the timed-out/cancelled instruction.
  const staleActions=deliver({kind:'llm.reply',body,correlation_id:request.correlation_id,
    payload:{reply:structuredClone(recording.reply)}}).actions;
  const grounding=entrypoint==='instructions'?memory:memory.grounding;
  return {beforeLate,deliveryTime,events,actions,calls,cancellationActions,staleActions,
    providerSettled,timers:clock.timers.size,job:grounding.core.job,pending:grounding.pending};
}
