import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialMenuMemory,menuStep,requiredActs} from '../menu/index.js';
import {labels} from '../menu/labels.js';
const body='h_pip',owner='p_owner',source={x:-6,y:78,z:7},destination={x:6,y:78,z:7};
const config={owner,source,destination,claim:{min:{x:-8,y:0,z:-8},max:{x:7,y:120,z:7}},acts:['menu.open',...new Set(Object.values(requiredActs).flat())]};
function fixture(c=config){let m=initialMenuMemory(body,c),seq=0;return {
 get memory(){return m;},
 feed(e){const frozen=structuredClone(m);const a=menuStep(e,m),b=menuStep(e,frozen);assert.deepEqual(a,b);assert.deepEqual(m,frozen);m=a.memory;return a.actions;},
 click(){return this.feed({kind:'mc.clicked',body,seq:++seq,payload:{player:owner}});},
 ack(){return this.feed({kind:'mc.result',body,correlation_id:m.page.id,payload:{status:'done',code:'menu_opened'}});},
 choose(key,p={}){const item=m.page.items.find(i=>i.job===`menu.${key}`);assert.ok(item,key);return this.feed({kind:'menu.chosen',body,seq:++seq,payload:{player:owner,job:item.job,params:item.params,...p}});}
};}
function build(f){f.click();f.ack();f.choose('build',{looking_at:{x:0,y:77,z:0,block:'minecraft:stone'}});f.ack();f.choose('floor');f.ack();f.choose('small');f.ack();return f.choose('oak');}
test('click wizard starts landed build directly, no model; frozen deterministic steps',()=>{
 const f=fixture(),a=build(f);assert.equal(a[0].kind,'mc.query');assert.equal(f.memory.core.job.kind,'build');
 assert.ok(f.memory.core.job.placements.some(p=>p.x===0&&p.y===78&&p.z===0));assert.equal(f.memory.core.job.placements.length,9);
 assert.ok(a.every(a=>!a.kind.startsWith('llm.')));assert.equal(f.memory.page,null);
});
test('every page uses only reviewed labels; missing size/material means another menu, not chat',()=>{
 const f=fixture(),allowed=new Set(Object.values(labels));
 const check=a=>{for(const x of a){assert.equal(x.kind,'menu.open');assert.ok(allowed.has(x.payload.title));assert.ok(x.payload.items.every(i=>allowed.has(i.label)));}};
 check(f.click());f.ack();check(f.choose('build',{looking_at:{x:0,y:77,z:0}}));f.ack();check(f.choose('hut'));f.ack();check(f.choose('large'));
});
for(const kind of Object.keys(requiredActs))for(const act of requiredActs[kind])test(`${kind} hidden without ${act}`,()=>{
 const f=fixture({...config,acts:config.acts.filter(a=>a!==act)});const a=f.click();assert.ok(!a[0].payload.items.some(i=>i.job===`menu.${kind}`));
});
test('no menu without menu.open and missing named places hide dependent jobs',()=>{
 assert.deepEqual(fixture({...config,acts:[]}).click(),[]);
 const f=fixture({...config,source:undefined,destination:undefined}),a=f.click();assert.deepEqual(a[0].payload.items.map(i=>i.job),['menu.follow','menu.wait','menu.status']);
});
test('wrong owner/body, stale or invented page, pre-ack choices and duplicate clicks cannot dispatch',()=>{
 const f=fixture();f.click();const item=f.memory.page.items.find(i=>i.job==='menu.wait');
 const e={kind:'menu.chosen',body,seq:2,payload:{player:owner,job:item.job,params:item.params}};
 assert.deepEqual(f.feed(e),[]);f.ack();
 assert.deepEqual(f.feed({...e,seq:3,payload:{...e.payload,player:'p_stranger'}}),[]);
 assert.deepEqual(f.feed({...e,body:'h_other',seq:4}),[]);
 assert.deepEqual(f.feed({...e,seq:5,payload:{...e.payload,params:{page:99}}}),[]);
 assert.deepEqual(f.feed({...e,seq:6,payload:{...e.payload,job:'menu.oak'}}),[]);
 const a=f.feed({...e,seq:7});assert.equal(a[0].kind,'mc.reply');assert.equal(f.memory.small.job.kind,'wait');
 assert.deepEqual(f.feed({...e,seq:8}),[]);assert.deepEqual(f.feed({...e,seq:7}),[]);
});
for(const shape of ['floor','wall','hut','pillar'])for(const size of ['small','medium','large'])for(const material of ['oak','stone'])test(`wizard ${shape}/${size}/${material}`,()=>{
 const f=fixture();f.click();f.ack();f.choose('build',{looking_at:{x:0,y:77,z:0}});f.ack();f.choose(shape);f.ack();f.choose(size);f.ack();f.choose(material);
 assert.equal(f.memory.core.job.kind,'build');const ps=f.memory.core.job.placements,n={small:3,medium:4,large:5}[size];
 assert.equal(ps.length,shape==='pillar'?n:shape==='hut'?n**3-(n-2)**3:n*n);
 assert.ok(ps.every(p=>p.block===(material==='oak'?'minecraft:oak_planks':'minecraft:stone')));
});
test('failed open, vanished body, busy and invalid rays fail closed',()=>{
 const f=fixture();f.click();f.feed({kind:'mc.result',body,correlation_id:f.memory.page.id,payload:{status:'rejected',code:'moderation_dropped'}});assert.equal(f.memory.page,null);
 f.click();f.ack();f.choose('build',{looking_at:null});assert.equal(f.memory.draft,null);
 f.ack();f.choose('build',{looking_at:{x:7,y:77,z:0}});f.ack();f.choose('floor');f.ack();f.choose('small');f.ack();f.choose('oak');assert.equal(f.memory.core.job,null,'out-of-claim design never starts');
 build(f);const a=f.click();assert.deepEqual(a[0].payload.items.map(i=>i.job),['menu.status']);
 f.feed({kind:'body.gone',body});assert.deepEqual(f.click(),[]);
});
for(const fault of ['occupied-hand','rejected-goto','stuck-goto'])test(`haul ${fault}: deterministic help, no model, stop barrier and later admission`,()=>{
 const f=fixture();f.click();f.ack();let pending=f.choose('haul')[0];
 if(fault!=='occupied-hand')pending=f.feed({kind:'mc.result',body,correlation_id:pending.correlation_id,
  payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}})[0];
 const event=fault==='stuck-goto'?{kind:'mc.stuck',payload:{code:'stuck'}}:{kind:'mc.result',payload:fault==='occupied-hand'
  ?{status:'done',code:'queried',evidence:{what:'inventory',inventory:[{item:'minecraft:dirt',count:1}]}}
  :{status:'rejected',code:'not_in_claim'}};
 const actions=f.feed({body,correlation_id:pending.correlation_id,...event});
 assert.deepEqual(actions.map(a=>a.kind),['mc.stop','mc.reply']);
 assert.equal(f.memory.core.model,null);assert.equal(f.memory.core.job.status,'needs-help');
 if(fault==='occupied-hand')assert.deepEqual(f.memory.core.job.held,{item:'minecraft:dirt',count:1});
 const stop=actions[0],help=actions[1];assert.match(help.payload.text,/Haul needs help/);
 assert.deepEqual(f.feed({kind:'llm.reply',body,correlation_id:'invented',payload:{reply:{plan:[]}}}),[]);
 const status=f.click();assert.deepEqual(status[0].payload.items.map(i=>i.job),['menu.status']);
 f.feed({kind:'mc.result',body,correlation_id:stop.correlation_id,payload:{status:'rejected',code:'busy'}});
 assert.ok(f.memory.core.stop,'failed stop never releases task slot');
 f.feed({kind:'mc.result',body,correlation_id:stop.correlation_id,payload:{status:'done',code:'stopped'}});
 assert.equal(f.memory.core.stop,null);assert.equal(f.memory.core.inFlight,null);
 f.click();f.ack();const next=f.choose('haul');assert.equal(next[0].kind,'mc.query');
 // Owner correction is confirmed by a fresh query, never by resetting held evidence.
 const resumed=f.feed({kind:'mc.result',body,correlation_id:next[0].correlation_id,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}});
 if(fault==='occupied-hand')assert.equal(resumed[0].kind,'mc.goto');
 else {assert.deepEqual(resumed.map(a=>a.kind),['mc.stop','mc.reply']);assert.ok(f.memory.core.banned.length,'failed action ban survives later admission');}
 assert.ok([...actions,...resumed].every(a=>!a.kind.startsWith('llm.')));
});
test('haul, mine and follow choices call existing typed controllers; unmarked region stays menu-only',()=>{
 let f=fixture();f.click();f.ack();f.choose('haul');assert.equal(f.memory.core.job.kind,'haul');
 f=fixture();f.click();f.ack();f.choose('mine');assert.equal(f.memory.core.job,null);
 f.ack();const a=f.choose('mine',{region:{min:{x:0,y:78,z:0},max:{x:1,y:78,z:1}}});assert.equal(a[0].kind,'mc.query');assert.equal(f.memory.core.job.kind,'mine');
 f=fixture();f.click();f.ack();assert.equal(f.choose('follow')[0].kind,'mc.follow');assert.equal(f.memory.small.job.kind,'follow');
});
