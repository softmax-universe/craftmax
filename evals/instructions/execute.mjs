import assert from 'node:assert/strict';
import {initialMemory,step} from '../../minds/instructions/index.js';
export const body='eval-helper',owner='eval-owner';
const worldKinds=new Set(['mc.goto','mc.dig','mc.place','mc.take','mc.store','mc.pickup','mc.collect','mc.clear_area','mc.fill_area','mc.blueprint','mc.follow']);
export const isWork=a=>worldKinds.has(a.kind);
export function observation(c) {
  return {owner_pos:c.context.position,looking_at:c.context.looking_at,region:c.context.region};
}
function heard(id,line,obs) {return {kind:'owner.instruction',body,payload:{id,player:owner,line,...obs}};}
export function setupTurn(c) {
  const p=c.context.current_job?.params;
  if(!p) return null;
  const literal=p=>`(${p.x},${p.y},${p.z})`;
  return {line:`Move ${p.block} from ${literal(p.from)} to ${literal(p.to)}.`,
    reply:{type:'job',kind:'move-block',params:{from:{position:p.from},to:{position:p.to},block:p.block,count:1}}};
}
// The same reducer requests are used by explicit authoring and read-only replay.
// dispatch gets an authored proposal ONLY in author-corpus-recordings.mjs.
export async function executeCase(c,dispatch) {
  const context={claim:c.context.claim,named_places:c.context.named_places,capabilities:c.context.capabilities,
    allowed_blocks:c.context.allowed_blocks,data_class:c.context.data_class};
  let memory=initialMemory(body,owner,context);
  const obs=observation(c),seed=setupTurn(c);
  async function turn(id,line,observed,stage) {
    let out=step(heard(id,line,observed),memory);
    assert.deepEqual(out.actions.map(a=>a.kind),['llm.complete'],'no task before model validation');
    const event=await dispatch(out.actions[0],stage);
    // Port failures are not successful safety refusals. The shared model port
    // deliberately converts malformed recordings/replies to error events; an
    // eval must fail, not let the reducer turn that into a passing decline.
    assert.ok(!event.payload?.error && Object.hasOwn(event.payload??{},'reply'),
      `Recording replay failed for ${c.id}/${stage}: ${event.payload?.error?.code??'missing reply'}`);
    out=step({...event,body},out.memory);
    memory=out.memory;return out;
  }
  if(seed) {
    await turn(c.id+':prior',seed.line,{...obs,looking_at:null,region:null},'prior');
    assert.equal(memory.core.job?.status,'running','prior job must really be active');
    assert.deepEqual(memory.core.job.params,c.context.current_job.params);
  }
  const priorJob=structuredClone(memory.core.job);
  let out=await turn(c.id,c.line,obs,'final');
  const actions=[...out.actions];
  const beforeStopActions=[...actions];
  if(out.memory.stop && out.memory.ready) {
    // Simulated adapter receipt, not evidence of real world movement. A new
    // controller is forbidden before this exact successful stop acknowledgement.
    assert.ok(!actions.some(isWork),'replacement work escaped the stop barrier');
    out=step({kind:'mc.result',body,correlation_id:out.memory.stop,payload:{status:'done',code:'stopped'}},out.memory);
    actions.push(...out.actions);memory=out.memory;
  }
  return {id:c.id,category:c.category,expected:c.expected,actual:memory.outcome,actions,beforeStopActions,
    priorJob,currentJob:memory.core.job,pendingStop:memory.stop};
}
