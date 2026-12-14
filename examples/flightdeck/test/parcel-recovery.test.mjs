import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NativeParcels, canReachParcel } from '../native-parcels.mjs';
const box = {x:1,x2:2,y:64,y2:64,z:0,z2:0};
test('walkers only receive grounded nearby parcels; flight can approach elevated ones', () => {
  const walker = {bodyObservation:{moves:'walk'}, observation:JSON.stringify({params:{data:{pos:{x:0,y:64,z:0}}}})};
  assert.equal(canReachParcel(walker,[box]),true);
  assert.equal(canReachParcel(walker,[{...box,y:84,y2:85}]),false);
  assert.equal(canReachParcel({...walker,observation:undefined},[box]),false);
  assert.equal(canReachParcel({bodyObservation:{moves:'fly'}},[{...box,y:84,y2:85}]),true);
});
for (const confirmed of [true,false]) test(`failed parcel Stop releases region only when confirmed=${confirmed}`, async () => {
  const parcels = new NativeParcels({workers:()=>[],changed(){}});
  let stops=0;
  const receipt={source:'adapter',result:{status:'timed_out',code:'timeout'}};
  const route={};
  const worker={body:'Dot',epoch:0,route,advertisedOps:['mc.fill_area'],current:()=>true,
    connector:{routes:new Map([['Dot',route]])},bodyBinding:{acquire:()=>({}),act:async()=>receipt},
    observeAction(){},onAction(){},tel(){},observeBuild(){},rememberReceipt:async()=>{},deckOpen:()=>true,
    pause:async()=>{stops++; if(confirmed)parcels.recovered('Dot'); return {paused:confirmed};}};
  parcels.regions.set('Dot',box);
  const row=await parcels.assign(worker,{id:'a',correlation_id:'turn'},'mc.fill_area',box,0,()=>true,'goal',true);
  assert.equal(row.receipt,receipt); assert.equal(stops,1);
  assert.equal(parcels.regions.has('Dot'),!confirmed);
  assert.equal(parcels.admitEffect('Pip','mc.fill_area',box)!==undefined,confirmed);
});
