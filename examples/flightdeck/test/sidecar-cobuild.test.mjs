import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar} from '../sidecar.mjs';

test('co-build snapshots include only helpers on the same owner turn',()=>{
  const store=new Sidecar();
  const start=(body,message_id,x)=>store.emit('action.start',{id:body+x,body,message_id,op:'mc.place',
    args:{x,y:64,z:0,block:'minecraft:stone'}});
  start('pip','house',0); start('dot','house',3); start('other','sculpture',10);
  let plan=store.buildSnapshot('pip');
  assert.equal(plan.build_group,'house');
  assert.deepEqual(plan.collaborators.map(p=>p.body),['dot']);
  assert.equal(plan.collaborators[0].voxels[0].x,3);
  assert.equal(store.buildSnapshot('dot').collaborators[0].body,'pip');
  store.emit('action.result',{id:'dot3',body:'dot',op:'mc.place',receipt:{id:'wire-dot',source:'adapter',result:{status:'done',code:'placed',note:'',evidence:{held:null,changed:[{pos:{x:3,y:64,z:0},from:'minecraft:air',to:'minecraft:stone'}]}}}});
  plan=store.buildSnapshot('pip');
  assert.equal(plan.collaborators[0].build_group,'house');
  assert.equal(plan.collaborators[0].done,1);
});
