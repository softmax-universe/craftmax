import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';
import { sidecarHTML as html, nativeSidecarHTML } from '../ui.mjs';
import { Sidecar, observeController } from '../sidecar.mjs';
import { observeTraceConnector } from '../trace.mjs';
import {harness,fixture,response,wait,walk,now,setNow} from './ui-harness.mjs';
async function expandStructured(root) {
  const visited = new Set();
  for (;;) {
    const node = walk(root).find(node => node.tagName === 'DETAILS' && !visited.has(node));
    if (!node) return;
    visited.add(node); node.open = true; await node.fire('toggle');
  }
}
test('reply labels follow message attribution, never the selected helper', () => {
  const boot = fixture();
  boot.bodies = [{body:'h_a',name:'Oak'},{body:'h_b',name:'Pip'}];
  boot.status.body = {body:'h_a',name:'Oak'};
  boot.chat = [
    {id:'reply-b',body:'h_b',role:'cogent',text:'Sibling reply'},
    {id:'unknown',body:'missing',role:'cogent',text:'Unknown helper'},
    {id:'unattributed',role:'cogent',text:'No attribution'},
  ];
  const h = harness({boot});
  const labels = walk(h.$('chat-list')).filter(node => node.tagName === 'STRONG').map(node => node.textContent);
  assert.deepEqual(labels,['Pip','Helper','Helper']);
});

const copyPill = root => walk(root).find(node => node.className === 'copy-json');
const noJSONDump = root => {
  assert.equal(walk(root).some(node => node.tagName === 'PRE'),false);
  assert.doesNotMatch(root.textContent,/"(?:status|evidence|blocks|x)"\s*:/);
};

test('expanded receipts use grids, grouped block evidence and lossless Copy JSON with feedback',async () => {
  const copied = [], h = harness({clipboard:{writeText:async value => copied.push(value)}});
  const blocks = [{block:'minecraft:stone',x:1,y:64,z:2},{block:'minecraft:stone',x:2,y:64,z:2},
    {block:'minecraft:dirt',pos:{x:3,y:64,z:2},note:'<img src=x>'}];
  const receipt = {source:'adapter',result:{status:'done',code:'queried',evidence:{blocks},
    other:[null,false,{latency_ms:5.5565829999881357,empty:[],nested:{value:'safe'}}]}};
  h.event('action.result',{id:'evidence',body:'h_a',op:'mc.query',latency_ms:5.5565829999881357,receipt});
  await h.$('filter-tools').fire('click');
  const chip = h.$('chat-list').firstChild;
  await expandStructured(chip);
  noJSONDump(chip);
  assert.match(chip.textContent,/minecraft:stone × 2/);
  assert.match(chip.textContent,/minecraft:dirt × 1/);
  assert.match(chip.textContent,/1 \/ 64 \/ 2/);
  assert.match(chip.textContent,/6ms/);
  assert.doesNotMatch(chip.textContent,/5\.55658/);
  assert.equal(walk(chip).some(node => node.tagName === 'IMG'),false);
  assert.ok(walk(chip).some(node => node.tagName === 'DL'));
  const copy = copyPill(chip); await copy.fire('click');
  assert.equal(copy.textContent,'Copied');
  assert.deepEqual(JSON.parse(copied.at(-1)).receipt,receipt);
  h.timeouts.at(-1)(); assert.equal(copy.textContent,'Copy JSON');
});

test('clipboard denial stays a compact retryable pill and never exposes a raw fallback',async () => {
  const h = harness();
  h.event('action.result',{id:'a',body:'h_a',op:'mc.place',receipt:{status:'done'}});
  await h.$('filter-ops').fire('click');
  const root = h.$('chat-list'), copy = copyPill(root);
  await copy.fire('click'); assert.equal(copy.textContent,'Copy failed'); noJSONDump(root);
  h.timeouts.at(-1)(); assert.equal(copy.textContent,'Copy JSON');
});

test('latencies round consistently in connection, op, bus summary and coglet inspector',async () => {
  const boot = fixture(); boot.status.latency_ms = 5.5565829999881357;
  boot.coglets = [{name:'adapter',health:'healthy',p95_ms:0.25}];
  const h = harness({boot});
  assert.match(h.$('connection').textContent,/6ms/);
  assert.match(h.$('bus-toggle').textContent,/<1ms/);
  await h.$('bus-toggle').fire('click');
  await walk(h.$('topology')).find(node => node.getAttribute('aria-label') === 'adapter').fire('click');
  assert.match(h.$('coglet-inspector').textContent,/<1ms/);
  h.event('action.result',{id:'a',body:'h_a',op:'mc.place',latency_ms:0.25,receipt:{status:'done'}});
  await h.$('filter-ops').fire('click'); assert.match(h.$('chat-list').textContent,/<1ms/);
  h.event('state.update',{status:{latency_ms:0,bus_p95_ms:12.99999}});
  assert.match(h.$('connection').textContent,/0ms/); assert.match(h.$('bus-toggle').textContent,/p95 13ms/);
});

test('presence runs coalesce before retention, keep latest time and do not cross real events or changed payloads',async () => {
  const h = harness(); await h.$('bus-toggle').fire('click');
  await h.$('bus-presence').fire('click');
  h.event('bus',{publisher:'adapter',event:{type:'act',params:{op:'mc.place'}}},1);
  for (let n = 2; n < 705; n++) h.event('presence.update',{body:'h_a',mood:'idle'},n);
  const feed = h.$('bus-waterfall');
  assert.equal(feed.children.length,2); assert.match(feed.firstChild.textContent,/×703/);
  assert.match(feed.children[1].textContent,/mc.place/);
  await feed.firstChild.firstChild.fire('click');
  await expandStructured(feed.firstChild); noJSONDump(feed.firstChild);
  assert.match(feed.firstChild.textContent,/704/);
  h.event('presence.update',{body:'h_b',mood:'idle'},705);
  h.event('presence.update',{body:'h_b',mood:'thinking'},706);
  assert.equal(feed.children.length,4);
  h.event('bus',{event:{type:'intent'},publisher:'speaker'},707);
  h.event('presence.update',{body:'h_b',mood:'thinking'},708);
  assert.equal(feed.children.length,6);
});

test('snapshot coalescing and additive bus filters preserve all selected categories including empty and All',async () => {
  const boot = fixture();
  boot.recent_events = [packet('bus',{publisher:'speaker',event:{type:'intent'}},1),
    packet('presence.update',{mood:'idle'},2),packet('presence.update',{mood:'idle'},3),
    packet('bus',{publisher:'adapter',event:{type:'act',params:{op:'mc.place'}}},4),packet('error',{message:'oops'},5)];
  const h = harness({boot}); await h.$('bus-toggle').fire('click');
  const feed = h.$('bus-waterfall'); assert.equal(feed.children.length,3);
  assert.equal(h.$('bus-presence').getAttribute('aria-pressed'),'false');
  await h.$('bus-presence').fire('click'); assert.equal(feed.children.length,4); assert.match(feed.textContent,/×2/);
  assert.equal(h.$('bus-all').getAttribute('aria-pressed'),'true');
  await h.$('bus-all').fire('click'); assert.match(feed.textContent,/No matching/);
  await h.$('bus-intent').fire('click'); assert.equal(feed.children.length,1);
  await h.$('bus-errors').fire('click'); assert.equal(feed.children.length,2);
  assert.match(feed.textContent,/oops|error/);
  await h.$('bus-all').fire('click'); assert.equal(feed.children.length,4);
});

test('event, coglet and task inspectors expose valid Copy JSON without visual dumps',async () => {
  const copied = [], boot = fixture();
  boot.tasks = [{id:'task',title:'Build',status:'running',claim:{owner:'David'},verification:{args:{ok:true}}}];
  boot.coglets = [{name:'adapter',health:'healthy',grants:['mc.place']}];
  const h = harness({boot,clipboard:{writeText:async value => copied.push(value)}});
  await h.$('task-dag').firstChild.firstChild.fire('click');
  await expandStructured(h.$('task-inspector')); noJSONDump(h.$('task-inspector'));
  await copyPill(h.$('task-inspector')).fire('click'); assert.deepEqual(JSON.parse(copied.at(-1)),boot.tasks[0]);
  await h.$('bus-toggle').fire('click');
  await walk(h.$('topology')).find(node => node.getAttribute('aria-label') === 'adapter').fire('click');
  await copyPill(h.$('coglet-inspector')).fire('click'); assert.deepEqual(JSON.parse(copied.at(-1)),boot.coglets[0]);
  h.event('bus',{publisher:'adapter',event:{type:'act',params:{op:'mc.place',args:{x:1}}}},10);
  await h.$('bus-waterfall').firstChild.firstChild.fire('click');
  await expandStructured(h.$('bus-waterfall')); noJSONDump(h.$('bus-waterfall'));
  await copyPill(h.$('bus-waterfall')).fire('click'); assert.equal(JSON.parse(copied.at(-1)).data.event.params.args.x,1);
});

