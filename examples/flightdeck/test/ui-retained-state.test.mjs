import test from 'node:test';
import assert from 'node:assert/strict';
import {harness,fixture,walk,wait,response} from './ui-harness.mjs';
import {nativeSidecarHTML} from '../ui.mjs';

const disclosure = (root,key) => walk(root).find(n => n.tagName === 'DETAILS' && n.dataset.key === key);
const open = async node => { assert.ok(node); node.open = true; await node.fire('toggle'); };

for (const page of [undefined,nativeSidecarHTML]) test('SSE keeps native L1–L5 and nested inspectors open and policy prose readable',async () => {
  const boot = fixture();
  const layers = Array.from({length:5},(_,i) => ({id:'L' + (i+1),title:i ? 'Context' : 'Standing Policy',available:true,
    content:i ? 'Context text' : JSON.stringify({instruction:'Use receipts <b>literally</b>.\n\n- Ask before building\n- Respect Stop'})}));
  boot.native = {slow_loop:{prompt_xray:{layers},observations:[]}};
  boot.tasks = [{id:'task',title:'Build',status:'running',verification:{args:{nested:{verdict:'passed'}}}}];
  const h = harness({boot,page});
  await h.$('slow-toggle').fire('click');
  const root = h.$('loop-context');
  for (let i=1;i<=5;i++) await open(disclosure(root,'native-layer:L' + i));
  assert.doesNotMatch(root.textContent,/\{"instruction":/);
  assert.match(root.textContent,/Ask before building/);
  assert.equal(walk(root).some(n => n.tagName === 'B'),false,'policy never creates markup');
  assert.ok(walk(root).some(n => n.tagName === 'UL'),'policy bullets are semantic lists');
  await h.$('build-toggle').fire('click');
  const button = walk(h.$('task-dag')).find(n => n.tagName === 'BUTTON' && n.textContent === 'Build');
  await button.fire('click');
  await open(disclosure(h.$('task-inspector'),'task:task'));
  await open(disclosure(h.$('task-inspector'),'field:verification'));
  const taskSummary = disclosure(h.$('task-inspector'),'task:task').firstChild; taskSummary.focus();
  h.$('instrument-rack').scrollTop = 130; root.scrollTop = 24;
  for (let tick=1;tick<=3;tick++) {
    h.event('state.update',{native:{...boot.native,fast_loop:{tick}},tasks:[{...boot.tasks[0],progress:{done:tick,total:10}}]});
    for (let i=1;i<=5;i++) assert.equal(disclosure(root,'native-layer:L' + i).open,true);
    assert.equal(disclosure(h.$('task-inspector'),'task:task').open,true);
    assert.equal(disclosure(h.$('task-inspector'),'field:verification').open,true);
    assert.equal(h.$('instrument-rack').scrollTop,130); assert.equal(root.scrollTop,24);
    assert.equal(h.document.activeElement,disclosure(h.$('task-inspector'),'task:task').firstChild);
  }
  disclosure(root,'native-layer:L1').open = false;
  h.event('state.update',{native:{...boot.native,fast_loop:{tick:4}}});
  assert.equal(disclosure(root,'native-layer:L1').open,false,'manual close wins too');
});

test('Slow Prompt keyed layers and lazy nested rows survive changed SSE refreshes',async () => {
  let revision = 0;
  const h = harness({fetcher:request => request.path.includes('slow-loop') ? response({layers:[
    {id:'L1',title:'Policy',policy:JSON.stringify({instruction:'Be kind.\n\n- Respect Stop'}),revision,
      context:{rules:{one:'Ask',two:'Wait'}}},
    {id:'L3',title:'Request',command_id:revision}
  ]}) : undefined});
  await wait(); await h.$('slow-toggle').fire('click');
  await open(disclosure(h.$('slow-layers'),'xray:L1'));
  await open(disclosure(h.$('slow-layers'),'field:context'));
  for (revision=1;revision<4;revision++) {
    h.event('chat.message',{id:'chat' + revision,role:'user',text:'Refresh'}); await wait();
    assert.equal(disclosure(h.$('slow-layers'),'xray:L1').open,true);
    assert.equal(disclosure(h.$('slow-layers'),'field:context').open,true);
    assert.doesNotMatch(h.$('slow-layers').textContent,/\{"instruction":/);
  }
});

test('Slow Prompt policy.text wrappers render prose and retain L1 across refreshes',async () => {
  let revision = 0;
  const h = harness({fetcher:request => request.path.includes('slow-loop') ? response({layers:[
    {id:'L1',title:'Standing Policy',policy:{available:true,text:JSON.stringify({instruction:'Be kind.\n\n- Respect Stop'}),source:'policy'},revision}
  ]}) : undefined});
  await wait(); await h.$('slow-toggle').fire('click');
  await open(disclosure(h.$('slow-layers'),'xray:L1'));
  for (revision=1;revision<3;revision++) {
    h.event('chat.message',{id:'policy' + revision,role:'user',text:'Refresh'}); await wait();
    assert.equal(disclosure(h.$('slow-layers'),'xray:L1').open,true);
    assert.doesNotMatch(h.$('slow-layers').textContent,/\{"instruction":/);
    assert.match(h.$('slow-layers').textContent,/Respect Stop/);
    assert.ok(walk(h.$('slow-layers')).some(n => n.tagName === 'UL'));
  }
});

test('Memory tab, skill disclosure, and scroll remain selected when memory changes',async () => {
  const boot = fixture();
  boot.memory = {skills:{known:[{id:'place',op:'mc.place',description:'Place stock'}]}};
  const h = harness({boot});
  await h.$('memory-toggle').fire('click'); await h.$('memory-tab-skills').fire('click');
  await open(disclosure(h.$('memory-content'),'memskill:place'));
  h.$('memory-skills').scrollTop = 72;
  h.event('state.update',{memory:{...boot.memory,profile:{preferences:['quiet']}}});
  assert.equal(h.$('memory-tab-skills').getAttribute('aria-selected'),'true');
  assert.equal(h.$('memory-skills').hidden,false);
  assert.equal(disclosure(h.$('memory-content'),'memskill:place').open,true);
  assert.equal(h.$('memory-skills').scrollTop,72);
});

test('Build voxel inspector and Materials remain expanded on voxel deltas',async () => {
  const h = harness();
  await h.$('build-toggle').fire('click');
  const cell = {x:0,y:64,z:0,block:'minecraft:stone',state:'planned',proof:{receipt:{status:'waiting'}}};
  const delta = {body:'h_a',job_id:'job',revision:1,base_revision:0,reset:true,total:1,done:0,parts:[],materials:[],upserts:[cell]};
  h.event('voxel.delta',delta);
  await h.$('build-floor').fire('click',{clientX:320,clientY:150});
  await open(disclosure(h.$('voxel-inspection'),'field:proof'));
  h.$('materials').open = true;
  h.event('voxel.delta',{...delta,reset:false,revision:2,base_revision:1,upserts:[{...cell,state:'inflight'}]});
  assert.equal(disclosure(h.$('voxel-inspection'),'field:proof').open,true);
  assert.equal(h.$('materials').open,true);
});

test('Coglet inspector has one compact summary, real SVG histories and collapsed message drilldown',async () => {
  const boot = fixture();
  boot.coglets = [{name:'speaker',health:'healthy',calls:7,errors:1,p95_ms:620,
    internal:{state:{health:'healthy',status:'ready',calls:7,errors:1,last_ms:12,last_error:'previous <failure>'},
      inbox:[{at:'2026-12-12T00:00:00Z',ms:12,kind:'intent'},{at:'2026-12-12T00:00:01Z',ms:620,kind:'intent'}],
      outbox:[{at:'2026-12-12T00:00:02Z',ms:20,status:'failed',kind:'receipt'}]}}];
  const h = harness({boot}); await h.$('bus-toggle').fire('click');
  await walk(h.$('topology')).find(n => n.getAttribute('aria-label') === 'speaker').fire('click');
  const inspector = h.$('coglet-inspector'), nodes = walk(inspector);
  const summary = nodes.filter(n => n.className === 'coglet-summary');
  assert.equal(summary.length,1); assert.match(summary[0].textContent,/speaker.*7 calls.*1 errors.*p95 620ms.*last 12ms.*Copy JSON/);
  assert.equal(inspector.children.filter(n => n.tagName === 'DL').flatMap(walk).filter(n => n.tagName === 'DT' && /^(Calls|State|p95|health|errors|last ms)$/.test(n.textContent)).length,0);
  const charts = nodes.filter(n => n.tagName === 'SVG'); assert.equal(charts.length,2);
  assert.deepEqual(charts.map(n => n.getAttribute('aria-label')),['Message latency','Inbox / Outbox activity']);
  assert.ok(nodes.some(n => n.tagName === 'LINE'));
  for (const color of ['#77c9ff','#ffc568','#6ee7b7']) assert.ok(nodes.some(n => n.tagName === 'LINE' && n.getAttribute('stroke') === color));
  const recent = disclosure(inspector,'coglet-recent:speaker'); assert.equal(recent.open,false);
  assert.match(recent.textContent,/Inbox.*Outbox/s); await open(recent);
  h.event('coglet.status',{...boot.coglets[0],calls:8});
  assert.equal(disclosure(inspector,'coglet-recent:speaker').open,true,'operator drilldown survives updates');
});

test('Bus inspector stays open across changed coglet state and does not bleed to another coglet',async () => {
  const boot = fixture();
  boot.coglets = [{name:'speaker',health:'healthy',internal:{state:{nested:{count:1}}}},{name:'other',health:'healthy'}];
  const h = harness({boot}); await h.$('bus-toggle').fire('click');
  const select = name => walk(h.$('topology')).find(n => n.getAttribute('aria-label') === name).fire('click');
  await select('speaker'); await open(disclosure(h.$('coglet-inspector'),'coglet-all:speaker'));
  h.event('state.update',{coglets:[{...boot.coglets[0],calls:2},boot.coglets[1]]});
  assert.equal(disclosure(h.$('coglet-inspector'),'coglet-all:speaker').open,true);
  await select('other'); assert.equal(disclosure(h.$('coglet-inspector'),'coglet-all:other').open,false);
});