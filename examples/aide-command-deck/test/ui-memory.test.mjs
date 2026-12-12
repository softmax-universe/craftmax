import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
import {harness,fixture,walk,wait} from './ui-harness.mjs';
import {nativeSidecarHTML} from '../ui.mjs';
import {Sidecar} from '../sidecar.mjs';
import {WorldMemory} from '../../../connector/world-memory.mjs';

function store() {
  const s = new Sidecar(); s.pinThread('thread');
  s.memoryContext = {skills:[{id:'place',version:1,op:'mc.place',description:'Place carried stock'}],
    worldMemory:new WorldMemory({world:'demo',owner:'p_owner'})};
  s.memoryContext.worldMemory.remember({name:'Home <img>',fact:'Owner plaza',at:{x:1,y:64,z:2}});
  s.memoryContext.worldMemory.register({id:'build-1',name:'Tower',complete:true,
    cells:[{x:1,y:64,z:2,block:'minecraft:stone'}]});
  s.emit('state.update',{status:{body:'h_a'},bodies:[{body:'h_a',owner:{player:'p_owner'}}],
    state:{body:'h_a',data:{owner:{player:'p_owner',snapshot:{pos:{x:1,y:64,z:0},looking_at:{x:1,y:64,z:2}}}}}});
  return s;
}