test('feed hierarchy uses mood tints, receipt icons and no HUD or clear plumbing text',async () => {
  const h = harness(); await h.$('filter-hud').fire('click');
  for (const [n,mood] of ['thinking','working','listening','celebrating'].entries())
    h.event('presence.update',{body:'h_a',mood,milestoneText:mood},n+1);
  h.event('hud.update',{body:'h_a',text:''},5); h.event('hud.update',{body:'h_a',text:'clear'},6);
  const chips = h.$('chat-list').children;
  assert.deepEqual(chips.map(node => node.dataset.tone),['thinking','working','listening','success']);
  assert.equal(chips.every(node => node.firstChild.className === 'feed-icon'),true);
  assert.doesNotMatch(h.$('chat-list').textContent,/HUD ·|clear/);
});

test('model settings render role, model and type/status table for both runtime variants',() => {
  for (const page of [nativeSidecarHTML]) {
    assert.match(page,/<table class="model-table">/);
    assert.match(page,/<th scope="col">Role<\/th><th scope="col">Model<\/th><th scope="col">Type \/ Status<\/th>/);
  }
  const boot = fixture(); boot.status.models = {choices:['model/a'],selected:{fast:'model/a',slow:'model/a',face:'model/a',factory:'model/a'}};
  const h = harness({page:nativeSidecarHTML,boot});
  assert.equal(h.$('model-pickers').tagName,'TBODY');
  assert.equal(h.$('model-pickers').children.length,4);
  assert.equal(h.$('model-pickers').children.every(row => row.tagName === 'TR' && row.children.length === 3),true);
});


test('thought notices remain distinct from player-facing speech at boot and live, with additive filtering',async () => {
  const sidecar = new Sidecar(); sidecar.pinThread('thread');
  const thought = {method:'chat.thought',params:{thread:'thread',message:{id:'thought',seq:1,text:'Consider the roof',at:iso(1)}}};
  sidecar.notice(thought);
  sidecar.notice({method:'chat.message',params:{thread:'thread',message:{id:'said',seq:2,role:'cogent',text:'I can build that.',at:iso(2)}}});
  sidecar.notice({method:'chat.thought',params:{thread:'foreign',message:{id:'bad',text:'foreign secret'}}});
  const snap = sidecar.snapshot(), boot = {...fixture(),chat:snap.chat,thoughts:snap.thoughts};
  assert.equal(boot.chat.length,1); assert.equal(boot.thoughts.length,1); assert.equal(boot.thoughts[0].role,'thought');
  assert.equal(boot.thoughts[0].receipt,undefined);
  const h = harness({boot});
  assert.doesNotMatch(h.$('chat-list').textContent,/Consider the roof/);
  assert.match(h.$('chat-list').textContent,/I can build that/);
  await h.$('filter-thought').fire('click');
  const card = h.$('chat-list').children.find(node => node.className === 'bubble thought');
  assert.match(card.textContent,/💭 Thinking.*Consider the roof/s);
  assert.equal(card.dataset.tone,'thinking');
  h.event('chat.thought',{id:'live-thought',text:'Check the corners',time:iso(3)},3);
  assert.match(h.$('chat-list').textContent,/Check the corners/);
  await h.$('filter-ops').fire('click');
  assert.match(h.$('chat-list').textContent,/Check the corners/);
  await h.$('filter-thought').fire('click');
  assert.doesNotMatch(h.$('chat-list').textContent,/Check the corners|Consider the roof/);
  assert.match(h.$('chat-list').textContent,/I can build that/);
});

test('JSON tool output and JSON chat code fences use structured rendering, not syntax dumps',async () => {
  const boot = fixture();
  boot.chat = [{id:'raw',role:'cogent',text:'{"status":"done","result":{"count":2}}'},
    {id:'fence',role:'cogent',text:'Result:\n```json\n{"blocks":[{"block":"stone","x":1,"y":2,"z":3}]}\n```'}];
  const h = harness({boot}); await expandStructured(h.$('chat-list')); noJSONDump(h.$('chat-list'));
  assert.match(h.$('chat-list').textContent,/stone × 1/);
});

const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const iso = ms => new Date(1797000000000 + ms).toISOString();
const packet = (type,data,id,ms=Number(id) || 0) => ({type,id,time:iso(ms),data});
test('keyboard and pointer splitter updates persist, and panel disclosures remain independent',async () => {
  const h = harness();
  assert.equal(h.$('build-body').hidden,true);
  assert.equal(h.$('work-body').hidden,false);
  await h.$('splitter').fire('keydown',{key:'ArrowLeft'});
  assert.equal(h.$('splitter').getAttribute('aria-valuenow'),'48');
  await h.$('splitter').fire('pointerdown',{button:0,pointerId:1});
  await h.$('splitter').fire('pointermove',{pointerId:1,clientX:384});
  await h.$('splitter').fire('pointerup');
  assert.equal(h.$('splitter').getAttribute('aria-valuenow'),'60');
  for (const id of ['memory','build','factory','slow','bus']) await h.$(id+'-toggle').fire('click');
  for (const id of ['memory','build','work','factory','slow','bus']) assert.equal(h.$(id+'-body').hidden,false);
  for (const id of ['memory','build','work','factory','slow','bus']) assert.equal(h.$(id+'-solo'),undefined);
  for (const id of ['build','work','factory','bus']) await h.$(id+'-toggle').fire('click');
  await h.$('vitals-toggle').fire('click');
  const reloaded = harness({storage:h.storage});
  assert.equal(reloaded.$('splitter').getAttribute('aria-valuenow'),'60');
  assert.equal(reloaded.$('slow-toggle').getAttribute('aria-expanded'),'true');
  assert.equal(reloaded.$('work-body').hidden,true);
  assert.equal(reloaded.$('vitals').hidden,false);
  await reloaded.$('slow-toggle').fire('click');
  assert.equal(reloaded.$('slow-body').hidden,true);
  assert.equal(reloaded.$('memory-body').hidden,false);
});

test('roster shortcut targets the owner body and unified Stop always attempts cancel plus scoped actions',async () => {
  const h = harness({fetcher:request => request.path === '/api/cancel' ? response({error:'Cancel refused'},false) : undefined});
  assert.match(h.$('roster').children[0].textContent,/1 Oak · Building/);
  assert.equal(await h.key({key:'2'}),true);
  assert.deepEqual(h.calls.at(-1).body,{body:'h_b'});
  h.event('state.update',{status:{body:'h_b'}});
  assert.equal(h.$('roster').children[1].getAttribute('aria-pressed'),'true');
  await h.$('stop').fire('click');
  assert.deepEqual(h.calls.filter(call => call.method === 'POST').slice(-2).map(call => [call.path,call.body]),[
    ['/api/cancel',{body:'h_b'}],['/api/action',{body:'h_b',op:'mc.stop',args:{}}]
  ]);
  await h.$('stop').fire('click',{shiftKey:true});
  assert.deepEqual(h.calls.slice(-3).map(call => call.body),[{fleet:true},
    {body:'h_a',op:'mc.stop',args:{}},{body:'h_b',op:'mc.stop',args:{}}]);
  assert.match(h.$('chat-notice').textContent,/Cancel refused/);
});

test('diagnostics copy raw Markdown and unread errors are marked only when opened',async () => {
  const copied = [];
  const trace = '# Trace\n<script>hostile</script>';
  const h = harness({clipboard:{writeText:async value => copied.push(value)},
    fetcher:request => request.path.startsWith('/api/trace') ? {ok:true,text:async () => trace} : undefined});
  assert.match(h.$('connection').textContent,/Fabric/);
  h.event('error',{message:'<b>literal</b>'});
  assert.match(h.$('unread-errors').getAttribute('aria-label'),/1 unread/);
  await h.$('connection').fire('click');
  assert.equal(h.$('error-popover').hidden,true);
  await h.$('copy-trace').fire('click');
  assert.deepEqual(copied,[trace]);
  assert.equal(h.calls.at(-1).path,'/api/trace?format=md');
  await h.$('unread-errors').fire('click');
  assert.equal(h.$('diagnostics').hidden,true);
  assert.match(h.$('errors').textContent,/<b>literal<\/b>/);
  assert.match(h.$('unread-errors').getAttribute('aria-label'),/0 unread/);
  await h.key({key:'Escape'});
  assert.equal(h.$('error-popover').hidden,true);
  assert.equal(h.document.activeElement,h.$('unread-errors'));
});

