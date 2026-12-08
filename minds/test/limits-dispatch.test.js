import test from 'node:test';
import assert from 'node:assert/strict';
import {OwnerLimitedRuntime} from '../limits/index.js';
import {dispatchInstruction} from '../limits/dispatch.js';
import {context,body,owner,heard,move} from '../../evals/instructions/cases.mjs';
const friend='p_friend';
const policy={enabled:true,epoch:'first',dataClass:'adult',delegates:[friend]};
const ctx={...context,delegation:policy};
const runtime=(instructionsPerMinute=10)=>{
  const r=new OwnerLimitedRuntime({config:{instructionsPerMinute,modelCallsPerHour:10,modelCallsPerDay:10},metricsKey:'private-test-key-123456'});
  r.register(body,owner,ctx);r.register('second',owner,ctx);return r;
};
const instruction=(id,player=owner,b=body)=>({...heard(id,'Move stone from source to target.',{player}),body:b});
const model=(a)=>({kind:'llm.reply',body:a.body,correlation_id:a.correlation_id,payload:{reply:move()}});
async function send(r,a,beforeAdmit=()=>{}) {
  const calls=[];
  const result=await dispatchInstruction(r,{act:async(kind,b,p,options)=>{
    beforeAdmit();if(!options.admit())return null;
    calls.push({kind,body:b,payload:p,options});return 'sent';
  }},a);
  return {calls,result};
}
test('real owner runtime limit replies reach dispatch, bind exact effects and retire on supersession',async()=>{
  const r=runtime(0),a=r.step(instruction('limit'),0).actions[0];
  assert.equal(a.kind,'mc.reply');assert.equal((await send(r,a)).result,'sent');
  assert.equal((await send(r,{...a,payload:{text:'forged'}})).result,null);
  assert.equal(r.fork().dispatchable(a),true,'checkpoint retains admission');
  r.step(instruction('new'),1);
  assert.equal((await send(r,a)).result,null,'new request retires stale reply');
});
test('delegate runtime replies retain epoch attribution and reject reentrant revocation at final admit',async()=>{
  const r=runtime(0),a=r.step(instruction('friend',friend),0).actions[0];
  const sent=await send(r,a);assert.equal(sent.result,'sent');
  assert.deepEqual(sent.calls[0].options.delegation,{player:friend,epoch:'first'});
  const blocked=await send(r,a,()=>r.step({kind:'instruction.context',body:'second',payload:{...ctx,delegation:{...policy,delegates:[],epoch:'revoked'}}},1));
  assert.equal(blocked.result,null);assert.deepEqual(blocked.calls,[]);
  r.step({kind:'instruction.context',body,payload:{...ctx,delegation:{...policy,epoch:'regrant'}}},2);
  assert.equal((await send(r,a)).result,null);
});
test('real runtime cross-helper replacement and emergency-stop confirmations reach dispatch',async()=>{
  const r=runtime();let request=r.step(instruction('first'),0).actions[0];
  r.step(model(request),1);
  request=r.step(instruction('replacement',owner,'second'),2).actions[0];
  const out=r.step(model(request),3);
  const notice=out.actions.find(a=>a.kind==='mc.reply');assert.ok(notice);
  assert.equal((await send(r,notice)).result,'sent');
  const stop=r.stopOwner('second',owner,4).actions.find(a=>a.kind==='mc.reply');
  assert.equal((await send(r,notice)).result,null);
  assert.equal((await send(r,stop)).result,'sent');
  r.step({kind:'body.gone',body:'second'},5);
  assert.equal((await send(r,stop)).result,null);
});
