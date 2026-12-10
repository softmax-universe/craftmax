import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {BuildObservations} from '../creative-build-context.mjs';

function fixture(t) {
  const c=new EventEmitter(),body='h_00000001';
  const route={server:'a',capabilities:{creative:true,moves:'fly',inventory_stacks:1}};
  c.routes=new Map([[body,route]]);
  const observations=new BuildObservations(c);t.after(()=>observations.close());
  const owner={player:'p_owner1',data_class:'adult',online:true,stop_epoch:'one'};
  const emit=(method,data)=>c.emit('notification',{server:'a',message:{method,params:{body,data}}});
  emit('body.appeared',{owner,capabilities:route.capabilities,pos:{x:0,y:79,z:0}});
  const lease=observations.lease(body,route,{placements:[{x:0,y:78,z:0,block:'minecraft:stone'}]});
  const state=extra=>emit('mc.state',{pos:{x:0,y:79,z:0},owner:{...owner,...extra}});
  return {lease,state,c,body,route,emit};
}
test('first presence snapshot does not revoke; later presence ABA does',t=>{
  const {lease,state}=fixture(t);
  assert.equal(lease.valid(),true);
  state({presence_epoch:'first'});assert.equal(lease.valid(),true);
  state({presence_epoch:'returned'});assert.equal(lease.valid(),false);
  assert.equal(lease.canStop(),true);
});
test('offline revokes ordinary work but retains original-owner cancellation custody',t=>{
  const {lease,state}=fixture(t);
  state({online:false});assert.equal(lease.valid(),false);assert.equal(lease.canStop(),true);
  state({online:true,stop_epoch:'two'});assert.equal(lease.canStop(),false);
});
test('offline and returned snapshots cannot revive a lease before its next check',t=>{
  for(const presence of [true,false]) {
    const {lease,state}=fixture(t);
    state({online:false,...(presence?{presence_epoch:'left'}:{})});
    state({online:true,...(presence?{presence_epoch:'returned'}:{})});
    assert.equal(lease.valid(),false);assert.equal(lease.canStop(),true);
  }
});
test('coalesced first online epoch and subsequent epoch change revoke',t=>{
  const {lease,state}=fixture(t);
  state({presence_epoch:'first'});state({presence_epoch:'returned'});
  assert.equal(lease.valid(),false);
});
test('replacement, owner change and Stop revoke cancellation custody',t=>{
  for(const mutation of ['route','owner','stop']) {
    const {lease,c,body,route,state}=fixture(t);
    if(mutation==='route')c.routes.set(body,{...route});
    if(mutation==='owner')state({player:'p_other'});
    if(mutation==='stop')state({stop_epoch:'two'});
    assert.equal(lease.valid(),false);assert.equal(lease.canStop(),false);
  }
});
