import test from 'node:test';
import assert from 'node:assert/strict';
import {MemoryUpdateLog} from '../memory-updates.mjs';
import {Sidecar} from '../sidecar.mjs';

const world = (...names) => ({available:true,landmarks:names.map(name => ({name,kind:'place'})),builds:[]});
const empty = {world:{available:false},skills:{known:[],learned:[]},profile:{available:false,requests:[]}};

test('first observation seeds the log; identical projections add nothing; changes and removals are diffed',() => {
  let t = 1000; const log = new MemoryUpdateLog({now:() => t++});
  assert.equal(log.observe('h_a',{...empty,world:world('Home')}),1);
  assert.equal(log.observe('h_a',{...empty,world:world('Home')}),0);
  log.observe('h_a',{...empty,world:{available:true,landmarks:[{name:'Home',kind:'place',fact:'Plaza'}],builds:[]}});
  log.observe('h_a',{...empty,world:world()});
  const entries = log.list('h_a');
  assert.deepEqual(entries.map(e => e.kind),['added','changed','removed']);
  assert.match(entries[1].diff,/fact: — → Plaza/);
  assert.ok(entries.every(e => e.coglet === 'memory/world' && Number.isFinite(e.at)));
});

test('an unavailable world or profile projection is not logged as erasure',() => {
  const log = new MemoryUpdateLog();
  log.observe('h_a',{...empty,world:world('Home'),profile:{available:true,preferences:['Oak'],rules:[],requests:[]}});
  log.observe('h_a',empty);
  assert.deepEqual(log.list('h_a').map(e => e.kind),['added','added']);
});

test('large bursts collapse to a concise summary; the log is bounded per body and across bodies',() => {
  const log = new MemoryUpdateLog({limit:5});
  const known = n => Array.from({length:n},(_,i) => ({id:'s' + i,version:1,op:'mc.goto'}));
  log.observe('h_a',empty);
  log.observe('h_a',{...empty,skills:{known:known(20),learned:[]}});
  const [entry] = log.list('h_a');
  assert.equal(entry.summary,'20 skills added'); assert.match(entry.diff,/\+14 more/);
  for (let i = 0; i < 9; i++) log.observe('h_a',{...empty,world:world('P' + i)});
  assert.equal(log.list('h_a').length,5);
  for (let i = 0; i < 12; i++) log.observe('body' + i,{...empty,world:world('X')});
  assert.equal(log.bodies.size,8);
});

test('timeline observations log new and merged entries under memory/timeline',() => {
  const log = new MemoryUpdateLog();
  assert.equal(log.observeTimeline('h_a',[{id:'1',text:'You walked east',icon:'🚶',count:1}]),1);
  assert.equal(log.observeTimeline('h_a',[{id:'1',text:'You walked east',icon:'🚶',count:1}]),0);
  assert.equal(log.observeTimeline('h_a',[{id:'1',text:'You walked east',count:2}]),1);
  const [a,b] = log.list('h_a');
  assert.equal(a.coglet,'memory/timeline'); assert.equal(a.summary,'1 new observation'); assert.match(b.summary,/1 merged repeat/);
});

test('Sidecar surfaces timeline, skill and chat mutations in memory/updates',() => {
  const s = new Sidecar(); s.pinThread('thread');
  s.memoryContext = {skills:[{id:'place',version:1,op:'mc.place',description:'Place'}]};
  s.emit('state.update',{status:{body:'h_a'},bodies:[{body:'h_a',owner:{player:'p_owner'}}],state:{body:'h_a',data:{owner:{player:'p_owner'}}}});
  s.emit('memory.timeline',{body:'h_a',entries:[{id:'t1',at:1,category:'move',text:'You walked',icon:'🚶',count:1}]});
  s.emit('chat.message',{id:'m',thread:'thread',body:'h_a',role:'user',text:'Hi'});
  const coglets = new Set(s.snapshot().memory['memory/updates'].map(u => u.coglet));
  assert.deepEqual([...coglets].sort(),['memory/profile','memory/skills','memory/timeline']);
});
test('stable-id landmark renames are logged',() => {
  const log=new MemoryUpdateLog();
  const projection=name=>({...empty,world:{available:true,landmarks:[{id:'place',name}]}});
  log.observe('h_a',projection('Old')); log.observe('h_a',projection('New'));
  assert.match(log.list('h_a').at(-1).diff,/name: Old → New/);
});