test('chat retains keyed bubbles and scroll during rAF bursts, with scoped additive filters and refusal rollups',async () => {
  const boot = fixture();
  boot.chat = [{id:'say',role:'user',text:'**Please** <img src=x>',at:iso(1)}];
  const h = harness({boot,holdFrames:true});
  await wait(); h.flush();
  const chat = h.$('chat-list'), say = chat.firstChild;
  assert.equal(walk(say).find(node => node.tagName === 'STRONG' && node.textContent === 'Please').textContent,'Please');
  assert.equal(walk(say).some(node => node.tagName === 'IMG'),false);
  chat.scrollTop = 200;
  const adapter = (status,code) => ({source:'adapter',result:{status,code}});
  const builder = {publisher:'factory/builder/t_103',body:'h_a'};
  h.event('action.start',{...builder,id:'a',op:'mc.place'},2);
  h.event('action.result',{...builder,id:'a',receipt:adapter('done')},3);
  h.event('action.result',{...builder,id:'b',op:'mc.fill_area',receipt:adapter('rejected','not_in_claim')},4);
  h.event('action.result',{id:'foreign',body:'h_b',op:'mc.goto',receipt:adapter('done')},5);
  h.event('action.start',{id:'query',body:'h_a',op:'mc_query'},6);
  h.event('hud.update',{body:'h_a',text:'Building'},7);
  h.event('hud.update',{body:'h_a',text:'Building'},8);
  h.event('chat.message',{id:'receipt',role:'assistant',receipt:true,text:'Shown',at:iso(9)},9);
  assert.equal(h.frames.length,1);
  assert.equal(chat.children.length,1);
  h.flush();
  assert.equal(chat.firstChild,say);
  assert.equal(chat.scrollTop,200);
  assert.doesNotMatch(chat.textContent,/Minecraft shown receipt/);
  assert.ok(walk(chat).some(node => node.getAttribute('aria-label') === 'Shown receipt'));
  assert.equal(h.$('hud-whisper').hidden,true);
  await h.$('filter-ops').fire('click'); h.flush();
  assert.equal(chat.firstChild,say);
  assert.match(chat.textContent,/Builder t_103 · 2 steps \(1 ok \/ 1 refused\)/);
  assert.equal(chat.children.filter(node => node.className === 'receipt bad').length,1);
  assert.doesNotMatch(chat.textContent,/mc.goto|mc_query/);
  await h.$('filter-scope').fire('click');
  await h.$('filter-tools').fire('click');
  await h.$('filter-hud').fire('click'); h.flush();
  assert.match(chat.textContent,/mc.goto/);
  assert.match(chat.textContent,/mc_query/);
  assert.equal(chat.children.filter(node => node.className === 'hud-chip').length,1);
  await h.$('filter-ops').fire('click'); h.flush();
  assert.equal(chat.firstChild,say);
  assert.doesNotMatch(chat.textContent,/Builder t_103/);
  h.tick(); await wait(); h.flush();
  assert.equal(chat.firstChild,say);
  assert.equal(chat.replacements,undefined);
});

test('Tools includes cognitive calls from the bounded activity tail',async()=>{
  const boot=fixture();
  boot.status.live_activity={activity_tail:[{kind:'tool',tool:'goal_create',at:iso(1),status:'pending'},
    {kind:'result',tool:'goal_create',at:iso(2),status:'succeeded'},
    {kind:'tool',tool:'verdict',at:iso(3),status:'pending'}]};
  const h=harness({boot});await wait();
  await h.$('filter-tools').fire('click');
  assert.match(h.$('chat-list').textContent,/goal_create · succeeded/);
  assert.match(h.$('chat-list').textContent,/verdict · pending/);
  assert.equal(walk(h.$('chat-list')).filter(node=>node.tagName==='SUMMARY' && node.textContent.includes('goal_create · succeeded')).length,1);
});
test('composer preserves Shift+Enter, submits with Enter, and discloses live voice settings by mode',async () => {
  const h = harness();
  const input = h.$('chat-input');
  assert.equal(await h.key({key:'/'}),true);
  assert.equal(h.document.activeElement,input);
  assert.equal(h.$('voice-status').hidden,true);
  h.$('voice-mode').value = 'ptt'; await h.$('voice-mode').fire('change');
  assert.equal(h.$('voice-record').hidden,false);
  assert.equal(h.$('duplex-controls').hidden,true);
  h.$('voice-mode').value = 'duplex'; await h.$('voice-mode').fire('change');
  assert.equal(h.$('duplex-controls').hidden,false);
  assert.match(h.$('wake-label').textContent,/Oak, Pip/);
  assert.equal(h.$('voice-record').hidden,true);
  input.value = 'first\nsecond'; input.scrollHeight = 62; await input.fire('input');
  assert.equal(input.style.height,'62px');
  assert.equal(await input.fire('keydown',{key:'Enter',shiftKey:true}),false);
  assert.equal(await input.fire('keydown',{key:'Enter'}),true);
  await wait();
  assert.deepEqual(h.calls.at(-1).body,{text:'first\nsecond'});
  assert.equal(input.value,'');
});

for (const [name,page] of [['legacy',html],['native',nativeSidecarHTML]]) test(name + ' vitals are read-only and track the selected helper inventory',async () => {
  const boot = fixture();
  boot.state.bodies[0].data.inventory = [{item:'stone',count:12}];
  const h = harness({boot,page});
  for (const id of ['rack-expand','rack-minimize','action-follow','action-goto','action-inventory','action-notice'])
    assert.equal(h.$(id),undefined,id);
  await h.$('vitals-toggle').fire('click');
  assert.match(h.$('vitals-toggle').textContent,/18 HP · 5.0m/);
  assert.match(h.$('inventory').textContent,/stone/);
  assert.equal(h.$('inventory-status').textContent,'Inventory · live state');
  h.event('state.update',{status:{body:'h_b'}});
  assert.doesNotMatch(h.$('inventory').textContent,/stone/);
  assert.equal(h.$('inventory-status').textContent,'Inventory unavailable');
  assert.equal(h.calls.some(call => call.path === '/api/action'),false);
});

test('voxel deltas open a new build, retain manual collapse, and render receipt-aware canvases and parts',async () => {
  const h = harness();
  const material = {block:'minecraft:stone',rgb:[125,125,125],placed:1,observed:0,total:2};
  const part = {id:'wall',name:'West wall'};
  const placed = {x:0,y:64,z:0,block:material.block,state:'confirmed',outcome:'placed',part:part.id};
  const refused = {x:0,y:65,z:0,block:material.block,state:'refused',code:'not_in_claim',part:part.id};
  const delta = {body:'h_a',job_id:'job',base_revision:0,revision:1,reset:true,total:2,done:1,
    counts:{refused:1},parts:[part],materials:[material],upserts:[placed,refused,
      {x:1,y:64,z:0,block:material.block,state:'planned',part:part.id}]};
  h.event('voxel.delta',delta);
  assert.equal(h.$('build-body').hidden,false);
  assert.match(h.$('build-toggle').textContent,/West wall · 1\/2 blocks \(50%\).*1 refused/);
  assert.equal(h.$('build-iso').canvasCalls.some(call => call[0] === 'fill' && call[1] === 'rgb(125,125,125)'),true);
  assert.match(h.$('material-list').textContent,/1 placed/);
  await h.$('build-parts').children[1].fire('click');
  assert.equal(h.$('build-parts').children[1].getAttribute('aria-pressed'),'true');
  await h.$('orbit').fire('click');
  assert.match(h.$('orbit').textContent,/90°/);
  await h.$('build-floor').fire('pointermove',{clientX:330,clientY:160});
  assert.match(h.$('voxel-hover').textContent,/65.*refused/);
  await h.$('build-floor').fire('click',{clientX:330,clientY:160});
  assert.match(h.$('voxel-inspection').textContent,/not_in_claim/);
  await h.$('build-toggle').fire('click');
  h.event('voxel.delta',{...delta,reset:false,base_revision:1,revision:2,upserts:[]});
  assert.equal(h.$('build-body').hidden,true);
  h.event('voxel.delta',{...delta,job_id:'job2',revision:3});
  assert.equal(h.$('build-body').hidden,false);
});

test('3D build view: drag rotates yaw and clamps pitch, wheel and buttons zoom within bounds, reset restores',async () => {
  const h = harness();
  const stone = {block:'minecraft:stone',rgb:[125,125,125],placed:1,observed:0,total:2};
  const cells = [{x:0,y:64,z:0,block:stone.block,state:'confirmed'},{x:0,y:65,z:0,block:stone.block,state:'planned'}];
  h.event('voxel.delta',{body:'h_a',job_id:'job',base_revision:0,revision:1,reset:true,total:2,done:2,counts:{},parts:[],
    materials:[stone],upserts:cells});
  const iso = h.$('build-iso'), drawn = () => iso.canvasCalls.length;
  const pointer = (type,clientX,clientY,pointerId=1) => iso.fire(type,{clientX,clientY,pointerId,button:0});
  const last = () => iso.canvasCalls.filter(call => call[0] === 'moveTo').at(-1);
  assert.equal(h.$('view-zoom').textContent,'100%');
  assert.match(h.$('orbit').textContent,/0°/);
  const before = drawn();
  await pointer('pointerdown',300,150);
  await pointer('pointermove',340,150);
  assert.equal(iso.style.cursor,'grabbing');
  assert.ok(drawn() > before, 'drag repaints the canvas');
  assert.notEqual(h.$('orbit').textContent.match(/\d+/)[0],'0');
  await pointer('pointerup',340,150);
  assert.equal(iso.style.cursor,'');
  const angle = () => Number(h.$('orbit').textContent.match(/\d+/)[0]);
  const draggedAngle = angle();
  await h.$('orbit').fire('click');
  assert.equal(angle(),(draggedAngle+90)%360,'Orbit adds exactly 90 degrees after a free drag');
  // vertical drag clamps pitch: huge drags down then up never throw and stay paintable
  for (const y of [100000,-100000]) {
    await pointer('pointerdown',300,150); await pointer('pointermove',300,150+y); await pointer('pointerup',300,150+y);
    assert.ok(last().slice(1).every(Number.isFinite), 'clamped pitch keeps projection finite');
  }
  // zoom: wheel in and out, bounded at both ends
  let prevented = false;
  await iso.fire('wheel',{deltaY:-100,deltaMode:0,preventDefault(){ prevented = true; }});
  assert.equal(prevented,true);
  assert.ok(parseInt(h.$('view-zoom').textContent) > 100);
  for (let i = 0; i < 40; i++) await iso.fire('wheel',{deltaY:-500,deltaMode:0});
  assert.equal(h.$('view-zoom').textContent,'600%');
  assert.equal(h.$('zoom-in').disabled,true);
  for (let i = 0; i < 60; i++) await h.$('zoom-out').fire('click');
  assert.equal(h.$('view-zoom').textContent,'40%');
  assert.equal(h.$('zoom-out').disabled,true);
  assert.equal(h.$('zoom-in').disabled,false);
  await h.$('zoom-in').fire('click');
  assert.equal(h.$('view-zoom').textContent,'50%');
  // pinch zoom with two pointers
  await h.$('view-reset').fire('click');
  await pointer('pointerdown',300,150,1); await pointer('pointerdown',340,150,2);
  await pointer('pointermove',380,150,2);
  assert.ok(parseInt(h.$('view-zoom').textContent) > 100);
  await pointer('pointerup',380,150,2); await pointer('pointerup',300,150,1);
  // reset restores rotation and zoom; Orbit still steps 90 degrees
  await h.$('view-reset').fire('click');
  assert.equal(h.$('view-zoom').textContent,'100%');
  assert.match(h.$('orbit').textContent,/0°/);
  await h.$('orbit').fire('click');
  assert.match(h.$('orbit').textContent,/90°/);
});