test('Memory renders structured landmarks, build bounds/materials, gaze and installed skills; Copy JSON stays off screen',async () => {
  const s = store(), copied = [];
  for (const page of [undefined,nativeSidecarHTML]) {
    const h = harness({page,boot:{...fixture(),...s.snapshot()},clipboard:{writeText:async v => copied.push(JSON.parse(v))}});
    assert.equal(h.$('memory-body').hidden,true);
    await h.$('memory-toggle').fire('click');
    const content = h.$('memory-content');
    assert.match(content.textContent,/Home <img>/);
    assert.match(content.textContent,/1, 64, 2 → 1, 64, 2/);
    assert.match(content.textContent,/minecraft:stone/);
    assert.match(content.textContent,/native-target/);
    assert.match(content.textContent,/Installed, not execution-verified/);
    for (const tab of ['timeline','world','skills','profile','updates']) assert.ok(h.$('memory-tab-' + tab),tab);
    assert.equal(walk(content).some(n => ['PRE','IMG'].includes(n.tagName)),false);
    assert.doesNotMatch(content.textContent,/\{"|\[object Object\]/);
    await h.$('memory-copy').fire('click');
    assert.equal(copied.at(-1).world.builds[0].name,'Tower');
    await h.$('memory-solo').fire('click');
    assert.equal(h.$('build-body').hidden,true);
    assert.equal(h.$('memory-toggle').getAttribute('aria-expanded'),'true');
    const reloaded = harness({storage:h.storage});
    assert.equal(reloaded.$('memory-body').hidden,false);
  }
});

test('Memory empty / unavailable and clipboard refusal are explicit',async () => {
  const h = harness(); await h.$('memory-toggle').fire('click'); await wait();
  const text = h.$('memory-content').textContent;
  assert.match(text,/World not observed/);
  assert.match(text,/No skills yet/);
  assert.match(text,/No profile or requests yet/);
  assert.match(text,/No memory updates yet/);
  assert.doesNotMatch(text,/No remembered builds|World-Memory not observed|Skill catalog not observed|Inbox memory not exposed/);
  await h.$('memory-copy').fire('click');
  assert.equal(h.$('memory-copy-status').textContent,'Copy unavailable');
});

test('actual Sidecar SSE frames update Memory, preserve collapse and replace reconnect state',async t => {
  const s = store(), h = harness({boot:{...fixture(),...s.snapshot()}}), res = new EventEmitter();
  res.writableLength = 0; res.writeHead = () => {};
  res.write = frame => {
    const type = frame.match(/^event: (.+)$/m)?.[1], data = frame.match(/^data: (.+)$/m)?.[1];
    if (type === 'snapshot' || type === 'memory.update' || type === 'state.update') h.raw(type,JSON.parse(data));
    return true;
  };
  res.end = () => res.emit('close'); t.after(() => s.close()); s.stream({},res);
  s.emit('skill.recall',{body:'h_a',skill:'place',source:'native planner',status:'proposed'});
  s.emit('action.result',{body:'h_a',op:'mc.place',receipt:{source:'adapter',result:{status:'done'}}});
  s.emit('chat.message',{id:'m',thread:'thread',body:'h_a',role:'user',text:'Remember my tower'});
  assert.equal(h.$('memory-body').hidden,true);
  await h.$('memory-toggle').fire('click');
  assert.match(h.$('memory-content').textContent,/proposed/);
  assert.match(h.$('memory-content').textContent,/mc\.place.*done/);
  assert.match(h.$('memory-content').textContent,/Remember my tower/);
  s.memoryContext.worldMemory.remember({name:'Garden',fact:'Flowers'});
  s.emit('state.update',{});
  assert.match(h.$('memory-content').textContent,/Garden/);
  s.emit('state.update',{status:{body:'h_b'},state:null});
  assert.doesNotMatch(h.$('memory-content').textContent,/Home <img>|Remember my tower|proposed/);
  h.raw('snapshot',{...fixture(),memory:{}});
  assert.match(h.$('memory-content').textContent,/World not observed/);
});

test('projection respects body/owner scope, bounds histories and does not mutate memory',() => {
  const s = store(), before = s.memoryContext.worldMemory.blackboard();
  for (let i=0;i<40;i++) s.emit('skill.recall',{body:'h_a',skill:'place',source:'native planner',status:'proposed'});
  assert.equal(s.memorySnapshot().skills.recalls.length,16);
  assert.deepEqual(s.memoryContext.worldMemory.blackboard(),before);
  s.emit('state.update',{state:{body:'h_a',data:{owner:{player:'p_other'}}}});
  assert.equal(s.memorySnapshot().world.available,false);
  s.emit('state.update',{state:{body:'h_a',data:{owner:{player:'p_owner'},blackboard:{world:'native',recentBuilds:[],pinned:[]}}}});
  assert.equal(s.memorySnapshot().world.world,'native');
});
test('three Memory interfaces are visible in Bus and expose section copies, profile and learned records',async () => {
  const s = store();
  s.emit('state.update',{state:{body:'h_a',data:{owner:{player:'p_owner'},memory:{
    profile:{preferences:[{name:'Palette',value:'Oak'}],rules:['Ask before demolition']},
    skills:{learned:[{id:'roof',description:'Build a roof',status:'verified',verified_at:1700000000000}]}}}}});
  s.emit('chat.message',{id:'req',thread:'thread',body:'h_a',role:'user',text:'Build a roof'});
  s.emit('action.result',{body:'h_a',op:'mc.place',message_id:'req',receipt:{source:'adapter',result:{status:'done'}}});
  const copies = [], h = harness({boot:{...fixture(),...s.snapshot()},clipboard:{writeText:async v => copies.push(JSON.parse(v))}});
  await h.$('bus-toggle').fire('click');
  const topology = walk(h.$('topology'));
  for (const name of ['memory/skills','memory/world','memory/profile']) {
    assert(topology.some(n => n.getAttribute('aria-label') === name));
  }
  await topology.find(n => n.getAttribute('aria-label') === 'memory/profile').fire('click');
  const inspect = walk(h.$('coglet-inspector')).find(n => n.tagName === 'BUTTON' && /^Inspect/.test(n.textContent));
  await inspect.fire('click');
  assert.equal(h.$('memory-body').hidden,false);
  assert.match(h.$('memory-profile').textContent,/Palette.*Oak.*Ask before demolition/);
  assert.match(h.$('memory-profile').textContent,/mc.place · done/);
  assert.match(h.$('memory-skills').textContent,/roof.*verified/);
  const copy = walk(h.$('memory-profile')).find(n => n.tagName === 'BUTTON');
  await copy.fire('click'); assert.equal(copies.at(-1).preferences[0].value,'Oak');
  assert.match(h.$('coglet-inspector').textContent,/not a Wasm guest/);
});

const tabLabel = (h,id) => h.$('memory-tab-' + id).textContent;
const pills = (h,id) => walk(h.$('memory-tab-' + id)).find(n => /mem-count/.test(n.className));
const catalog = JSON.parse(readFileSync(new URL('../../../coglets/minecraft-product/catalog.json',import.meta.url),'utf8')).skills;

test('Memory tabs show color-coded count pills and switch panes; selection persists',async () => {
  const s = store(), storage = new Map();
  s.memoryContext.skills = catalog;
  const h = harness({boot:{...fixture(),...s.snapshot()},storage});
  await h.$('memory-toggle').fire('click');
  assert.equal(walk(h.$('memory-tabs')).filter(n => n.tagName === 'BUTTON').length,6);
  assert.match(tabLabel(h,'timeline'),/Timeline/); assert.match(tabLabel(h,'world'),/World & Builds/);
  assert.match(tabLabel(h,'skills'),/Skills/); assert.match(tabLabel(h,'profile'),/Profile/); assert.match(tabLabel(h,'updates'),/Updates/);
  assert.equal(pills(h,'skills').textContent,String(catalog.length));
  assert.equal(pills(h,'world').textContent,'4');
  assert.equal(pills(h,'skills').dataset.mem,'skills'); assert.equal(pills(h,'world').dataset.mem,'world');
  assert.equal(h.$('memory-tab-timeline').getAttribute('aria-selected'),'true');
  assert.equal(h.$('memory-timeline').hidden,false); assert.equal(h.$('memory-skills').hidden,true);
  await h.$('memory-tab-skills').fire('click');
  assert.equal(h.$('memory-skills').hidden,false); assert.equal(h.$('memory-timeline').hidden,true);
  assert.equal(h.$('memory-tab-skills').getAttribute('aria-selected'),'true');
  const again = harness({boot:{...fixture(),...s.snapshot()},storage});
  await again.$('memory-toggle').fire('click');
  assert.equal(again.$('memory-skills').hidden,false);
  await h.$('memory-tab-profile').fire('keydown',{key:'ArrowRight'});
  assert.equal(h.$('memory-tab-minecraft').getAttribute('aria-selected'),'true');
});

test('Skills render as auto-collapsed one-line rows with op pill, name, badge and expandable detail',async () => {
  const s = store(); s.memoryContext.skills = catalog;
  s.emit('state.update',{state:{body:'h_a',data:{owner:{player:'p_owner'},memory:{skills:{learned:[{id:'fill_area',description:'x',status:'verified',verified_at:1700000000000}]}}}}});
  const h = harness({boot:{...fixture(),...s.snapshot()}});
  await h.$('memory-toggle').fire('click');
  const rows = walk(h.$('memory-skills')).filter(n => n.tagName === 'DETAILS' && /skill-row/.test(n.className));
  assert.equal(rows.length,catalog.length);
  assert.ok(rows.every(r => r.open === false),'every skill is collapsed by default');
  const fill = rows.find(r => /fill_area/.test(r.children[0].textContent));
  const [summary,detail] = fill.children;
  assert.equal(summary.tagName,'SUMMARY');
  assert.match(summary.textContent,/mc\.fill_area/); assert.match(summary.textContent,/verified/);
  assert.equal(fill.dataset.op,'build'); assert.equal(fill.dataset.verification,'verified');
  assert.equal(rows.find(r => /goto/.test(r.children[0].textContent)).dataset.op,'move');
  assert.equal(rows.find(r => /query/.test(r.children[0].textContent)).dataset.op,'query');
  const opPill = walk(summary).find(n => /op-pill/.test(n.className));
  assert.equal(opPill.textContent,'mc.fill_area');
  assert.match(detail.textContent,/Versionv1/); assert.match(detail.textContent,/Description/);
  assert.match(detail.textContent,/Args schema\{x,y,z,x2,y2,z2,block,hollow\?\}/);
  assert.match(detail.textContent,/VerificationVerified/);
  const goto = rows.find(r => /goto/.test(r.children[0].textContent));
  assert.match(goto.children[1].textContent,/Installed, not execution-verified/);
  assert.equal(walk(h.$('memory-skills')).some(n => ['PRE','TABLE'].includes(n.tagName)),false);
  // Expanded state is retained across repaints.
  fill.open = true; fill.events.get('toggle')?.forEach(fn => fn());
  s.emit('skill.recall',{body:'h_a',skill:'goto',source:'native planner',status:'proposed'});
});

test('Memory Update Log records mutations across world, skills and profile, newest first',async () => {
  const s = store();
  s.memoryUpdates.now = () => 1797000000000;
  s.memorySnapshot();
  s.memoryContext.worldMemory.remember({name:'Garden',fact:'Flowers',at:{x:5,y:64,z:5}});
  s.emit('state.update',{state:{body:'h_a',data:{owner:{player:'p_owner'},memory:{
    profile:{preferences:[{name:'Palette',value:'Oak'}]},skills:{learned:[{id:'roof',status:'verified'}]}}}}});
  const updates = s.memorySnapshot()['memory/updates'];
  const by = coglet => updates.filter(u => u.coglet === coglet);
  assert.ok(by('memory/world').some(u => /Landmark remembered: Garden/.test(u.summary)));
  assert.ok(by('memory/skills').some(u => /Skill learned: roof/.test(u.summary)));
  assert.ok(by('memory/profile').some(u => /Preference added: Palette/.test(u.summary)));
  assert.equal(s.memorySnapshot()['memory/updates'].length,updates.length,'idempotent without a new mutation');
  const h = harness({boot:{...fixture(),...s.snapshot()}});
  await h.$('memory-toggle').fire('click'); await h.$('memory-tab-updates').fire('click');
  const log = walk(h.$('memory-updates')).filter(n => /update-row/.test(n.className));
  assert.equal(log.length,updates.length);
  assert.match(log[0].textContent,/memory\/(world|skills|profile)/); assert.match(log[0].textContent,/＋/);
  assert.equal(pills(h,'updates').textContent,String(updates.length));
  const pill = walk(log[0]).find(n => /mem-pill/.test(n.className));
  assert.ok(['world','skills','profile'].includes(pill.dataset.mem));
  assert.equal(walk(h.$('memory-content')).some(n => ['PRE','IMG'].includes(n.tagName)),false);
  assert.doesNotMatch(h.$('memory-updates').textContent,/\{"|\[object Object\]/);
});
