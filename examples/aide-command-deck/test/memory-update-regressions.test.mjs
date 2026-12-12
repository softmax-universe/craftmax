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
test('removing and readding a helper revokes previous owner history',() => {
  const {s} = setup();
  s.memoryContext = {};
  s.emit('chat.message',{id:'private',thread:'thread',body:'h_a',role:'user',text:'secret A'});
  s.emit('memory.timeline',{body:'h_a',entries:[{id:'private-t',text:'private observation A'}]});
  s.emit('state.update',{bodies:[]});
  s.emit('state.update',{status:{body:'h_a'},bodies:[{body:'h_a',owner:{player:'p_b'}}],state:{body:'h_a',data:{owner:{player:'p_b'}}}});
  const memory=s.snapshot().memory;
  assert(!JSON.stringify(memory).includes('secret A'));
  assert(!JSON.stringify(memory).includes('private observation A'));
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
test('inactive helper mutations are logged before selection, not just their final state',() => {
  const s=new Sidecar(); s.pinThread('thread');
  const bodies=[{body:'h_a',owner:{player:'p_a'}},{body:'h_b',owner:{player:'p_b'}}];
  s.emit('state.update',{status:{body:'h_a'},bodies});
  const change=value=>s.emit('state.update',{state:{body:'h_b',data:{owner:{player:'p_b'},memory:{profile:{preferences:[{name:'Palette',value}]}}}}});
  change('oak'); change('stone');
  s.emit('chat.message',{id:'inactive',thread:'thread',body:'h_b',role:'user',text:'remember B'});
  s.emit('state.update',{status:{body:'h_b'}});
  const updates=s.snapshot().memory['memory/updates'];
  assert(updates.some(e=>e.diff?.includes('oak → stone')));
  assert(updates.some(e=>e.summary==='Request noted: remember B'));
  s.emit('state.update',{status:{body:'h_a'},state:{body:'h_a',data:{owner:{player:'p_a'}}}});
  s.emit('state.update',{status:{body:'h_b'}});
  assert(s.snapshot().memory['memory/updates'].some(e=>e.diff?.includes('oak → stone')));
  s.close?.();
});
test('display truncation never claims a source skill was removed',() => {
  const s=new Sidecar();
  const learned=Array.from({length:32},(_,i)=>({id:'skill_'+i,status:'verified'}));
  const emit=()=>s.emit('state.update',{status:{body:'h_a'},bodies:[{body:'h_a',owner:{player:'p_a'}}],state:{body:'h_a',data:{owner:{player:'p_a'},memory:{skills:{learned}}}}});
  emit(); learned.push({id:'skill_32',status:'verified'}); emit();
  assert(!s.snapshot().memory['memory/updates'].some(e=>e.summary==='Learned skill removed: skill_0'));
  learned.pop(); emit();
  const updates=s.snapshot().memory['memory/updates'];
  assert(updates.some(e=>e.summary==='Learned skill removed: skill_32'));
  assert(!updates.some(e=>e.summary==='Skill learned: skill_0'));
  s.close?.();
});
test('truncation in installed skills does not suppress authoritative learned removals',() => {
  const s=new Sidecar();
  s.memoryContext={skills:Array.from({length:129},(_,i)=>({id:'installed_'+i}))};
  for (const learned of [[{id:'roof',status:'verified'}],[]]) s.emit('state.update',{status:{body:'h_a'},bodies:[{body:'h_a',owner:{player:'p_a'}}],state:{body:'h_a',data:{owner:{player:'p_a'},memory:{skills:{learned}}}}});
  assert(s.snapshot().memory['memory/updates'].some(e=>e.summary==='Learned skill removed: roof'));
  s.close?.();
});
test('timeline arriving before roster is logged on owner binding',() => {
  const s=new Sidecar();
  s.emit('memory.timeline',{body:'h_a',entries:[{id:'early',text:'early observation'}]});
  s.emit('state.update',{status:{body:'h_a'},bodies:[{body:'h_a',owner:{player:'p_a'}}]});
  assert(s.snapshot().memory['memory/updates'].some(e=>e.coglet==='memory/timeline' && e.diff?.includes('early observation')));
  s.close?.();
});
test('temporary state gaps preserve learned baseline while explicit empty lists remove',() => {
  const {s,emit,log}=setup(); const before=log().length;
  s.emit('state.update',{state:null}); emit();
  assert.equal(log().length,before);
  s.emit('state.update',{state:{body:'h_a',data:{owner:{player:'p_a'},memory:{skills:{learned:[]}}}}});
  assert(log().some(e=>e.summary==='Learned skill removed: roof'));
  s.close?.();
});
test('invalid verification dates do not abort state projection or logging',() => {
  const {s,emit,log} = setup(); assert.doesNotThrow(()=>emit('new','bad')); assert(log().length); s.close?.();
});
test('unbound owner reassignment never reseeds previous owner chat',() => {
  const s=new Sidecar(); s.pinThread('thread');
  const owner = player => s.emit('state.update',{status:{body:'h_a'},bodies:[{body:'h_a',owner:{player}}],state:{body:'h_a',data:{owner:{player}}}});
  owner('p_a'); s.emit('chat.message',{id:'private',thread:'thread',body:'h_a',role:'user',text:'secret A'});
  owner('p_b'); const memory=s.snapshot().memory;
  assert.equal(memory.owner,'p_b'); assert(!JSON.stringify(memory).includes('secret A'));
});
test('timeline mutations for a rostered unselected helper survive first selection',() => {
  const s=new Sidecar();
  s.emit('state.update',{bodies:[{body:'h_b',owner:{player:'p_b'}}]});
  s.emit('memory.timeline',{body:'h_b',entries:[{id:'t',text:'walked',count:1}]});
  s.emit('state.update',{status:{body:'h_b'}});
  assert(s.snapshot().memory['memory/updates'].some(e=>e.coglet==='memory/timeline'));
});