test('3D build view: a click selects a voxel but a drag past 4px does not; Y cutaway and floorplan stay in sync',async () => {
  const h = harness();
  const stone = {block:'minecraft:stone',rgb:[125,125,125],placed:1,observed:0,total:2};
  const cells = [{x:0,y:64,z:0,block:stone.block,state:'confirmed'},{x:0,y:65,z:0,block:stone.block,state:'refused',code:'not_in_claim'},{x:1,y:64,z:0,block:stone.block,state:'planned'}];
  h.event('voxel.delta',{body:'h_a',job_id:'job',base_revision:0,revision:1,reset:true,total:3,done:1,counts:{refused:1},
    parts:[],materials:[stone],upserts:cells});
  const iso = h.$('build-iso'), pointer = (type,clientX,clientY) => iso.fire(type,{clientX,clientY,pointerId:1,button:0});
  const top = cells[1], pick = {clientX:320,clientY:150};
  // drag of 20px then release over the canvas: the trailing click must not select
  await pointer('pointerdown',pick.clientX,pick.clientY);
  await pointer('pointermove',pick.clientX+20,pick.clientY);
  await pointer('pointerup',pick.clientX+20,pick.clientY);
  await iso.fire('click',{clientX:pick.clientX+20,clientY:pick.clientY});
  assert.equal(h.$('voxel-inspection').hidden,true);
  // Pointerup must enforce the threshold even if no move event arrived.
  await pointer('pointerdown',pick.clientX,pick.clientY);
  await pointer('pointerup',pick.clientX+5,pick.clientY);
  await iso.fire('click',pick);
  assert.equal(h.$('voxel-inspection').hidden,true);
  // 3px jitter stays under the threshold: it is a click
  await pointer('pointerdown',pick.clientX,pick.clientY);
  await pointer('pointermove',pick.clientX+2,pick.clientY+2);
  await pointer('pointerup',pick.clientX+2,pick.clientY+2);
  await iso.fire('click',pick);
  assert.equal(h.$('voxel-inspection').hidden,false);
  assert.match(h.$('voxel-inspection').textContent,/minecraft:stone|not_in_claim/);
  // the next plain click after a drag is not swallowed
  await pointer('pointerdown',100,100); await pointer('pointermove',160,100); await pointer('pointerup',160,100);
  await iso.fire('click',{clientX:160,clientY:100});
  await pointer('pointerdown',pick.clientX,pick.clientY); await pointer('pointerup',pick.clientX,pick.clientY);
  await iso.fire('click',pick);
  assert.equal(h.$('voxel-inspection').hidden,false);
  // cutaway slider still hides the upper layer from both canvases while rotated
  h.$('build-y').value = '64'; await h.$('build-y').fire('input');
  assert.equal(h.$('build-elevation').textContent,'64');
  const fills = canvas => canvas.canvasCalls.filter(call => call[0] === 'fill');
  const floor = h.$('build-floor');
  floor.canvasCalls.length = 0; await h.$('build-floor').fire('click',{clientX:320,clientY:150});
  assert.equal(h.$('voxel-inspection').hidden,false);
  assert.ok(fills(floor).length > 0);
});

test('3D drag suppression is local to iso, and empty Y layers retain floorplan overlays',async () => {
  const h = harness(), iso = h.$('build-iso'), floor = h.$('build-floor');
  const cell = y => ({x:0,y,z:0,block:'minecraft:stone',state:'planned'});
  h.event('voxel.delta',{body:'h_a',job_id:'job',base_revision:0,revision:1,reset:true,total:2,done:0,
    parts:[],materials:[],upserts:[cell(64),cell(66)]});
  for (const [type,x] of [['pointerdown',300],['pointermove',330],['pointerup',330]]) {
    await iso.fire(type,{clientX:x,clientY:150,pointerId:1,button:0});
  }
  // A drag released elsewhere need not produce a click on iso.
  await floor.fire('click',{clientX:320,clientY:150});
  assert.equal(h.$('voxel-inspection').hidden,false,'next floorplan click must not be swallowed');
  floor.canvasCalls.length = 0;
  h.$('build-y').value = '65'; await h.$('build-y').fire('input');
  assert.equal(h.$('build-elevation').textContent,'65');
  assert.ok(floor.canvasCalls.some(call => call[0] === 'arc'),'helper reach remains on empty layer');
});

test('work groups live workers and follows task dependency links with housekeeping hidden by default',async () => {
  const boot = fixture();
  boot.goals = [{id:'g',title:'Make shelter',status:'active'}];
  boot.tasks = [{id:'a',goal_id:'g',title:'Gather stone',status:'done'},{id:'b',goal_id:'g',title:'Build wall',
    status:'running',loop:{phase:'verify',worker:'builder'},progress:{done:3,total:4},depends_on:['a'],
    doneCondition:'Protect entrance',handoff:'inspection requested',claim:'owned',verdict:'rejected'},
    {id:'c',title:'craftmax.md sync',goal_id:'g',housekeeping:true,status:'running'}];
  const h = harness({boot});
  assert.match(h.$('work-toggle').textContent,/Make shelter · 1\/2 tasks · Build wall 75% · 1 verifier rejects/);
  assert.match(h.$('worker-cards').textContent,/WHATBuild wallWHYProtect entranceHOWinspection requested/);
  assert.equal(walk(h.$('worker-cards')).find(node => node.getAttribute('aria-current') === 'step').textContent,'verify');
  const dag = h.$('task-dag');
  assert.match(dag.textContent,/Gather stone→Build wall/);
  assert.doesNotMatch(dag.textContent,/craftmax.md/);
  await walk(dag).find(node => node.tagName === 'BUTTON' && node.textContent === 'Build wall').fire('click');
  assert.match(h.$('task-inspector').textContent,/Protect entrance.*inspection requested.*owned.*rejected/);
  h.$('hide-housekeeping').checked = false; await h.$('hide-housekeeping').fire('change');
  assert.match(dag.textContent,/craftmax.md/);
});

test('live sidecar build deltas group design chips and close the cancelled build summary',async () => {
  const sidecar = new Sidecar(), observe = observeController(sidecar);
  sidecar.emit('state.update',{status:fixture().status,bodies:fixture().bodies});
  const h = harness({boot:sidecar.snapshot()});
  sidecar.clients.add({writableLength:0,write(frame){
    const {type,data,id} = JSON.parse(frame.split('data: ')[1]);
    if (type === 'voxel.delta') h.event(type,data,id);
    return true;
  }});
  const build = (id,type,params) => observe({kind:'event',name:'speaker',event:{id,type,params}});
  const cells = [
    {x:0,y:0,z:0,block:'minecraft:stone',part:'base'},
    {x:2,y:0,z:0,block:'minecraft:glass',part:'base'},
    {x:1,y:3,z:0,block:'minecraft:stone',part:'tower'},
  ];
  build('start','act',{request_id:'r',actuator:'mc_build',args:{body:'h_a',
    design:{revision:'v1',origin:{x:10,y:64,z:20},cells}}});
  assert.equal(h.$('build-body').hidden,true);
  build('ack','answered',{request_id:'r',result:{source:'controller',job_id:'j',status:'running',total:3,cells:[]}});
  assert.equal(h.$('build-body').hidden,false);
  assert.deepEqual(h.$('build-parts').children.map(node=>node.textContent),['All parts','base','tower']);
  await h.$('build-parts').children[1].fire('click');
  assert.equal(h.$('build-y').max,'64');
  sidecar.emit('controller.job.ended',{kind:'build',job_id:'j',status:'cancelled'});
  assert.match(h.$('build-toggle').textContent,/Build Plan · Idle/);
  assert.equal(h.$('build-body').hidden,true);
  await h.$('build-toggle').fire('click');
  assert.deepEqual(h.$('build-parts').children.map(node=>node.textContent),['All parts','base','tower']);
});

