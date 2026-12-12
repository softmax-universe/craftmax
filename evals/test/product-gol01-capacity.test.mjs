import test from 'node:test';
import assert from 'node:assert/strict';
import {assertGol01CapacityProof} from '../stories/product-gol01-contract.mjs';
test('capacity round trip joins native receipts/audits and conserves separate fixture stock',()=>{
 const proof={chest:{x:4,y:78,z:2},before:[],after:[],loaded:Array.from({length:9},()=>({item:'minecraft:dirt',count:64})),
  beforeChest:Array.from({length:9},(_,slot)=>({slot,item:'minecraft:dirt',count:64})),actions:Array.from({length:21},(_,i)=>`capacity-${i}`)};
 proof.afterChest=structuredClone(proof.beforeChest);
 const methods=['mc.query',...Array(9).fill('mc.take'),'mc.query',...Array(9).fill('mc.store'),'mc.query'];
 const actions=methods.map((method,i)=>{
  const result={status:'done',evidence:method==='mc.query'?{inventory:i===10?proof.loaded:[]}:{count:64}};
  return {server:'demo-b',message:{id:proof.actions[i],method,params:{args:method==='mc.query'?{what:'inventory'}:{...proof.chest,item:'minecraft:dirt',count:64}}},receipts:[result],audit:[structuredClone(result)]};
 });
 assertGol01CapacityProof(proof,actions,9);
 for(const mutate of [
  (p,a)=>p.loaded.pop(),(p,a)=>p.loaded[0].count=63,(p,a)=>p.after.push({item:'minecraft:dirt',count:1}),
  (p,a)=>p.afterChest[0].count--,(p,a)=>p.actions[1]=p.actions[0],(p,a)=>a.pop(),
  (p,a)=>a[1].receipts[0].evidence.count=63,(p,a)=>a[1].audit=[],
  (p,a)=>a[1].message.params.args.x++,(p,a)=>a[10].receipts[0].evidence.inventory=[],
  (p,a)=>a[1].server='demo-a',
 ]){
  const p=structuredClone(proof),a=structuredClone(actions);mutate(p,a);
  assert.throws(()=>assertGol01CapacityProof(p,a,9));
 }
});
