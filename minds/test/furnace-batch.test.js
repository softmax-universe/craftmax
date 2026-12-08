import test from 'node:test';
import assert from 'node:assert/strict';
import {initialFurnaceBatch,furnaceBatchStep} from '../crafting/furnace.js';
import {runSmeltBatch} from '../../client-adapter/survival-smelt.mjs';
const pos={x:1,y:64,z:2},raw='minecraft:raw_iron',iron='minecraft:iron_ingot',coal='minecraft:coal';
const fresh=()=>initialFurnaceBatch({furnacePos:pos,inputItem:raw,outputItem:iron,count:9});
const stack=(slot,item,count)=>({slot,item,count});
function harness() {
  let memory=fresh(),actions=[];
  const send=event=>{const out=furnaceBatchStep(event,memory);memory=JSON.parse(JSON.stringify(out.memory));actions=out.actions;return actions[0];};
  const view=(items,inventory,extra={})=>send({kind:'mc.result',correlation_id:memory.readId,payload:{status:'done',code:'container_viewed',evidence:{furnacePos:pos,authorized:true,exclusive:true,items,inventory,...extra}}});
  return {send,view,get memory(){return memory;},get actions(){return actions;}};
}
const carried=(n=9,f=2,o=0)=>[...(n?[stack(9,raw,n)]:[]),...(f?[stack(10,coal,f)]:[]),...(o?[stack(11,iron,o)]:[])];
test('input, burn-tick coal removal, partial outputs, and total collection conserve one batch',()=>{
  const h=harness();assert.equal(h.send({kind:'resume',quiescent:true}).kind,'mc.view_container');
  const input=h.view([],carried());assert.equal(input.kind,'furnace.input');
  h.send({kind:'transfer.result',correlation_id:input.correlation_id});
  const fuel=h.view([stack(0,raw,9)],carried(0));assert.equal(fuel.payload.count,2);
  h.send({kind:'transfer.result',correlation_id:fuel.correlation_id});
  // First coal has disappeared into burn time; it is still submitted fuel.
  assert.equal(h.view([stack(0,raw,9),stack(1,coal,1)],[]),undefined);
  assert.equal(h.memory.fuelSubmitted,2);assert.equal(h.memory.fuelBudget,2);
  h.send({kind:'poll'});
  const take=h.view([stack(0,raw,5),stack(2,iron,4)],[]);assert.equal(take.kind,'furnace.collect');
  h.send({kind:'transfer.result',correlation_id:take.correlation_id});
  h.view([stack(0,raw,5)],carried(0,0,4));assert.equal(h.memory.collectedCount,4);
  h.send({kind:'poll'});const last=h.view([stack(2,iron,5)],carried(0,0,4));
  h.send({kind:'transfer.result',correlation_id:last.correlation_id});h.view([],carried(0,0,9));
  assert.equal(h.memory.status,'done');assert.equal(h.memory.submittedCount,9);assert.equal(h.memory.collectedCount,9);
});
test('lost fuel ACK and JSON restart use inventory debit, never refill empty burning slot',()=>{
  const h=harness();h.send({kind:'resume',quiescent:true});let a=h.view([],carried());
  h.send({kind:'transfer.result',correlation_id:a.correlation_id});a=h.view([stack(0,raw,9)],carried(0));
  assert.equal(a.kind,'furnace.fuel');h.send({kind:'disconnect'});assert.equal(h.memory.pending.kind,'furnace.fuel');
  h.send({kind:'resume',quiescent:true});const action=h.view([stack(0,raw,8),stack(2,iron,1)],[]);
  assert.equal(action.kind,'furnace.collect');assert.equal(h.memory.fuelSubmitted,2);
});
test('disconnect before input dispatch reconciles zero and feeds once; late ACK ignored',()=>{
  const h=harness();h.send({kind:'resume',quiescent:true});const old=h.view([],carried());h.send({kind:'disconnect'});
  h.send({kind:'resume',quiescent:true});const a=h.view([],carried());assert.equal(a.kind,'furnace.input');
  h.send({kind:'transfer.result',correlation_id:old.correlation_id});assert.equal(h.actions.length,0);
  h.send({kind:'transfer.result',correlation_id:a.correlation_id});h.view([stack(0,raw,9)],carried(0));
  assert.equal(h.memory.submittedCount,9);
});
test('lost collection ACK is reconciled even when more output finishes while disconnected',()=>{
  const h=harness();h.send({kind:'resume',quiescent:true});let a=h.view([],carried());h.send({kind:'transfer.result',correlation_id:a.correlation_id});
  a=h.view([stack(0,raw,9)],carried(0));h.send({kind:'transfer.result',correlation_id:a.correlation_id});h.view([stack(0,raw,9)],[]);
  h.send({kind:'poll'});h.view([stack(0,raw,5),stack(2,iron,4)],[]);h.send({kind:'disconnect'});h.send({kind:'resume',quiescent:true});
  a=h.view([stack(2,iron,5)],carried(0,0,4));assert.equal(h.memory.collectedCount,4);assert.equal(a.payload.count,5);
});
test('fresh reads, authorization, custody, metadata and conservation fail closed',()=>{
  for(const extra of [{authorized:false},{exclusive:false},{furnacePos:{...pos,x:3}},{inventory:[{...stack(9,raw,9),components:{name:'mine'}}]},{items:[stack(2,iron,1)]}]) {
    const h=harness();h.send({kind:'resume',quiescent:true});h.view([],carried(),extra);assert.equal(h.memory.status,'blocked');assert.equal(h.actions.length,0);
  }
  const h=harness();h.send({kind:'resume',quiescent:true});const id=h.memory.readId;
  h.send({kind:'mc.result',correlation_id:'stale',payload:{}});assert.equal(h.memory.readId,id);
});
test('concrete missing ingredient and fuel blocker retain target batch',()=>{
  const h=harness();h.send({kind:'resume',quiescent:true});h.view([],carried(2));
  assert.deepEqual(h.memory.blocker,{code:'missing_ingredient',item:raw,count:7});assert.equal(h.memory.inputItem,raw);assert.equal(h.memory.count,9);
});
test('adapter host persists intent before effects and resumes lost native transfer response',async()=>{
  let saved=fresh(),input=9,fuel=2,output=0,invRaw=9,invCoal=2,invIron=0,feeds=0,disconnect=true;
  input=0;
  const host={save:async m=>{saved=JSON.parse(JSON.stringify(m));},quiesce:async()=>true,
    view:async a=>{assert.equal(a.kind,'mc.view_container');return {status:'done',code:'container_viewed',evidence:{furnacePos:pos,authorized:true,exclusive:true,
      items:[...(input?[stack(0,raw,input)]:[]),...(output?[stack(2,iron,output)]:[])],inventory:carried(invRaw,invCoal,invIron)}};},
    transfer:async a=>{assert.equal(saved.pending.id,a.correlation_id);
      if(a.kind==='furnace.input'){input+=a.payload.count;invRaw-=a.payload.count;}
      else if(a.kind==='furnace.fuel'){feeds++;invCoal-=a.payload.count;fuel=0;if(disconnect){disconnect=false;throw Error('disconnected after effect');}}
      else {output-=a.payload.count;invIron+=a.payload.count;}
    }};
  await assert.rejects(runSmeltBatch({...host,memory:saved}),/disconnected/);
  assert.equal(saved.pending.kind,'furnace.fuel');
  const waiting=await runSmeltBatch({...host,memory:saved});assert.equal(waiting.fuelSubmitted,2);assert.equal(feeds,1);assert.equal(fuel,0);
  input=0;output=9;
  const done=await runSmeltBatch({...host,memory:saved});assert.equal(done.status,'done');assert.equal(invIron,9);assert.equal(feeds,1);
});
test('adapter refuses non-quiescent old writer before reads, writes or checkpoint',async()=>{
  const deny=()=>assert.fail('unexpected effect');
  await assert.rejects(runSmeltBatch({memory:fresh(),quiesce:async()=>false,save:deny,view:deny,transfer:deny}),/not quiescent/);
});
for (const phase of ['input','fuel']) test(`late ${phase} ACK cannot bypass disconnected quiescence`,()=>{
  const h=harness();h.send({kind:'resume',quiescent:true});let a=h.view([],carried());
  if(phase==='fuel'){h.send({kind:'transfer.result',correlation_id:a.correlation_id});a=h.view([stack(0,raw,9)],carried(0));}
  h.send({kind:'poll'});assert.equal(h.actions.length,0);
  h.send({kind:'disconnect'});
  h.send({kind:'transfer.result',correlation_id:a.correlation_id});assert.equal(h.actions.length,0);
  h.send({kind:'resume'});assert.equal(h.actions.length,0);
  h.send({kind:'poll'});assert.equal(h.actions.length,0);
  assert.equal(h.memory.status,'disconnected');assert.equal(h.memory.pending.id,a.correlation_id);
  assert.equal(h.send({kind:'resume',quiescent:true}).kind,'mc.view_container');
});

test('disconnect never resets blocked or completed journal status',()=>{
  const h=harness();h.send({kind:'resume',quiescent:true});h.view([],carried(),{exclusive:false});
  const blocked=h.memory.blocker;
  h.send({kind:'disconnect'});h.send({kind:'resume',quiescent:true});
  assert.equal(h.memory.status,'blocked');assert.deepEqual(h.memory.blocker,blocked);assert.equal(h.actions.length,0);
  const done={...fresh(),status:'done',submittedCount:9,collectedCount:9};
  const out=furnaceBatchStep({kind:'disconnect'},done);
  assert.equal(out.memory.status,'done');assert.equal(furnaceBatchStep({kind:'resume',quiescent:true},out.memory).actions.length,0);
});