test('live HUD and presence history follows the selected helper and dedupes per body',async () => {
  const sidecar = new Sidecar();
  sidecar.emit('state.update',{status:fixture().status,bodies:fixture().bodies});
  const h = harness({boot:sidecar.snapshot()});
  sidecar.clients.add({writableLength:0,write(frame){
    const {type,data,id} = JSON.parse(frame.split('data: ')[1]);
    if (['state.update','hud.update','presence.update'].includes(type)) h.event(type,data,id);
    return true;
  }});
  await h.$('filter-hud').fire('click');
  sidecar.emit('hud.update',{text:'Working',source:'task'});
  sidecar.emit('hud.update',{text:'Working',source:'task'});
  const build = {id:'build-a',op:'mc.build',body:'h_a'};
  sidecar.emit('action.start',build);
  sidecar.emit('action.result',{...build,receipt:{source:'controller',job_id:'j',status:'running'}});
  sidecar.emit('controller.job.ended',{kind:'build',job_id:'j',status:'cancelled'});
  const milestone = sidecar.snapshot().recent_events.findLast(entry=>entry.type==='presence.update');
  assert.equal(milestone.data.body,'h_a');
  const chat = h.$('chat-list');
  assert.match(chat.textContent,/Working/);
  assert.ok(chat.textContent.includes(milestone.data.milestoneText));
  sidecar.emit('state.update',{status:{body:'h_b'}});
  assert.doesNotMatch(chat.textContent,/Working/);
  assert.ok(!chat.textContent.includes(milestone.data.milestoneText));
  sidecar.emit('hud.update',{text:'Working',source:'task'});
  assert.equal(chat.textContent.match(/Working/g)?.length,1);
  await h.$('filter-scope').fire('click');
  assert.equal(chat.textContent.match(/Working/g)?.length,2);
});

test('slow X-ray renders sanitized layers closed by default and badges changed layers on a new turn',async () => {
  let command = 'one', x = 1;
  const feed = () => ({
    total:{estimate:{count:170}},
    layers:[
      {id:'L1',title:'Policy',policy:'<b>literal</b>'},
      {id:'L2',title:'Registration',bodies:[{body:'h_a',play_profile:'creative'}],actuators:['mc_place']},
      {id:'L3',title:'Gaze',command_id:command,owner_snapshot:{looking_at:{x,y:64,z:1,block:'minecraft:stone'}}},
      {id:'L4',title:'Memory',blackboard:{}},
      {id:'L5',title:'Inbox',counts:{queued:1},recent:[{type:'steer',stage:'queued'}]}
    ]
  });
  const h = harness({fetcher:request => request.path.includes('slow-loop') ? response(feed()) : undefined});
  await wait();
  assert.match(h.$('slow-toggle').textContent,/model\/speaker · 170 est. tok .* 0 changed · 1 steer queued/);
  await h.$('slow-toggle').fire('click');
  assert.equal(h.$('grounding').children.length,3);
  assert.equal(h.$('slow-layers').children.every(node => !node.open),true);
  command = 'two'; x = 2;
  h.event('chat.message',{id:'new',role:'user',text:'Look here'});
  await wait();
  assert.match(h.$('slow-toggle').textContent,/2 \/ 64 \/ 1 · 1 changed/);
  assert.deepEqual(h.$('slow-layers').children.filter(node => node.firstChild.textContent.includes('CHANGED'))
    .map(node => node.firstChild.textContent),['L3 · GazeCHANGED']);
  assert.match(h.$('slow-layers').textContent,/<b>literal<\/b>/);
});

test('slow X-ray renders native L1 standing policy as readable text, not a metadata table',async () => {
  const text = 'You control a helper.\n\nOutput contract:\n- reply: text <b>x</b>';
  const feed = {total:{estimate:{count:90}},layers:[
    {id:'L1',title:'Standing Policy & Output Contract',policy:{available:true,source:'native.slow_loop.prompt_xray',text,bytes:60,estimate:{count:15}}},
    {id:'L2',title:'Installed Skill Catalog',skills:[{id:'come'}]},{id:'L3',title:'Owner Request',owner_request:'come'},
    {id:'L4',title:'World Observation',observation:{}},{id:'L5',title:'Adapter Receipts',receipts:[]}]};
  const h = harness({fetcher:request => request.path.includes('slow-loop') ? response(feed) : undefined});
  await wait();
  await h.$('slow-toggle').fire('click');
  const first = h.$('slow-layers').children[0];
  assert.equal(walk(first).some(node => node.className === 'policy-text' && node.textContent === text),true);
  assert.doesNotMatch(first.textContent,/available|unknown|reason/);
  assert.equal(walk(first).some(node => node.tagName === 'B'),false);
});

test('FD-5 Ops shows sanitized adapter-only receipts at boot and live, coalescing mirrored actions',async () => {
  const sidecar = new Sidecar(), body = 'h_a', trace = observeTraceConnector(sidecar,body);
  sidecar.emit('state.update',{status:{body}});
  const receipt = (id,op,code) => ({
    id,body,op,source:'adapter',result:{status:'done',code,note:'sk-fixturePrivate'}
  });
  trace.outcome(receipt('boot-wire','mc.place','placed'));
  const h = harness({boot:sidecar.snapshot()});
  await h.$('filter-ops').fire('click');
  const chips = () => h.$('chat-list').children.filter(node => node.className === 'receipt');
  assert.equal(chips().length,1);
  assert.match(chips()[0].textContent,/mc.place · done · placed/);
  assert.match(chips()[0].textContent,/publisheradapter/);
  assert.doesNotMatch(chips()[0].textContent,/sk-fixturePrivate/);

  sidecar.clients.add({writableLength:0,write(frame) {
    const event = JSON.parse(frame.split('data: ')[1]);
    if (['presence.update','action.start','action.result','trace.action'].includes(event.type))
      h.event(event.type,event.data,event.id,Date.parse(event.time)-now);
    return true;
  }});
  const wire = receipt('live-wire','mc.goto','arrived');
  trace.outcome(wire);
  assert.equal(chips().length,2);
  const action = {id:'logical',op:wire.op,body,publisher:'speaker'};
  sidecar.emit('action.start',action);
  sidecar.emit('action.result',{...action,receipt:{request_id:action.id,value:wire}});
  assert.equal(chips().length,2);
  assert.match(chips().find(chip => chip.textContent.startsWith('mc.goto')).textContent,/publisherspeaker/);
  trace.outcome(wire);
  assert.equal(chips().length,2);
  trace.outcome(receipt('other-wire','mc.goto','arrived'));
  assert.equal(chips().length,3);
  const reconnected = harness({boot:sidecar.snapshot()});
  await reconnected.$('filter-ops').fire('click');
  assert.equal(reconnected.$('chat-list').children.filter(node => node.className === 'receipt').length,3);
});

test('FD-5 Ops renders the wire fill timeout as a failure at boot, live and after its mirror',async()=>{
  const {op,message}=JSON.parse(readFileSync(new URL('../../../spec/v0.1/examples/valid/result.mc.fill_area.timed_out.json',import.meta.url)));
  const sidecar=new Sidecar(),body='h_a',trace=observeTraceConnector(sidecar,body);
  sidecar.emit('state.update',{status:{body}});
  const wire={id:message.id,body,op,source:'adapter',result:message.result};
  trace.outcome(wire);
  const check=(h,count)=>{
    const chips=h.$('chat-list').children.filter(node=>node.className.split(' ').includes('receipt'));
    assert.equal(chips.length,count);
    for(const chip of chips) {
      assert.match(chip.textContent,/mc.fill_area · timed_out · deadline/);
      assert.equal(chip.className,'receipt bad');
    }
  };
  const h=harness({boot:sidecar.snapshot()});
  await h.$('filter-ops').fire('click');
  check(h,1);
  sidecar.clients.add({writableLength:0,write(frame) {
    const event=JSON.parse(frame.split('data: ')[1]);
    if(event.type==='action.result')h.event(event.type,event.data,event.id);
    return true;
  }});
  const live={...wire,id:'live-timeout'};
  trace.outcome(live);
  check(h,2);
  sidecar.emit('action.result',{id:'logical-timeout',op,body,receipt:{request_id:'logical-timeout',value:live}});
  check(h,2);
  const reconnected=harness({boot:sidecar.snapshot()});
  await reconnected.$('filter-ops').fire('click');
  check(reconnected,2);
});

