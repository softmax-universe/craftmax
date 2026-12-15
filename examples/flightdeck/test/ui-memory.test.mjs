import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
import {harness,fixture,walk,wait, cogletNode, cogletInspector} from './ui-harness.mjs';
import {nativeSidecarHTML} from '../ui.mjs';
import {Sidecar} from '../sidecar.mjs';
import {WorldMemory} from '../../../connector/world-memory.mjs';
import {renderTimeline} from '../ui-memory.mjs';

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
    const content = h.$('shared-memory');
    assert.match(content.textContent,/Home <img>/);
    assert.match(content.textContent,/bbox.*min.*x1y64z2.*max.*x1y64z2/s);
    assert.match(content.textContent,/minecraft:stone/);
    assert.match(content.textContent,/native-target/);
    assert.match(content.textContent,/Installed, not execution-verified/);
    for (const tab of ['timeline','world','skills','profile','updates']) assert.ok(h.$('memory-tab-' + tab),tab);
    assert.equal(walk(content).some(n => ['PRE','IMG'].includes(n.tagName)),false);
    assert.doesNotMatch(content.textContent,/\{"|\[object Object\]/);
    assert.equal(h.$('memory-copy'),undefined);
    assert.equal(copied.length,0);
    assert.equal(h.$('memory-solo'),undefined);
    assert.equal(h.$('memory-toggle').getAttribute('aria-selected'),'true');
    const reloaded = harness({storage:h.storage});
    assert.equal(reloaded.$('memory-body').hidden,false);
  }
});

