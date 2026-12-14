import test from 'node:test';
import assert from 'node:assert/strict';
import {harness,fixture,walk,wait,response, cogletNode, cogletInspector} from './ui-harness.mjs';
import {nativeSidecarHTML} from '../ui.mjs';
import {Sidecar} from '../sidecar.mjs';
import {NativeTelemetry} from '../native-telemetry.mjs';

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
  const root = h.$('native-prompts');
  for (let i=1;i<=5;i++) await open(disclosure(root,'slow:L' + i));
  assert.doesNotMatch(root.textContent,/\{"instruction":/);
  assert.match(root.textContent,/Ask before building/);
  assert.equal(walk(root).some(n => n.tagName === 'B'),false,'policy never creates markup');
  assert.ok(walk(root).some(n => n.tagName === 'DL'),'shared prompt fields use structured markup');
  await h.$('build-toggle').fire('click');
  await open(disclosure(h.$('shared-work'),'work:task'));
  assert.match(disclosure(h.$('shared-work'),'work:task').textContent,/verification.*nested.*verdict.*passed/);
  const taskSummary = disclosure(h.$('shared-work'),'work:task').firstChild; taskSummary.focus();
  h.$('instrument-rack').scrollTop = 130; root.scrollTop = 24;
  for (let tick=1;tick<=3;tick++) {
    h.event('native.context',{...boot.native,fast_loop:{tick}});
    h.event('task.update',{tasks:[{...boot.tasks[0],progress:{done:tick,total:10}}]});
    for (let i=1;i<=5;i++) assert.equal(disclosure(root,'slow:L' + i).open,true);
    assert.equal(disclosure(h.$('shared-work'),'work:task').open,true);
    assert.match(disclosure(h.$('shared-work'),'work:task').textContent,/verification.*nested.*verdict.*passed/);
    assert.equal(h.$('instrument-rack').scrollTop,130); assert.equal(root.scrollTop,24);
    assert.equal(h.document.activeElement,disclosure(h.$('shared-work'),'work:task').firstChild);
  }
  disclosure(root,'slow:L1').open = false;
  h.event('native.context',{...boot.native,fast_loop:{tick:4}});
  assert.equal(disclosure(root,'slow:L1').open,false,'manual close wins too');
});