test('active read-only memory projections count as healthy in the bus summary',async () => {
  const {memoryCogletStatuses}=await import('../memory-coglets.mjs');
  const boot = fixture();
  boot.status = {...boot.status,mode:'coglet'};
  boot.coglets = [{name:'adapter',health:'healthy'},...memoryCogletStatuses({})];
  assert.equal(boot.coglets.length,6);
  const h = harness({boot});
  assert.match(h.$('bus-toggle').textContent,/6\/6 healthy/);
});
test('runtime topology has one SVG and the waterfall highlights indirect correlated hops across filters',async () => {
  const boot = fixture();
  boot.status = {...boot.status,mode:'coglet',presence:{present:1,limit:2,held:1}};
  boot.coglets = [{name:'speaker',health:'healthy',p95_ms:32},{name:'adapter',health:'running',data_revision:'d2',grants:['mc.place']}];
  const h = harness({boot});
  h.event('bus',{publisher:'speaker',event:{id:'a',type:'intent',to:'adapter',correlation_id:'c'}},2);
  h.event('bus',{publisher:'adapter',event:{id:'b',type:'act',params:{correlation_id:'c',request_id:'r',op:'mc.place'}}},3);
  h.event('bus',{publisher:'adapter',event:{id:'c',type:'answered',params:{request_id:'r',status:'failed'}}},4);
  assert.match(h.$('bus-toggle').textContent,/2\/2 healthy · Presence 1\/2 · 1 held · max p95 32ms · answered/);
  await h.$('bus-toggle').fire('click');
  const topology = h.$('topology');
  assert.equal(topology.children.length,1);
  assert.match(topology.textContent,/Native FSF/);
  await walk(topology).find(node => node.getAttribute('aria-label') === 'adapter').fire('click');
  assert.match(h.$('coglet-inspector').textContent,/d2.*mc.place/s);
  const waterfall = h.$('bus-waterfall');
  await waterfall.children[0].firstChild.fire('click');
  assert.equal(waterfall.children.every(row => row.firstChild.getAttribute('data-correlated') === 'true'),true);
  await h.$('bus-adapter').fire('click');
  await h.$('bus-errors').fire('click');
  assert.equal(waterfall.children.length,1);
  assert.equal(waterfall.firstChild.firstChild.getAttribute('data-correlated'),'true');
  await h.$('bus-errors').fire('click');
  assert.match(waterfall.textContent,/answered/);
});