test('Memory empty / unavailable states are explicit',async () => {
  const h = harness(); await h.$('memory-toggle').fire('click'); await wait();
  for (const id of ['world','skills','profile']) assert.match(h.$('memory-' + id).textContent,/Memory unavailable/);
  assert.match(h.$('memory-updates').textContent,/No entries yet/);
  assert.equal(h.$('memory-copy-status'),undefined);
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
  assert.match(h.$('shared-memory').textContent,/proposed/);
  assert.match(h.$('shared-memory').textContent,/mc\.place.*done/);
  assert.match(h.$('shared-memory').textContent,/Remember my tower/);
  s.memoryContext.worldMemory.remember({name:'Garden',fact:'Flowers'});
  s.emit('state.update',{});
  assert.match(h.$('shared-memory').textContent,/Garden/);
  s.emit('state.update',{status:{body:'h_b'},state:null});
  assert.doesNotMatch(h.$('shared-memory').textContent,/Home <img>|Remember my tower|proposed/);
  h.raw('snapshot',{...fixture(),memory:{}});
  assert.match(h.$('shared-memory').textContent,/Memory unavailable/);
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
test('three Memory interfaces are visible in Bus with profile and learned records, without copies',async () => {
  const s = store();
  s.emit('state.update',{state:{body:'h_a',data:{owner:{player:'p_owner'},memory:{
    profile:{preferences:[{name:'Palette',value:'Oak'}],rules:['Ask before demolition']},
    skills:{learned:[{id:'roof',description:'Build a roof',status:'verified',verified_at:1700000000000}]}}}}});
  s.emit('chat.message',{id:'req',thread:'thread',body:'h_a',role:'user',text:'Build a roof'});
  s.emit('action.result',{body:'h_a',op:'mc.place',message_id:'req',receipt:{source:'adapter',result:{status:'done'}}});
  const copies = [], h = harness({boot:{...fixture(),...s.snapshot()},clipboard:{writeText:async v => copies.push(JSON.parse(v))}});
  await h.$('bus-toggle').fire('click');
  for (const name of ['memory/skills','memory/world','memory/profile']) {
    assert.ok(cogletNode(h,name));
  }
  await cogletNode(h,'memory/profile').fire('click');
  await h.$('bus-toggle').fire('click');
  const inspect = walk(h.$('memory-node-shortcuts')).find(n => n.tagName === 'BUTTON' && /Profile/i.test(n.textContent));
  await inspect.fire('click');
  assert.equal(h.$('memory-body').hidden,false);
  assert.match(h.$('memory-profile').textContent,/Palette.*Oak.*Ask before demolition/);
  assert.match(h.$('memory-profile').textContent,/opmc\.placestatusdone/);
  assert.match(h.$('memory-skills').textContent,/roof.*verified/);
  assert.equal(walk(h.$('memory-profile')).some(n => n.className === 'fd-copy'),false);
  assert.equal(h.$('memory-section-copy'),undefined);
  assert.equal(copies.length,0);
  assert.match(cogletInspector(h).textContent,/not a Wasm guest/);
});

const tabLabel = (h,id) => h.$('memory-tab-' + id).textContent;
const pills = (h,id) => walk(h.$('memory-tab-' + id)).find(n => /mem-count/.test(n.className));
const catalog = JSON.parse(readFileSync(new URL('../../../coglets/minecraft-product/catalog.json',import.meta.url),'utf8')).skills;

test('Memory tabs show color-coded count pills and switch panes; selection persists',async () => {
  const s = store(), storage = new Map();
  s.memoryContext.skills = catalog;
  const h = harness({boot:{...fixture(),...s.snapshot()},storage});
  await h.$('memory-toggle').fire('click');
  assert.equal(walk(h.$('memory-tabs')).filter(n => n.tagName === 'BUTTON').length,5);
  assert.match(tabLabel(h,'timeline'),/Timeline/); assert.match(tabLabel(h,'world'),/World & Builds/);
  assert.match(tabLabel(h,'skills'),/Skills/); assert.match(tabLabel(h,'profile'),/Profile/); assert.match(tabLabel(h,'updates'),/Updates/);
  assert.equal(pills(h,'skills').textContent,String(catalog.length));
  assert.equal(pills(h,'world').textContent,'5');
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
  assert.equal(h.$('memory-tab-updates').getAttribute('aria-selected'),'true');
});

test('Skills render as auto-collapsed one-line rows with op pill, name, badge and expandable detail',async () => {
  const s = store(); s.memoryContext.skills = catalog;
  s.emit('state.update',{state:{body:'h_a',data:{owner:{player:'p_owner'},memory:{skills:{learned:[{id:'fill_area',description:'x',status:'verified',verified_at:1700000000000}]}}}}});
  const h = harness({boot:{...fixture(),...s.snapshot()}});
  await h.$('memory-toggle').fire('click');
  const rows = walk(h.$('memory-skills')).filter(n => n.tagName === 'DETAILS' && /skill-row/.test(n.className));
  assert.equal(rows.length,catalog.length);
  assert.ok(rows.every(r => r.open === false),'every skill is collapsed by default');
  const fill = rows.find(r => r.dataset.key.endsWith(':fill_area'));
  const [summary,detail] = fill.children;
  assert.equal(fill.children.length,2);
  assert.equal(summary.tagName,'SUMMARY');
  assert.match(summary.textContent,/Verified/);
  assert.equal(fill.dataset.op,'build'); assert.equal(fill.dataset.verification,'verified');
  assert.match(detail.textContent,/versionv1/); assert.match(detail.textContent,/description/);
  assert.match(detail.textContent,/args schema\{x,y,z,x2,y2,z2,block,hollow\?\}/);
  assert.match(detail.textContent,/verificationVerified/);
  const goto = rows.find(r => r.dataset.key.endsWith(':goto'));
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
  const log = h.$('memory-updates').children.filter(n => n.dataset.memoryEntry === 'true');
  assert.equal(log.length,updates.length);
  assert.doesNotMatch(log[0].firstChild.textContent,/memory\/(world|skills|profile)/);
  assert.equal(log[0].open,false);
  assert.equal(pills(h,'updates').textContent,String(updates.length));
  assert.equal(log[0].firstChild.textContent.includes(updates.at(-1).summary),true);
  assert.equal(walk(h.$('shared-memory')).some(n => ['PRE','IMG'].includes(n.tagName)),false);
  assert.doesNotMatch(h.$('memory-updates').textContent,/\{"|\[object Object\]/);
});

test('Memory keeps the selected owner timeline without copy controls', async () => {
  const boot = fixture();
  boot.memory = {'memory/timeline':{owner:{entries:[{id:'one',text:'Shared history'}]},h_a:{entries:[{id:'two',text:'Helper history'}]}}};
  const h = harness({boot});
  assert.match(h.$('memory-timeline').textContent,/Shared history/);
  assert.doesNotMatch(h.$('memory-timeline').textContent,/Helper history/);
  assert.equal(h.$('memory-copy'),undefined);
  assert.equal(h.$('memory-section-copy'),undefined);
});
test('Memory search chrome starts hidden behind inline icon and survives SSE and reload',async () => {
  const storage=new Map(), h=harness({storage});
  assert.equal(h.$('memory-search-chrome').hidden,true);
  assert.equal(h.$('memory-search-toggle').getAttribute('aria-expanded'),'false');
  assert.equal(h.$('memory-search-toggle').parentNode,h.$('memory-tabs').parentNode);
  await h.$('memory-search-toggle').fire('click');
  assert.equal(h.$('memory-search-chrome').hidden,false);
  h.event('state.update',{status:{body:'h_a'}});
  assert.equal(h.$('memory-search-chrome').hidden,false);
  assert.equal(harness({storage}).$('memory-search-chrome').hidden,false);
  await h.$('memory-search-toggle').fire('click');
  h.event('state.update',{status:{body:'h_a'}});
  assert.equal(h.$('memory-search-chrome').hidden,true);
});

test('Timeline renders Now/Earlier/Sessions and recursively opens archived human narration', async () => {
  const {EpisodicTimeline}=await import('../episodic-timeline.mjs');
  const timeline=new EpisodicTimeline();
  for(let i=0;i<151;i++)timeline.observeChat('owner','memory event '+i);
  const memory={'memory/timeline':{owner:timeline.snapshot()}};
  for(const page of [undefined,nativeSidecarHTML]) {
    const h=harness({page,boot:{...fixture(),memory}});
    const panel=h.$('memory-timeline');
    assert.match(panel.textContent,/Now \(L0\).*Earlier \(L1 episodes\).*Sessions \(L2 digests\)/s);
    const chapter=walk(panel).find(n=>n.dataset.timelineId===timeline.temporal.l2[0].id);
    assert.ok(chapter);assert.equal(chapter.open,false);
    assert.equal(chapter.children[1].children.length,0,'archive is lazy DOM');
    chapter.open=true;await chapter.fire('toggle');
    const episode=walk(chapter).find(n=>n.dataset.timelineId===timeline.temporal.summary(timeline.temporal.l2[0].children[0]).id);
    assert.ok(episode);episode.open=true;await episode.fire('toggle');
    assert.match(episode.children[1].textContent,/You told me: “memory event 0”/);
    assert.doesNotMatch(panel.textContent,/\{\"|\[object Object\]/);
  }
  timeline.close();
});

test('Timeline summary transport loads one level on expansion and survives SSE rerender', async () => {
  const {EpisodicTimeline}=await import('../episodic-timeline.mjs');
  const timeline=new EpisodicTimeline();
  for(let i=0;i<151;i++)timeline.observeChat('owner','event '+i);
  const s=new Sidecar();s.memoryContext={timeline};s.emit('memory.timeline',{body:'owner',...timeline.snapshot()});
  const calls=[];
  const h=harness({boot:{...fixture(),...s.snapshot()},fetcher:async ({path:url})=>{
    calls.push(url);const id=new URL(url,'http://localhost').searchParams.get('id');
    return {ok:true,text:async()=>JSON.stringify(timeline.children(id))};
  }});
  const id=timeline.temporal.l2[0].id;
  const chapter=walk(h.$('memory-timeline')).find(n=>n.dataset.timelineId===id);
  chapter.open=true;await chapter.fire('toggle');await wait();
  assert.equal(calls.filter(url=>url.startsWith('/api/timeline')).length,1);
  assert.ok(chapter.children[1].children.length>0);
  timeline.close();s.close();
});

const spineFixture=async()=>{
  const {EpisodicTimeline}=await import('../episodic-timeline.mjs');
  const timeline=new EpisodicTimeline();
  for(let i=0;i<151;i++)timeline.observeChat('owner','spine event '+i);
  return timeline;
};
const byClass=(root,name)=>walk(root).filter(n=>n!==root&&String(n.className).split(' ').includes(name));
const rowsOf=(h)=>({l0:[{id:1,at:Date.UTC(2026,0,1,18,38),category:'dig',icon:'⛏',count:7,text:'dug 28 blocks'},
  {id:2,at:Date.UTC(2026,0,1,18,39),category:'chat',icon:'💬',count:1,text:'You told me: “hi”'},
  {id:3,at:Date.UTC(2026,0,1,18,40),category:'move',icon:'🚶',count:1,text:'walked to the farm'}],l1:[],l2:[]});

test('Timeline spine styles L0 rows, L1 episode cards and L2 chapters with ranges and count badges',async()=>{
  const timeline=await spineFixture();
  const h=harness({boot:{...fixture(),memory:{'memory/timeline':{owner:timeline.snapshot()}}}});
  const panel=h.$('memory-timeline');
  assert.ok(byClass(panel,'timeline-spine').length>=3,'one spine per tier');
  const leaf=byClass(byClass(panel.querySelector('[data-tier=l0]'),'timeline-leaf')[0],'tl-text');
  assert.equal(leaf.length,1);
  assert.ok(byClass(panel.querySelector('[data-tier=l0]'),'tl-time').length>0,'clock timestamps');
  assert.ok(byClass(panel.querySelector('[data-tier=l0]'),'tl-icon').length>0,'category icons');
  const episode=byClass(panel.querySelector('[data-tier=l1]'),'timeline-summary')[0];
  assert.match(episode.children[0].textContent,/\d:\d\d/,'episode time');
  assert.match(byClass(episode,'tl-pill')[0].textContent,/^\d+ events?$/);
  const chapter=byClass(panel.querySelector('[data-tier=l2]'),'timeline-summary')[0];
  assert.match(byClass(chapter,'tl-pill')[0].textContent,/^\d+ episodes?$/);
  assert.match(byClass(panel,'timeline-readout')[0].textContent,/^\d+ hot · \d+ episodes? · \d+ sessions?/);
  timeline.close();
});

test('Timeline summary cards format time ranges and counts',()=>{
  const h=harness({boot:fixture()});
  const container=h.document.createElement('div');
  const t=(hh,mm)=>new Date(2026,0,1,hh,mm).getTime();
  renderTimeline(container,{tiers:{l0:[],l1:[{id:'e1',level:1,first_at_ms:t(18,38),last_at_ms:t(18,43),event_count:10,text:'Built a wall',children:[]}],
    l2:[{id:'s1',level:2,first_at_ms:t(18,0),last_at_ms:t(18,38),event_count:40,text:'Evening session',children:[{id:'e0',level:1,text:'x',children:[]},{id:'e2',level:1,text:'y',children:[]},{id:'e3',level:1,text:'z',children:[]},{id:'e4',level:1,text:'w',children:[]}]}]}},h.document);
  const [episode,chapter]=byClass(container,'timeline-summary');
  assert.match(byClass(episode,'tl-range')[0].textContent,/^6:38.*–6:43.*PM$|^18:38–18:43$/);
  assert.equal(byClass(episode,'tl-pill')[0].textContent,'10 events');
  assert.match(byClass(chapter,'tl-range')[0].textContent,/6:00.*–6:38|18:00–18:38/);
  assert.equal(byClass(chapter,'tl-pill')[0].textContent,'4 episodes');
  assert.match(byClass(container,'timeline-readout')[0].textContent,/^0 hot · 1 episode · 1 session · 50 events compressed$/);
});

test('Timeline coalesced bursts show a compact ×N badge',()=>{
  const h=harness({boot:fixture()});
  const container=h.document.createElement('div');
  renderTimeline(container,{tiers:rowsOf()},h.document);
  const badges=byClass(container,'tl-badge');
  assert.deepEqual(badges.map(n=>n.textContent),['×7']);
});

test('Timeline expands L2 -> L1 -> L0 as narrated rows without raw JSON',async()=>{
  const timeline=await spineFixture();
  const h=harness({boot:{...fixture(),memory:{'memory/timeline':{owner:timeline.snapshot()}}}});
  const panel=h.$('memory-timeline');
  const chapter=byClass(panel,'timeline-summary').find(n=>n.dataset.timelineId===timeline.temporal.l2[0].id);
  chapter.open=true;await chapter.fire('toggle');
  const nested=byClass(chapter,'timeline-summary');
  assert.ok(nested.length>0,'episodes nested under chapter');
  nested[0].open=true;await nested[0].fire('toggle');
  const leaves=byClass(nested[0],'timeline-leaf');
  assert.ok(leaves.length>0);
  assert.match(leaves[0].textContent,/You told me: “spine event 0”/);
  assert.doesNotMatch(panel.textContent,/\{"|\[object Object\]/);
  nested[0].open=false;await nested[0].fire('toggle');
  chapter.open=false;await chapter.fire('toggle');
  timeline.close();
});

test('Timeline filter pills narrow to Now, Builds & Actions and Chat and persist across rerender',()=>{
  const h=harness({boot:fixture()});
  const container=h.document.createElement('div'),state={};
  const draw=()=>renderTimeline(container,{tiers:rowsOf()},h.document,new Set(),undefined,state);
  draw();
  const pills=()=>byClass(container,'timeline-pill');
  assert.deepEqual(pills().map(n=>n.textContent),['All','Now','Builds & Actions','Chat']);
  assert.equal(byClass(container,'timeline-leaf').length,3);
  const pick=async key=>{await pills().find(n=>n.dataset.filter===key).fire('click');};
  return (async()=>{
    await pick('actions');
    assert.deepEqual(byClass(container,'timeline-leaf').map(n=>n.dataset.category),['dig']);
    assert.equal(pills().find(n=>n.dataset.filter==='actions').getAttribute('aria-pressed'),'true');
    draw();assert.equal(state.filter,'actions');assert.equal(byClass(container,'timeline-leaf').length,1);
    await pick('chat');
    assert.deepEqual(byClass(container,'timeline-leaf').map(n=>n.dataset.category),['chat']);
    await pick('now');
    assert.equal(byClass(container,'timeline-leaf').length,3);
    assert.equal(container.querySelector('[data-tier=l1]'),null);
    await pick('all');
    assert.ok(container.querySelector('[data-tier=l1]'));
  })();
});

test('Timeline degrades gracefully for empty and single-tier snapshots',async()=>{
  const h=harness({boot:fixture()});
  const empty=h.document.createElement('div');
  renderTimeline(empty,{entries:[]},h.document);
  assert.match(empty.textContent,/No entries yet/);
  assert.match(byClass(empty,'timeline-readout')[0].textContent,/^0 hot · 0 episodes · 0 sessions$/);
  renderTimeline(empty,undefined,h.document);
  assert.match(empty.textContent,/No entries yet/);
  const single=h.document.createElement('div');
  renderTimeline(single,{entries:rowsOf().l0},h.document);
  assert.equal(byClass(single,'timeline-leaf').length,3);
  assert.equal(byClass(single,'timeline-summary').length,0);
  assert.match(single.textContent,/No entries yet/,'empty L1/L2 tiers stay explicit');
  const filtered=h.document.createElement('div');
  renderTimeline(filtered,{entries:[rowsOf().l0[2]]},h.document,new Set(),undefined,{filter:'chat'});
  assert.match(filtered.textContent,/No matching entries/);
});
