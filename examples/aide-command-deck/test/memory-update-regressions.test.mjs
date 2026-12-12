import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar} from '../sidecar.mjs';

const setup = () => {
  const s = new Sidecar(); s.pinThread('thread'); s.memoryContext = {owner:'p_a'};
  const emit = (description='old',verified_at=1) => s.emit('state.update',{status:{body:'h_a'},bodies:[{body:'h_a',owner:{player:'p_a'}}],state:{body:'h_a',data:{owner:{player:'p_a'},memory:{profile:{preferences:[{name:'Note',value:'private A'}]},skills:{learned:[{id:'roof',description,status:'verified',verified_at}]}}}}});
  const log = () => s.snapshot().memory['memory/updates'];
  emit(); return {s,emit,log};
};
test('owner reassignment revokes update history without false removals',() => {
  const {s,log} = setup();
  assert(log().some(e => e.diff?.includes('private A')));
  s.emit('state.update',{bodies:[{body:'h_a',owner:{player:'p_b'}}]});
  assert.deepEqual(log(),[]);
  s.close?.();
});
test('learned description, replies, outcomes and skill recalls each log changes',() => {
  const {s,emit,log} = setup(); let count = log().length;
  emit('new'); assert(log().length > count); assert(log().some(e => e.diff?.includes('description: old → new')));
  s.emit('chat.message',{id:'r',thread:'thread',role:'user',body:'h_a',text:'build'}); count=log().length;
  s.emit('chat.message',{id:'a',message_id:'r',thread:'thread',role:'assistant',body:'h_a',text:'finished'});
  assert(log().length > count); assert(log().some(e => e.summary === 'Request updated: build'));
  count=log().length; s.emit('skill.recall',{body:'h_a',skill:'roof',source:'test',status:'selected'});
  assert(log().length > count); assert(log().some(e => e.summary === 'Skill selected: roof'));
  count=log().length; s.emit('action.result',{body:'h_a',message_id:'r',op:'mc.goto',receipt:{source:'adapter',result:{status:'done'}}});
  assert(log().length > count); assert(log().some(e => e.summary === 'Receipt observed: mc.goto'));
  count=log().length; log(); assert.equal(log().length,count); s.close?.();
});
test('invalid verification dates do not abort state projection or logging',() => {
  const {s,emit,log} = setup(); assert.doesNotThrow(()=>emit('new','bad')); assert(log().length); s.close?.();
});