test('Slow Prompt keyed layers and lazy nested rows survive changed SSE refreshes',async () => {
  let revision = 0;
  const h = harness({fetcher:request => request.path.includes('slow-loop') ? response({layers:[
    {id:'L1',title:'Policy',policy:JSON.stringify({instruction:'Be kind.\n\n- Respect Stop'}),revision,
      context:{rules:{one:'Ask',two:'Wait'}}},
    {id:'L3',title:'Request',command_id:revision}
  ]}) : undefined});
  await wait(); await h.$('slow-toggle').fire('click');
  await open(disclosure(h.$('slow-layers'),'slow:L1'));
  assert.match(h.$('slow-layers').textContent,/context.*rules.*Ask.*Wait/);
  for (revision=1;revision<4;revision++) {
    h.event('chat.message',{id:'chat' + revision,role:'user',text:'Refresh'}); await wait();
    assert.equal(disclosure(h.$('slow-layers'),'slow:L1').open,true);
    assert.match(h.$('slow-layers').textContent,/context.*rules.*Ask.*Wait/);
    assert.doesNotMatch(h.$('slow-layers').textContent,/\{"instruction":/);
  }
});

test('Slow Prompt policy.text wrappers render prose and retain L1 across refreshes',async () => {
  let revision = 0;
  const h = harness({fetcher:request => request.path.includes('slow-loop') ? response({layers:[
    {id:'L1',title:'Standing Policy',policy:{available:true,text:JSON.stringify({instruction:'Be kind.\n\n- Respect Stop'}),source:'policy'},revision}
  ]}) : undefined});
  await wait(); await h.$('slow-toggle').fire('click');
  await open(disclosure(h.$('slow-layers'),'slow:L1'));
  for (revision=1;revision<3;revision++) {
    h.event('chat.message',{id:'policy' + revision,role:'user',text:'Refresh'}); await wait();
    assert.equal(disclosure(h.$('slow-layers'),'slow:L1').open,true);
    assert.doesNotMatch(h.$('slow-layers').textContent,/\{"instruction":/);
    assert.match(h.$('slow-layers').textContent,/Respect Stop/);
    assert.ok(walk(h.$('slow-layers')).some(n => n.tagName === 'DL'));
  }
});

test('Memory tab, skill disclosure, and scroll remain selected when memory changes',async () => {
  const boot = fixture();
  boot.memory = {skills:{known:[{id:'place',op:'mc.place',description:'Place stock'}]}};
  const h = harness({boot});
  await h.$('memory-toggle').fire('click'); await h.$('memory-tab-skills').fire('click');
  await open(disclosure(h.$('shared-memory'),'memory:Skills:known:place'));
  h.$('memory-skills').scrollTop = 72;
  h.event('state.update',{memory:{...boot.memory,profile:{preferences:['quiet']}}});
  assert.equal(h.$('memory-tab-skills').getAttribute('aria-selected'),'true');
  assert.equal(h.$('memory-skills').hidden,false);
  assert.equal(disclosure(h.$('shared-memory'),'memory:Skills:known:place').open,true);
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
  await cogletNode(h,'speaker').fire('click');
  const inspector = cogletInspector(h), nodes = walk(inspector);
  const summary = nodes.filter(n => n.className === 'fd-coglet-line');
  assert.equal(summary.length,1); assert.match(summary[0].textContent,/speaker.*7 calls.*1 errors.*p95 620ms/);
  assert.equal(inspector.children.filter(n => n.tagName === 'DL').flatMap(walk).filter(n => n.tagName === 'DT' && /^(Calls|State|p95|health|errors|last ms)$/.test(n.textContent)).length,0);
  const charts = nodes.filter(n => n.className === 'fd-spark'); assert.equal(charts.length,2);
  assert.deepEqual(charts.map(n => n.getAttribute('aria-label')),['Inbox latency','Outbox latency']);
  assert.ok(nodes.some(n => n.tagName === 'LINE'));
  assert.equal(charts[0].children.filter(n => n.tagName === 'LINE').length,2);
  assert.equal(charts[1].children.filter(n => n.tagName === 'LINE').length,1);
  const recent = disclosure(inspector,'coglet:speaker'); assert.equal(recent.open,false);
  assert.match(recent.textContent,/inbox.*outbox/s); await open(recent);
  h.event('coglet.status',{...boot.coglets[0],calls:8});
  assert.equal(disclosure(inspector,'coglet:speaker').open,true,'operator drilldown survives updates');
});

test('Bus inspector stays open across changed coglet state and does not bleed to another coglet',async () => {
  const boot = fixture();
  boot.coglets = [{name:'speaker',health:'healthy',internal:{state:{nested:{count:1}}}},{name:'other',health:'healthy'}];
  const h = harness({boot}); await h.$('bus-toggle').fire('click');
  const select = name => cogletNode(h,name).fire('click');
  await select('speaker'); await open(disclosure(cogletInspector(h),'coglet:speaker'));
  h.event('state.update',{coglets:[{...boot.coglets[0],calls:2},boot.coglets[1]]});
  assert.equal(disclosure(cogletInspector(h),'coglet:speaker').open,true);
  await select('other'); assert.equal(disclosure(cogletInspector(h),'coglet:other').open,false);
});
test('server-session replacement with the same owner and helper fences an in-flight Slow X-ray', async () => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  let first = true;
  const boot = {...fixture(),server_session:'one',memory:{profile:{rules:['Old rule']}},
    tasks:[{id:'shared',title:'Old work',status:'running'}],
    native:{factory:{tasks:[{id:'shared',title:'Old patch',status:'queued'}]}},
    recent_events:[{id:1,type:'bus',data:{event:{type:'mc.goto',params:{note:'Old Bus'}}}}]};
  const h = harness({boot,fetcher:request => {
    if (!request.path.includes('slow-loop')) return;
    if (first) { first = false; return pending; }
    return response({layers:[{id:'L1',title:'Fresh policy',content:'Fresh server'}]});
  }});
  for (const [root,pattern] of [['shared-memory',/Old rule/],['shared-work',/Old work/],['shared-factory',/Old patch/],['bus-waterfall',/Old Bus/]])
    assert.match(h.$(root).textContent,pattern);
  h.raw('snapshot',{...fixture(),server_session:'two',tasks:[{id:'shared',title:'New work',status:'running'}]});
  release(response({layers:[{id:'L1',title:'Late policy',content:'Old server response'}]}));
  await wait();
  for (const root of ['shared-memory','shared-work','shared-factory','shared-inspector','native-prompts'])
    assert.doesNotMatch(h.$(root).textContent,/Old rule|Old work|Old patch|Old Bus|Old server response/);
  assert.match(h.$('shared-work').textContent,/New work/);
  assert.match(h.$('slow-layers').textContent,/Fresh server/);
});

test('foreign helper telemetry cannot replace the selected helper on SSE or reconnect', () => {
  const sidecar = new Sidecar();
  const select = body => sidecar.emit('state.update',{status:{body}});
  const update = (body,title) => {
    const goals = [{id:'goal',title,status:'active'}];
    return [
      sidecar.emit('native.context',{body,factory:{tasks:[{id:'patch',title}]}}),
      sidecar.emit('task.update',{body,goals,tasks:[]})
    ];
  };
  select('h_a');
  update('h_a','Pip work');
  const h = harness({boot:sidecar.snapshot()});
  const forward = entry => h.raw(entry.type,entry);
  for (const entry of update('h_b','Foreign work')) forward(entry);
  assert.match(h.$('shared-work').textContent,/Pip work/);
  assert.match(h.$('shared-factory').textContent,/Pip work/);
  assert.equal(sidecar.snapshot().native.body,'h_a');
  assert.equal(sidecar.snapshot().goals[0].title,'Pip work');

  forward(select('h_b'));
  for (const entry of update('h_a','Late work')) forward(entry);
  assert.doesNotMatch(h.$('shared-work').textContent,/Pip work|Late work/);
  assert.doesNotMatch(h.$('shared-factory').textContent,/Pip work|Late work/);
  assert.equal(sidecar.snapshot().native,null);
  assert.deepEqual(sidecar.snapshot().goals,[]);
  for (const entry of update('h_b','Dot work')) forward(entry);
  assert.match(h.$('shared-work').textContent,/Dot work/);
  assert.match(h.$('shared-factory').textContent,/Dot work/);
});

for (const update of ['roster', 'reading']) test('same-helper ' + update + ' transfer clears Work before and after native publish', () => {
  const sidecar = new Sidecar(), body = 'h_a';
  const roster = player => [{body,owner:{player}}];
  const reading = player => ({body,data:{owner:{player,uuid:'uuid-' + player}}});
  sidecar.emit('state.update',{status:{body},bodies:[{body,owner:reading('old').data.owner}],state:reading('old')});
  const telemetry = new NativeTelemetry({body:() => body,scope:target => sidecar.inspectorScope(target),
    emit:(...args) => sidecar.emit(...args)});
  telemetry.goal(body,'Previous owner goal','old-goal');
  telemetry.plannerRequest(body,JSON.stringify({active_request:'Previous owner goal'}));
  const oldScope = sidecar.inspectorScope(), oldContext = sidecar.snapshot().native;
  const h = harness({boot:sidecar.snapshot()});
  assert.match(h.$('shared-work').textContent,/Previous owner goal/);

  const partial = update === 'roster' ? {bodies:roster('new')} : {state:{body,data:{owner:{player:'new'}}}};
  sidecar.emit('state.update',partial);
  h.event('state.update',partial);
  assert.equal(JSON.parse(sidecar.inspectorScope())[1],'new');
  assert.doesNotMatch(h.$('shared-work').textContent,/Previous owner goal/);
  assert.equal(sidecar.snapshot().native,null);
  assert.deepEqual(sidecar.snapshot().goals,[]);
  assert.equal(sidecar.emit('native.context',oldContext,oldScope),null);
  assert.equal(sidecar.emit('task.update',{body,goals:[{title:'Late goal'}]},oldScope),null);
  assert.equal(telemetry.plannerInput(body),null);
  telemetry.clearPlannerInput(body);
  telemetry.publish();
  assert.equal(sidecar.snapshot().native.slow_loop.active_goal,null);
  assert.deepEqual(sidecar.snapshot().goals,[]);
  telemetry.goal(body,'Current owner goal','new-goal');
  assert.equal(sidecar.snapshot().goals[0].title,'Current owner goal');
});
