import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step,expandBuild} from '../core/index.js';
const body='bolt';
const params={source:{x:-6,y:78,z:6},shape:'hut',origin:{x:0,y:78,z:0},size:{width:5,depth:5,height:3},block:'minecraft:oak_planks'};
const access=moves=>({moves,inventory_stacks:moves==='walk'?9:1,reach:4,claim:{min:{x:-8,y:0,z:-8},max:{x:7,y:100,z:7}},pos:{x:-4,y:78,z:-4},reserved:expandBuild(params).map(({x,y,z})=>({x,y,z}))});
const binding={createdAtMs:100,claimRevision:'claim-v1'};
const admission={session:'fresh',nowMs:200,maxAgeMs:1000,claimRevision:'claim-v1'};
function rig(moves,reverse=false){
 let memory=initialMemory(body);
 const feed=(kind,payload,correlation_id)=>{const out=step({kind,body,payload,correlation_id},memory);memory=out.memory;return out;};
 for(const payload of reverse?[binding,access(moves)]:[access(moves),binding])feed('build.context',payload);
 return {feed,get memory(){return memory;}};
}
for(const reverse of [false,true])test(`ground access and reconnect authorization remain separate, reverse=${reverse}`,()=>{
 const r=rig('walk',reverse);assert.deepEqual(r.memory.buildContext,access('walk'));assert.deepEqual(r.memory.buildRecoveryContext,binding);
 r.feed('job.start',{id:'hut',kind:'build',params});assert.deepEqual(r.memory.job.recoveryBinding,binding);assert.deepEqual(r.memory.job.pos,access('walk').pos);
 const before=structuredClone(r.memory);r.feed('build.context',{createdAtMs:999,claimRevision:'changed'});r.feed('build.context',access('fly'));assert.deepEqual(r.memory,before);
 r.feed('transport.disconnected',{});const stop=r.feed('body.appeared',admission).actions;assert.deepEqual(stop.map(a=>a.kind),['mc.stop']);
 const out=r.feed('mc.result',{status:'done',code:'stopped'},stop[0].correlation_id);assert.deepEqual(out.actions.map(a=>a.kind),['mc.reply']);assert.equal(r.memory.job.status,'needs-help');
 assert.deepEqual(r.feed('job.tick',{}).actions,[],'stale walking pose cannot reopen work');
});
test('aerial capability context retains the existing fresh-state reconnect path',()=>{
 const r=rig('fly');r.feed('job.start',{id:'hut',kind:'build',params});r.feed('transport.disconnected',{});
 const stop=r.feed('body.appeared',admission).actions[0];const out=r.feed('mc.result',{status:'done',code:'stopped'},stop.correlation_id);
 assert.deepEqual(out.actions.map(a=>[a.kind,a.payload]),[['mc.query',{what:'inventory'}]]);assert.equal(r.memory.job.status,'running');
});
test('multi-stack walking recovery stops before unloading or discarding any stack',()=>{
 const r=rig('walk');const start=r.feed('job.start',{id:'hut',kind:'build',params});
 // Exercise the defensive inventory barrier on a deserialized checkpoint.
 const memory=structuredClone(r.memory);memory.job.reconcileInventory=true;
 const out=step({kind:'mc.result',body,correlation_id:start.actions[0].correlation_id,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[{item:'minecraft:oak_planks',count:2},{item:'minecraft:dirt',count:1}]}}},memory);
 assert.equal(out.memory.job.status,'needs-help');assert.equal(out.memory.job.failure.code,'multiple_recovery_stacks');
 assert.deepEqual(out.actions.map(a=>a.kind),['mc.stop','mc.reply']);assert.equal(out.memory.job.held,null);
});