test('coglet inspector omits N/A /code, /data and Grants rows instead of printing unknown',async () => {
  const boot = fixture();
  boot.status = {...boot.status,mode:'coglet'};
  boot.coglets = [{name:'paper',class:'Adapter',health:'healthy',status:'ready',calls:3},
    {name:'fast',class:'Interface',health:'healthy',code_revision:'rev1'}];
  const h = harness({boot});
  await h.$('bus-toggle').fire('click');
  const open = async name => walk(h.$('topology')).find(node => node.getAttribute('aria-label') === name).fire('click');
  await open('minecraft');
  const adapter = h.$('coglet-inspector').textContent;
  assert.match(adapter,/Coglet.*minecraft/s);assert.match(adapter,/Calls/);
  assert.doesNotMatch(adapter,/\/code|\/data|Grants/);
  assert.doesNotMatch(h.$('coglet-inspector').firstChild.nextSibling?.textContent ?? '',/unknown/);
  await open('minecraft');await open('fast');
  assert.match(h.$('coglet-inspector').textContent,/\/code.*rev1/s);
  assert.doesNotMatch(h.$('coglet-inspector').textContent,/\/data|Grants/);
});
test('live coglet click-to-inspect renders structured state, inbox, outbox and context without raw JSON',async () => {
  const boot = fixture();
  boot.status = {...boot.status,mode:'coglet'};
  const h = harness({boot});
  h.event('coglet.status',{name:'fast',class:'Interface',health:'healthy',status:'ready',calls:3,p95_ms:41,
    internal:{state:{health:'healthy',calls:3,last_ms:41},inbox:[{at:'2026-12-12T00:00:00.000Z',from:'product',kind:'primitive.start',summary:'mc.goto {"x":1}',ms:2}],
      outbox:[{at:'2026-12-12T00:00:01.000Z',to:'paper',kind:'mc.goto',summary:'mc.goto -> done',ms:41}],context:{active_op:'mc.goto'}}});
  h.event('bus',{publisher:'product',event:{id:'n1',type:'primitive.start',from:'product',to:'fast',ms:2,summary:'mc.goto'},direction:'product -> fast'});
  await h.$('bus-toggle').fire('click');
  assert.match(h.$('bus-toggle').textContent,/1\/1 healthy/);
  await walk(h.$('topology')).find(node => node.getAttribute('aria-label') === 'fast').fire('click');
  const text = h.$('coglet-inspector').textContent;
  assert.match(text,/Inbox/);assert.match(text,/product · primitive\.start · mc\.goto/);
  assert.match(text,/Outbox.*minecraft · mc\.goto · mc\.goto -> done · 41ms/s);
  assert.match(text,/active op.*mc\.goto/s);
  assert.doesNotMatch(text,/"health"|"calls"|\{"health/);
  await h.$('bus-all').fire('click');
  assert.match(h.$('bus-waterfall').textContent,/product · primitive\.start · fast · 2ms/);
});

test('Work renders live Fast/Slow loop context and Factory is a separate panel',async () => {
  const h = harness();
  assert.equal(h.$('work-body').hidden,false);
  assert.equal(h.$('factory-body').hidden,true);
  assert.match(h.$('work-toggle').textContent,/^Work · /);
  assert.match(h.$('factory-toggle').textContent,/^Factory · /);
  assert.doesNotMatch(h.$('work-toggle').textContent,/Factory/);
  h.event('native.context',{
    fast_loop:{active_op:{op:'mc.goto',args:'{"x":1}'},motion:{position:{x:1,y:64,z:3},owner_distance:5,activity:'walking'},
      tick_budget:{deadline_ms:10000,state:'running'},receipts:[{op:'mc.goto',status:'done',ms:812}]},
    slow_loop:{active_goal:{title:'come here',status:'active'},plan:{action:{skill:'come',args:'{}'},model_ms:500},
      prompt_xray:{layers:[{id:'L1',title:'Standing policy',size_est:300,content:'Use exact receipt evidence <b>safely</b>'},{id:'L3',title:'Owner request',available:false}]},observations:[{summary:'hp 18'}]},
    factory:{counts:{queued:1,running:1,done:1,failed:0},tasks:[{id:'t1',title:'Add mc.sleep',status:'running',progress:{percent:66}},
      {id:'t2',title:'Add capability mc.dance',status:'queued',progress:{percent:0},capability_gap:{op:'mc.dance'}}],
    results:[{kind:'verifier',outcome:'passed',summary:'Add mc.sleep'},{kind:'capability_gap',outcome:'requested',summary:'Add capability mc.dance',op:'mc.dance',code:'not_advertised'}]}});
  h.flush();
  const fast = h.$('loop-context').textContent;
  assert.match(fast,/Active op.*mc\.goto/s);assert.match(fast,/Position.*1,64,3/s);assert.match(fast,/Tick budget.*running.*10000ms/s);
  assert.match(fast,/Recent receipts.*mc\.goto done 812ms/s);assert.match(fast,/Goal.*come here · active/s);
  assert.match(fast,/Prompt X-ray.*L1 ~300tok · L3 \(n\/a\)/s);assert.match(fast,/Plan.*come \{\}/s);
  assert.match(fast,/L1 · Standing policy.*Use exact receipt evidence <b>safely<\/b>/s);
  assert.match(fast,/L3 · Owner request.*Not part of the native planner input/s);
  assert.equal(walk(h.$('loop-context')).some(node => node.tagName === 'B'),false);
  // Work carries no Factory content; Factory content only lives in the Factory panel.
  assert.doesNotMatch(fast,/Add mc\.sleep|Results queue|Factory tasks/);
  assert.equal(h.$('factory-tasks').textContent.length > 0 && h.$('loop-context').textContent.includes('Factory'),false);
  await h.$('factory-toggle').fire('click');
  assert.equal(h.$('factory-body').hidden,false);
  assert.match(h.$('factory-tasks').textContent,/1 queued · 1 running · 1 done · 0 failed/);
  assert.match(h.$('factory-tasks').textContent,/running · Add mc\.sleep · 66%/);
  assert.match(h.$('factory-tasks').textContent,/queued · Add capability mc\.dance · 0% · gap mc\.dance/);
  assert.match(h.$('factory-results').textContent,/verifier · passed · Add mc\.sleep/);
  assert.match(h.$('factory-results').textContent,/capability gap · requested · Add capability mc\.dance · mc\.dance · not_advertised/);
  for (const id of ['factory-skills','factory-candidates','factory-tasks','factory-patches','factory-receipts','factory-results'])
    assert.doesNotMatch(h.$(id).textContent,/Active op|Prompt X-ray/);
});

test('Factory panel shows observed skills, gaps, patches with target badge, Fast Loop receipts and audit',async () => {
  const h = harness();
  await h.$('factory-toggle').fire('click');
  assert.match(h.$('factory-skills').textContent,/No skills observed/);
  assert.match(h.$('factory-patches').textContent,/No patches generated/);
  h.event('native.context',{factory:{counts:{queued:1,running:0,done:0,failed:0},tasks:[],results:[],
    skills:{installed:[{id:'goto',op:'mc.goto',uses:3,failures:2},{id:'dig',op:'mc.dig',uses:0,failures:0}],used:1,
      candidates:[{id:'c1',kind:'skill',op:'add',target:'mc.dance',reason:'missing primitive mc.dance',code:'not_advertised'}]},
    patches:{counts:{queued:0,running:0,done:1,failed:1},
      patches:[{id:'p1',kind:'coglet',op:'update',target:'fast',summary:'Raise goto retry budget',status:'done',stage:'applied'},
        {id:'p2',kind:'skill',op:'update',target:'goto',summary:'Fix goto args <b>x</b>',status:'failed',stage:'rejected'}],
      receipts:[{patch:'p1',kind:'coglet',target:'fast',status:'applied',ms:12},{patch:'p2',kind:'skill',target:'goto',status:'rejected',code:'bad_args',ms:3}],
      audit:[{at:1,patch:'p1',event:'applied',actor:'fast'},{at:0,patch:'p1',event:'proposed',actor:'factory',detail:'coglet:fast Raise goto retry budget'}]}}});
  h.flush();
  assert.match(h.$('factory-toggle').textContent,/Factory · 2 skills observed · 1 gaps · 2 patches · 0 pending · 1 rejected/);
  assert.match(h.$('factory-skills').textContent,/goto · mc\.goto · 3 used · 2 failed/);
  assert.match(h.$('factory-skills').textContent,/dig · mc\.dig · 0 used/);
  assert.match(h.$('factory-candidates').textContent,/skill add · mc\.dance · missing primitive mc\.dance · not_advertised/);
  const patches = h.$('factory-patches');
  assert.match(patches.textContent,/fast.*coglet update · done \(applied\).*Raise goto retry budget/s);
  assert.equal(walk(patches).some(node => node.className === 'badge target-coglet' && node.textContent === 'fast'),true);
  assert.match(patches.textContent,/goto.*skill update · failed \(rejected\)/s);
  assert.equal(walk(patches).some(node => node.tagName === 'B'),false);
  assert.match(h.$('factory-receipts').textContent,/Fast Loop · applied · coglet fast · 12ms/);
  assert.match(h.$('factory-receipts').textContent,/Fast Loop · rejected · skill goto · bad_args · 3ms/);
  assert.match(h.$('factory-audit').textContent,/factory · proposed · p1 · coglet:fast Raise goto retry budget/);
});

test('source stays bounded and browser code uses safe text/DOM APIs inside the responsive shell',() => {
  const directory = new URL('../',import.meta.url);
  for (const name of readdirSync(directory).filter(name => /^ui(?:-.+)?\.mjs$/.test(name))) {
    const source = readFileSync(new URL(name,directory),'utf8');
    assert.ok(source.split('\n').length < (name === 'ui.mjs' ? 1000 : 500),name);
    assert.doesNotMatch(source,/\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/);
  }
  assert.match(html,/grid-template-columns:minmax\(0,var\(--split,50%\)\) 8px minmax\(0,1fr\)/);
  assert.match(html,/@media \(max-width:599px\)/);
  assert.equal([...html.matchAll(/id="stop"/g)].length,1);
});

test('a voxel revision gap requests an authoritative snapshot without applying partial deltas',async () => {
  const boot = fixture();
  boot.build_plan = {body:'h_a',revision:2,job_id:'build',total:1,done:0,
    voxels:[{x:0,y:64,z:0,block:'minecraft:stone',state:'planned'}]};
  let finish;
  const h = harness({boot,fetcher:request => request.path === '/api/build-plan'
    ? new Promise(resolve => { finish = resolve; }) : undefined});
  h.event('voxel.delta',{body:'h_a',base_revision:4,revision:5,total:1,done:1,upserts:[]});
  assert.match(h.$('build-toggle').textContent,/0\/1 blocks/);
  assert.equal(h.calls.filter(call => call.path === '/api/build-plan').length,2);
  finish(response({...boot.build_plan,revision:5,done:1,voxels:[{x:0,y:64,z:0,block:'minecraft:stone',state:'confirmed'}]}));
  await wait();
  assert.match(h.$('build-toggle').textContent,/Build Plan · Idle/);
  await h.$('build-toggle').fire('click');
  assert.equal(h.$('build-iso').canvasCalls.some(call => call[0] === 'fill'),true);
});

test('completed voxel history is idle and a subsequent anonymous build opens afresh', async () => {
  const h = harness();
  const cell = {x:0,y:64,z:0,block:'minecraft:stone',state:'inflight'};
  const delta = {body:'h_a',base_revision:0,revision:1,reset:true,total:1,done:0,parts:[],materials:[],upserts:[cell]};
  h.event('voxel.delta',delta);
  assert.equal(h.$('build-body').hidden,false);
  await h.$('build-toggle').fire('click');
  h.event('voxel.delta',{...delta,reset:false,base_revision:1,revision:2,done:1,upserts:[{...cell,state:'confirmed'}]});
  assert.match(h.$('build-toggle').textContent,/Build Plan · Idle/);
  assert.equal(h.$('build-body').hidden,true);
  h.event('voxel.delta',{...delta,reset:false,base_revision:2,revision:3});
  assert.equal(h.$('build-body').hidden,false);
});

test('launcher-shaped adapter URL never invents Fabric identity', () => {
  const boot = fixture(); boot.status.adapter = 'ws://127.0.0.1:25680';
  const h = harness({boot});
  assert.match(h.$('connection').textContent,/Adapter/);
  assert.doesNotMatch(h.$('connection').textContent,/Paper|Fabric/);
  h.event('state.update',{status:{adapter_kind:'Fabric'}});
  assert.match(h.$('connection').textContent,/Fabric/);
  h.event('state.update',{status:{adapter_kind:'Paper',latency_ms:8}});
  assert.match(h.$('connection').textContent,/Fabric · 8ms/);
  assert.doesNotMatch(h.$('connection').textContent,/Paper/);
});

for (const [type, ok] of [['state.update', true], ['snapshot', false]]) test('native model drafts survive '+type+' and save '+(ok ? 'success' : 'refusal'), async () => {
  const config = model => ({choices:['one','two','three'],
    selected:{fast:model,slow:model,face:model,factory:model}});
  const boot=fixture(), frames=[];
  boot.status.models=config('one');
  let finish;
  const h=harness({page:nativeSidecarHTML,boot,holdFrames:true,
    fetcher({path,...options}) {
      if (options.method!=='POST') return {ok:true,text:async()=> '{}'};
      assert.equal(path,'/api/models');
      assert.equal(options.method,'POST');
      return new Promise(resolve=>{finish=(value,ok=true)=>resolve({ok,text:async()=>JSON.stringify(value)});});
    }});
  assert.equal(h.$('model-settings'),undefined);

  const form=h.$('native-model-settings');
  const edit = async (role, value) => {
    const select = h.$('model-'+role);
    select.value = value;
    await select.fire('change');
  };
  await edit('fast','two');
  h.event(type,{status:{...boot.status,models:config('three')}},'before-save');
  h.flush();
  assert.equal(h.$('model-fast').value,'two');
  assert.equal(h.$('model-slow').value,'three');
  const first=form.fire('submit');
  await form.fire('submit'); // A pending save cannot send a second request.
  await edit('slow','two');
  h.event(type,{status:{...boot.status,models:config('one')}},'during-save');
  finish(ok ? config('three') : {error:'Refused'},ok);
  await first;
  assert.equal(h.$('model-fast').value,ok ? 'one' : 'two');
  assert.equal(h.$('model-slow').value,'two');
  assert.equal(h.$('model-face').value,'one');
  assert.match(h.$('model-notice').textContent,ok ? /Saved/ : /Refused/);
  const second=form.fire('submit');
  const saves=h.calls.filter(call=>call.method==='POST');
  assert.deepEqual(saves.map(call=>call.body),[
    {...config('three').selected,fast:'two'},
    {...config('one').selected,fast:ok ? 'one' : 'two',slow:'two'},
  ]);
  finish({...config('one'),selected:saves[1].body});
  await second;
  h.event(type,{status:{...boot.status,models:config('three')}},'after-save');
  h.flush();
  assert.equal(h.$('model-slow').value,'three');
});

test('macos-ptt voice.hud partials mirror in the composer preview without becoming chat, and clear on clear/admission/TTL',async () => {
  const h = harness();await wait();
  const before = h.$('chat-list').textContent;
  const send = value => h.raw('voice.hud',value);
  send({state:'listening',turn:'t1',text:'',source:'macos-ptt',key:'Right ⌥'});
  assert.equal(h.$('voice-mirror').hidden,false);
  assert.match(h.$('voice-mirror-badge').textContent,/macos-ptt · Right ⌥/);
  send({state:'partial',turn:'t1',text:'build a <b>tower</b>',source:'macos-ptt',key:'Right ⌥'});
  assert.match(h.$('voice-mirror-text').textContent,/build a <b>tower<\/b>/);
  assert.equal(walk(h.$('voice-mirror')).some(n => n.tagName === 'B' && n.textContent === 'tower'),false);
  assert.equal(h.$('chat-list').textContent,before);assert.equal(h.calls.some(c => c.path === '/api/chat'),false);
  send({state:'clear',turn:'t1'});assert.equal(h.$('voice-mirror').hidden,true);
  send({state:'partial',turn:'t2',text:'again',source:'macos-ptt',key:'Right ⌥'});assert.equal(h.$('voice-mirror').hidden,false);
  h.event('chat.message',{id:'u1',role:'user',text:'again'});assert.equal(h.$('voice-mirror').hidden,true);
  send({state:'partial',turn:'t3',text:'stale',source:'macos-ptt',key:'Right ⌥'});assert.equal(h.$('voice-mirror').hidden,false);
  const savedNow = now; setNow(now + 10_000);h.tick();setNow(savedNow);assert.equal(h.$('voice-mirror').hidden,true);
  send({state:'partial',turn:'t4',text:'x'});h.event('snapshot',{chat:[]});assert.equal(h.$('voice-mirror').hidden,true);
});

const spatialFixture = () => {
  const boot = fixture();
  boot.status.steering_scope = 'selection-1';
  boot.bodies = [{body:'h_a',name:'Oak',verb:'Building'},{body:'h_b',name:'Pip',pos:{x:6,y:64,z:2}},
    {body:'h_c',name:'Dot',pos:{x:-5,y:64,z:3}}];
  boot.state = {body:'h_a',data:{pos:{x:0,y:64,z:0},owner:{player:'David',online:true,stop_epoch:'e1',
    pos:{x:3,y:64,z:4},snapshot:{looking_at:{x:40,y:64,z:0,block:'minecraft:stone'}}}}};
  return boot;
};
const roof = {id:'roof',name:'Spruce Roof'};
const roofDelta = {body:'h_a',job_id:'job',base_revision:0,revision:1,reset:true,total:3,done:0,counts:{refused:2},parts:[roof],
  materials:[{block:'minecraft:stone',rgb:[1,2,3],placed:0,observed:0,total:3}],
  upserts:[{x:0,y:64,z:0,block:'minecraft:stone',state:'refused',code:'out_of_reach',part:'roof'},
    {x:2,y:64,z:0,block:'minecraft:stone',state:'refused',code:'out_of_reach',part:'roof'},
    {x:1,y:64,z:1,block:'minecraft:stone',state:'planned',part:'roof'}]};
const ghost = {body:'h_a',preview_id:'pv1',digest:'ab'.repeat(32),state:'draft',count:3,owner_stop_epoch:'e1',
  bbox:{min:{x:0,y:64,z:0},max:{x:2,y:64,z:1}},expires_at:now + 60_000};

test('ghost bar shows the in-game confirm instruction and draft Clear binds to the exact current tuple',async () => {
  const h = harness({boot:spatialFixture()});
  h.event('voxel.delta',roofDelta);
  assert.equal(h.$('preview-bar').hidden,true);
  h.event('spatial.update',{body:'h_a',preview:ghost,claim:null,floor_y:null});
  assert.equal(h.$('preview-bar').hidden,false);
  assert.match(h.$('preview-text').textContent,/pv1.*abababababab.*3 cells/);
  assert.equal(h.$('preview-approve'),undefined);
  assert.match(h.$('preview-text').textContent,/confirm in Minecraft: \/helper preview pv1 confirm/);
  assert.equal(h.calls.some(call=>call.path==='/api/preview'),false);
  await h.$('preview-clear').fire('click');
  assert.deepEqual(h.calls.at(-1),{path:'/api/preview',method:'POST',
    body:{decision:'clear',body:'h_a',preview_id:'pv1',digest:ghost.digest,owner_stop_epoch:'e1'}});
  h.event('spatial.update',{body:'h_a',preview:{...ghost,state:'confirmed'}});
  assert.equal(h.$('preview-clear').disabled,true);
  // A rotated owner stop_epoch disables both buttons without a server round trip.
  const before = h.calls.length;
  h.event('state.update',{state:{body:'h_a',data:{owner:{player:'David',online:true,stop_epoch:'e2'}}}});
  assert.equal(h.$('preview-clear').disabled,true);
  assert.match(h.$('preview-text').textContent,/stale/);
  await h.$('preview-clear').fire('click');
  assert.equal(h.calls.filter(call => call.path === '/api/preview').length,1);
  assert.equal(h.calls.length,before);
  h.event('spatial.update',{body:'h_a',preview:null,claim:null,floor_y:null});
  assert.equal(h.$('preview-bar').hidden,true);
});

test('part chips and refused cells pre-bind structured steer context and bounded retry',async () => {
  const h = harness({boot:spatialFixture()});
  h.event('voxel.delta',roofDelta);
  assert.equal(h.$('part-actions').hidden,true);
  await h.$('build-parts').children[1].fire('click');
  assert.equal(h.$('part-actions').hidden,false);
  assert.match(h.$('part-target').textContent,/Spruce Roof · 0,64,0\.\.2,64,1/);
  await h.$('steer-part').fire('click');
  assert.equal(h.$('steer-context').hidden,false);
  assert.match(h.$('steer-pill').textContent,/Spruce Roof · 0,64,0\.\.2,64,1/);
  h.$('chat-input').value = 'make it spruce';
  await h.$('chat-form').fire('submit');
  assert.equal(h.calls.at(-1).path,'/api/chat');
  assert.deepEqual(h.calls.at(-1).body,{text:'make it spruce',steer:{
    body:'h_a',scope:'selection-1',revision:1,job_id:'job',mode:'steer',part_id:'roof',cells:[]}});
  assert.equal(h.$('steer-context').hidden,true);
  // Clicking a refused cell narrows the bbox to the refused cluster and offers a bounded retry.
  await h.$('build-parts').children[0].fire('click');
  await h.$('build-floor').fire('click',{clientX:1,clientY:1});
  await h.$('build-parts').children[1].fire('click');
  assert.equal(h.$('retry-stance').hidden,true);
});

test('retry from stance only appears for all-out_of_reach refusal clusters', async () => {
  const h = harness({boot:spatialFixture()});
  h.event('voxel.delta',roofDelta);
  // Select a refused voxel through the floorplan hit-test; the projection is deterministic so scan the canvas.
  const canvas = h.$('build-floor');
  let found = false;
  for (let x = 0; x < 640 && !found; x += 8) for (let y = 0; y < 300 && !found; y += 8) {
    await canvas.fire('click',{clientX:x,clientY:y});
    if (!h.$('part-actions').hidden && /refused/.test(h.$('part-target').textContent)) found = true;
  }
  assert.equal(found,true);
  assert.equal(h.$('retry-stance').hidden,false);
  await h.$('retry-stance').fire('click');
  const sent = h.calls.at(-1);
  assert.equal(sent.path,'/api/chat');
  assert.equal(sent.body.steer.mode,'retry');
  assert.equal(sent.body.steer.cells.length,1);
  assert.deepEqual(sent.body.steer.cells,[sent.body.steer.seed]);
  await h.$('steer-part').fire('click');
  h.event('state.update',{status:{body:'h_b',steering_scope:'selection-2'}});
  h.$('chat-input').value = 'revise this';
  const before = h.calls.filter(call=>call.path==='/api/chat').length;
  await h.$('chat-form').fire('submit');
  assert.equal(h.calls.filter(call=>call.path==='/api/chat').length,before);
  assert.match(h.$('chat-notice').textContent,/target changed/);
});

test('floorplan draws every roster helper reach circle plus claim and floor_y, and flags out-of-claim gaze',async () => {
  const feed = {total:{estimate:{count:1}},layers:[{id:'L3',title:'Gaze',command_id:'c',owner_snapshot:{looking_at:{x:40,y:64,z:1,block:'minecraft:stone'}}}]};
  const h = harness({boot:spatialFixture(),fetcher:request => request.path.includes('slow-loop') ? response(feed) : undefined});
  await wait();
  h.event('voxel.delta',roofDelta);
  const labels = () => h.$('build-floor').canvasCalls.filter(call => call[0] === 'fillText').map(call => call[1]);
  const circles = () => h.$('build-floor').canvasCalls.filter(call => call[0] === 'arc' && call[3] > 4);
  assert.deepEqual(labels().filter(text => /4\.0 m/.test(text)).sort(),['Dot · 4.0 m','Oak · 4.0 m','Pip · 4.0 m']);
  assert.equal(circles().length >= 3,true);
  assert.equal(labels().some(text => /^claim/.test(text)),false);
  assert.equal(labels().some(text => /^floor_y/.test(text)),false);
  h.event('spatial.update',{body:'h_a',preview:null,claim:{min:{x:-8,y:60,z:-8},max:{x:12,y:90,z:12}},floor_y:64,floor_bounds:{min:{x:0,y:64,z:0},max:{x:2,y:65,z:1}}});
  assert.equal(labels().some(text => /^claim -8,-8\.\.12,12/.test(text)),true);
  assert.equal(labels().some(text => /^floor_y 64 · datum layer/.test(text)),true);
  assert.equal(h.$('build-floor').canvasCalls.some(call => call[0] === 'strokeRect'),true);
  // looking_at x=40 is outside the claim: amber badge on the Gaze Anchor chip and rack summary.
  assert.match(h.$('slow-toggle').textContent,/outside claim/);
  await h.$('slow-toggle').fire('click');
  assert.equal(walk(h.$('grounding')).some(node => node.dataset.badge === 'gaze-claim'),true);
  h.event('spatial.update',{body:'h_a',preview:null,claim:{min:{x:30,y:60,z:-8},max:{x:50,y:90,z:12}},floor_y:null});
  assert.doesNotMatch(h.$('slow-toggle').textContent,/outside claim/);
  assert.equal(walk(h.$('grounding')).some(node => node.dataset.badge === 'gaze-claim'),false);
});

test('a snapshot from a new server session clears stale unread errors; the same session keeps them',() => {
  const h = harness({});
  h.event('snapshot',{server_session:'s1',chat:[],errors:[]});
  h.event('error',{message:'old failure'});
  assert.match(h.$('unread-errors').getAttribute('aria-label'),/1 unread/);
  h.event('snapshot',{server_session:'s1',chat:[],errors:[]});
  assert.match(h.$('unread-errors').getAttribute('aria-label'),/1 unread/,'reconnect to the same server keeps errors');
  h.event('snapshot',{server_session:'s2',chat:[],errors:[]});
  assert.match(h.$('unread-errors').getAttribute('aria-label'),/0 unread/,'restarted server drops stale errors');
});
