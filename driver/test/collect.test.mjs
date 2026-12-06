import {test} from 'node:test';
import assert from 'node:assert/strict';
import {executeOptional} from '../src/optional-acts.mjs';
import {collectPlan} from '../src/collect.mjs';
const block='minecraft:dirt';
const body={body:'h_test',capabilities:{ops:['mc.query','mc.dig']}};
const pos=x=>({x,y:1,z:0});
const change=x=>({pos:pos(x),from:block,to:'minecraft:air'});
const done=(code,evidence,note='')=>({result:{status:'done',code,note,evidence}});
function connector({fail,late=false}={}) {
  const calls=[];
  return {calls,async act(op,b,args) {
    calls.push([op,args]);
    if(op==='mc.query')return done('queried',{what:'nearest_blocks',blocks:[{pos:pos(1),block},{pos:pos(0),block},{pos:pos(-1),block:'minecraft:stone'}]});
    if(args.x===1&&fail)return {result:{status:'rejected',code:fail,note:'refused',evidence:{}}};
    if(late)await new Promise(r=>setTimeout(r,2100));
    return done('broken',{changed:[change(args.x)],held:{item:block,count:args.x+1}});
  }};
}
test('collect snapshot order/dedupe/bound is deterministic',()=>{
  assert.deepEqual(collectPlan([{pos:pos(1),block},{pos:pos(0),block},{pos:pos(1),block}],block),[pos(0),pos(1)]);
  assert.equal(collectPlan(Array.from({length:256},(_,x)=>({pos:pos(x),block})),block).length,96);
});
test('required collect selects only matching blocks and respects count',async()=>{
  const c=connector();const r=await executeOptional(c,body,'mc.collect',{block,count:1});
  assert.equal(r.code,'collected');assert.equal(r.evidence.completed,1);assert.deepEqual(c.calls.map(c=>c[0]),['mc.query','mc.dig']);
  assert.deepEqual(c.calls[1][1],{...pos(0),expectedBlock:block});
});
test('collect reports shortfall and foreign skip without invented inventory gains',async()=>{
  const c=connector({fail:'not_in_claim'});const r=await executeOptional(c,body,'mc.collect',{block,count:3});
  assert.equal(r.status,'done');assert.equal(r.evidence.completed,1);assert.match(r.note,/1 of 3/);
  assert.deepEqual(r.evidence.skipped,[{pos:pos(1),code:'not_in_claim'}]);
});
test('collect normalizes primitive refusal and retains confirmed evidence',async()=>{
  const r=await executeOptional(connector({fail:'inventory_full'}),body,'mc.collect',{block,count:3});
  assert.equal(r.status,'failed');assert.equal(r.code,'interrupted');assert.equal(r.evidence.completed,1);assert.match(r.note,/inventory_full/);
});
test('collect native advertisement dispatches once, refusal never falls back',async()=>{
  const calls=[];const c={async act(op){calls.push(op);return {result:{status:'rejected',code:'busy',note:'busy',evidence:{}}};}};
  const r=await executeOptional(c,{...body,capabilities:{ops:['mc.collect']}},'mc.collect',{block,count:1});
  assert.equal(r.code,'busy');assert.deepEqual(calls,['mc.collect']);
});
test('collect rejects native overcount, mismatched block, duplicate and contradictory primitive receipts',async()=>{
  for(const changes of [[change(0),change(1)],[{...change(0),from:'minecraft:stone'}],[change(0),change(0)]]) {
    await assert.rejects(executeOptional({act:async()=>done('collected',{changed:changes,skipped:[],completed:changes.length})},
      {...body,capabilities:{ops:['mc.collect']}},'mc.collect',{block,count:1}),/invalid collect/);
  }
  const c=connector();const act=c.act.bind(c);c.act=async(...args)=>args[0]==='mc.dig'?done('broken',{changed:[change(99)],held:null}):act(...args);
  await assert.rejects(executeOptional(c,body,'mc.collect',{block,count:1}),e=>e.evidence.completed===0);
});
test('collect late final receipt times out but preserves confirmed mutation',async()=>{
  const r=await executeOptional(connector({late:true}),body,'mc.collect',{block,count:1},{deadline_s:2});
  assert.equal(r.status,'timed_out');assert.equal(r.evidence.completed,1);
});
test('collect one-second budget dispatches nothing; invalid input and paced fallback refused',async()=>{
  const c=connector();assert.equal((await executeOptional(c,body,'mc.collect',{block,count:1},{deadline_s:1})).code,'deadline');
  assert.deepEqual(c.calls,[]);
  await assert.rejects(executeOptional(c,body,'mc.collect',{block,count:65}),/invalid collect args/);
  await assert.rejects(executeOptional({...c,pace:true},body,'mc.collect',{block,count:1}),/unpaced/);
});
test('give remains unsupported without dispatch or mutation even if a descriptor claims support',async()=>{
  const c={act:()=>assert.fail('give must not dispatch an unfrozen transfer')};
  for(const ops of [[],['mc.give']])assert.deepEqual(await executeOptional(c,{...body,capabilities:{ops}},'mc.give',{item:block,count:1}),
    {status:'rejected',code:'unsupported',note:'Owner-transfer primitive not frozen.',evidence:{}});
});
