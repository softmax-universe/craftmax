import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';
import { sidecarHTML as html, nativeSidecarHTML } from '../ui.mjs';
import { Sidecar, observeController } from '../sidecar.mjs';
import { observeTraceConnector } from '../trace.mjs';

const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
let now = 1797000000000;
const iso = ms => new Date(now + ms).toISOString();
const fixture = () => ({
  status:{body:'h_a',connected:true,mode:'aide2',adapter:'Fabric',speaker_model:'model/speaker'},
  bodies:[{body:'h_a',name:'Oak',verb:'Building'},{body:'h_b',name:'Pip'}],
  state:{bodies:[{body:'h_a',data:{hp:18,pos:{x:0,y:64,z:0},owner:{player:'David',online:true,pos:{x:3,y:64,z:4}}}}]},
  chat:[], recent_events:[], goals:[], tasks:[]
});
const packet = (type,data,id,ms=Number(id) || 0) => ({type,id,time:iso(ms),data});
const response = (value,ok=true) => ({ok,text:async () => JSON.stringify(value)});
const wait = () => new Promise(resolve => setImmediate(resolve));
const walk = node => [node,...node.children.flatMap(walk)];

function harness({page=html,boot=fixture(),fetcher,clipboard,holdFrames=false,storage=new Map()}={}) {
  const nodes = new Map(), calls = [], streams = new Map(), documentEvents = new Map(), timers = [], frames = [];
  let document, serial = 1000;
  class Node {
    constructor(tag='div') {
      this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.attrs = {};
      this.events = new Map(); this.style = {setProperty:(key,value) => { this.style[key] = value; }};
      this.value = ''; this.disabled = false; this.hidden = false; this.checked = false; this.open = false;
      this._text = ''; this.className = ''; this.scrollTop = 0; this.clientHeight = 100; this.scrollHeight = 400;
      this.width = 640; this.height = 300; this.canvasCalls = [];
    }
    set id(value) { this._id=value; nodes.set(value,this); }
    get id() { return this._id; }
    set selected(value) { this._selected=value; if(value && this.parent?.tagName==='SELECT') this.parent.value=this.value; }
    get selected() { return this._selected; }
    get firstChild() { return this.children[0] ?? null; }
    get nextSibling() {
      const siblings = this.parent?.children ?? [];
      return siblings[siblings.indexOf(this) + 1] ?? null;
    }
    set textContent(value) { this.replaceChildren(); this._text = String(value); }
    get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
    insertBefore(node,before) {
      if (node === before) return;
      node.remove();
      this.children.splice(before ? this.children.indexOf(before) : this.children.length,0,node);
      node.parent = this;
      if(this.tagName==='SELECT' && (node.selected || this.children.length===1))this.value=node.value;
    }
    append(...items) { for (const node of items) this.insertBefore(node,null); }
    remove() {
      if (!this.parent) return;
      const siblings = this.parent.children;
      siblings.splice(siblings.indexOf(this),1); this.parent = null;
    }
    replaceChildren(...items) {
      for (const child of [...this.children]) child.remove();
      this._text = ''; this.append(...items);
      this.replacements = (this.replacements ?? 0) + 1;
    }
    setAttribute(key,value) { this.attrs[key] = String(value); }
    getAttribute(key) { return this.attrs[key] ?? null; }
    addEventListener(name,fn) {
      if (!this.events.has(name)) this.events.set(name,[]);
      this.events.get(name).push(fn);
    }
    focus() { document.activeElement = this; }
    getBoundingClientRect() { return {left:0,top:0,width:this.width,height:this.height}; }
    setPointerCapture(id) { this.captured = id; }
    getContext() {
      return new Proxy({}, {get:(target,key) => target[key] ?? ((...args) => {
        this.canvasCalls.push([key,...args,...(key === 'fill' ? [target.fillStyle,target.globalAlpha] : [])]);
      })});
    }
    querySelectorAll(selector) {
      assert.equal(selector,'details[data-key]');
      return walk(this).slice(1).filter(node => node.tagName === 'DETAILS' && node.dataset.key !== undefined);
    }
    fire(type,extra={}) { return fire(this.events,type,extra); }
    requestSubmit() { return nodes.get('chat-form').fire('submit'); }
  }
  async function fire(events,type,extra) {
    let prevented = false;
    const event = {preventDefault(){ prevented = true; },...extra};
    await Promise.all((events.get(type) ?? []).map(fn => fn(event)));
    return prevented;
  }
  for (const match of page.matchAll(/<([a-z][a-z0-9]*)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) {
    const node = new Node(match[1]);
    for (const attr of match[2].matchAll(/([\w-]+)="([^"]*)"/g)) node.setAttribute(attr[1],attr[2]);
    node.hidden = /(?:^|\s)hidden(?:\s|$)/.test(match[2]);
    node.checked = /(?:^|\s)checked(?:\s|$)/.test(match[2]);
    nodes.set(match[3],node);
  }
  nodes.get('voice-mode').value = 'off';
  document = {
    activeElement:null, getElementById:id => nodes.get(id) ?? null,
    createElement:tag => new Node(tag), createElementNS:(_,tag) => new Node(tag),
    createTextNode:value => { const node = new Node('#text'); node.textContent = value; return node; },
    addEventListener(name,fn) {
      if (!documentEvents.has(name)) documentEvents.set(name,[]);
      documentEvents.get(name).push(fn);
    }
  };
  if (boot !== null) {
    const node = new Node('script'); node.type = 'application/json';
    node.textContent = typeof boot === 'string' ? boot : JSON.stringify(boot);
    nodes.set('cm-boot-snapshot',node);
  }
  class EventSource {
    static CLOSED = 2;
    constructor(path) { assert.equal(path,'/api/stream'); this.readyState = 0; }
    addEventListener(name,fn) { streams.set(name,fn); }
    close() { this.readyState = 2; }
  }
  const context = {
    document, EventSource, AbortSignal, navigator:{clipboard},
    window:{addEventListener(){},AbortController,RTCPeerConnection:class {},AudioContext:class {},
      navigator:{mediaDevices:{getUserMedia:() => new Promise(() => {})}},localStorage:{getItem:key => storage.get(key),setItem:(key,value) => storage.set(key,value)}},
    Date:class extends Date { static now() { return now; } },
    setTimeout:() => 1,clearTimeout(){},setInterval:fn => timers.push(fn),
    fetch:async (path,options={}) => {
      const request = {path,method:options.method ?? 'GET',body:options.body ? JSON.parse(options.body) : undefined};
      calls.push(request);
      if (path === '/api/build-plan' || path === '/api/introspect/slow-loop')
        return await fetcher?.(request) ?? response({},false);
      return await fetcher?.(request) ?? response({accepted:true});
    }
  };
  if (holdFrames) context.requestAnimationFrame = fn => frames.push(fn);
  vm.runInNewContext(page.match(/<script>([\s\S]*?)<\/script>/)[1],context,{timeout:1000});
  return {
    $:id => nodes.get(id), calls, document, storage, frames,
    tick(){ for (const fn of timers) fn(); },
    flush(){ for (const fn of frames.splice(0)) fn(); },
    key(event){ return fire(documentEvents,'keydown',event); },
    raw(type,data){ streams.get(type)({data:JSON.stringify(data)}); },
    event(type,data,id=++serial,ms=Number(id) || 0){ streams.get(type)({data:JSON.stringify(packet(type,data,id,ms))}); }
  };
}

test('keyboard and pointer splitter updates persist, and rack actions retain independent disclosures',async () => {
  const h = harness();
  assert.equal(h.$('build-body').hidden,true);
  assert.equal(h.$('work-body').hidden,false);
  await h.$('splitter').fire('keydown',{key:'ArrowLeft'});
  assert.equal(h.$('splitter').getAttribute('aria-valuenow'),'48');
  await h.$('splitter').fire('pointerdown',{button:0,pointerId:1});
  await h.$('splitter').fire('pointermove',{pointerId:1,clientX:384});
  await h.$('splitter').fire('pointerup');
  assert.equal(h.$('splitter').getAttribute('aria-valuenow'),'60');
  await h.$('rack-expand').fire('click');
  for (const id of ['build','work','slow','bus']) assert.equal(h.$(id+'-body').hidden,false);
  await h.$('slow-solo').fire('click');
  await h.$('vitals-toggle').fire('click');
  const reloaded = harness({storage:h.storage});
  assert.equal(reloaded.$('splitter').getAttribute('aria-valuenow'),'60');
  assert.equal(reloaded.$('slow-toggle').getAttribute('aria-expanded'),'true');
  assert.equal(reloaded.$('work-body').hidden,true);
  assert.equal(reloaded.$('vitals').hidden,false);
  await reloaded.$('rack-minimize').fire('click');
  for (const id of ['build','work','slow','bus']) assert.equal(reloaded.$(id+'-body').hidden,true);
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
  assert.match(chat.textContent,/Minecraft shown receipt/);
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
  assert.equal(walk(h.$('chat-list')).filter(node=>node.tagName==='SUMMARY' && node.textContent==='goal_create · succeeded').length,1);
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

test('vitals dispatch real reflexes and discard inventory when the target changes',async () => {
  const h = harness({fetcher:request => request.body?.op === 'mc.query'
    ? response({source:'adapter',result:{status:'done',inventory:[{item:'stone',count:12}]}}) : undefined});
  await h.$('vitals-toggle').fire('click');
  assert.match(h.$('vitals-toggle').textContent,/18 HP · 5.0m/);
  await h.$('action-follow').fire('click');
  assert.deepEqual(h.calls.at(-1).body,{op:'mc.follow',args:{player:'David',dist:3,seconds:60}});
  await h.$('action-goto').fire('click');
  assert.deepEqual(h.calls.at(-1).body,{op:'mc.goto',args:{x:3,y:64,z:4}});
  await h.$('action-inventory').fire('click');
  assert.match(h.$('inventory').textContent,/stone/);
  h.event('state.update',{status:{body:'h_b'}});
  assert.doesNotMatch(h.$('inventory').textContent,/stone/);
  assert.equal(h.$('action-follow').disabled,true);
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
  assert.match(chat.textContent,/HUD · Working/);
  assert.ok(chat.textContent.includes(milestone.data.milestoneText));
  sidecar.emit('state.update',{status:{body:'h_b'}});
  assert.doesNotMatch(chat.textContent,/HUD · Working/);
  assert.ok(!chat.textContent.includes(milestone.data.milestoneText));
  sidecar.emit('hud.update',{text:'Working',source:'task'});
  assert.equal(chat.textContent.match(/HUD · Working/g)?.length,1);
  await h.$('filter-scope').fire('click');
  assert.equal(chat.textContent.match(/HUD · Working/g)?.length,2);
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
  assert.match(chips()[0].textContent,/"publisher": "adapter"/);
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
  assert.match(chips().find(chip => chip.textContent.startsWith('mc.goto')).textContent,/"publisher": "speaker"/);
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
  await h.$('bus-intent').fire('click');
  assert.equal(waterfall.children.length,1);
  assert.equal(waterfall.firstChild.firstChild.getAttribute('data-correlated'),'true');
  await h.$('bus-errors').fire('click');
  assert.match(waterfall.textContent,/answered/);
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

test('settings preserve pending edits and reject a stale response after a newer SSE update',async () => {
  const boot = fixture();
  boot.status = {...boot.status,factory_model:'model/factory',speaker_thinking:'off'};
  let finishLoad, finishApply;
  const h = harness({boot,holdFrames:true,fetcher:request => {
    if (request.path !== '/api/settings') return;
    if (request.method === 'POST') return new Promise(resolve => { finishApply = () => resolve(response(request.body)); });
    return new Promise(resolve => { finishLoad = () => resolve(response({speaker_model:'stale/model'})); });
  }});
  await h.$('settings').fire('click');
  assert.equal(h.$('settings-popover').hidden,false);
  assert.equal(h.$('panel-settings').hidden,false);
  h.event('state.update',{status:{speaker_model:'new/model'}});
  finishLoad(); await wait(); h.flush();
  assert.equal(h.$('speaker-model-custom').value,'new/model');
  h.$('speaker-model-custom').value = 'first/model';
  await h.$('speaker-model-custom').fire('input');
  const pending = h.$('model-settings').fire('submit');
  assert.equal(h.$('settings-apply').disabled,true);
  h.$('speaker-model-custom').value = 'second/model';
  await h.$('speaker-model-custom').fire('input');
  finishApply(); await pending;
  assert.equal(h.calls.at(-1).body.speaker_model,'first/model');
  assert.equal(h.$('speaker-model-custom').value,'second/model');
  assert.match(h.$('settings-status').textContent,/Models applied/);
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

test('launcher-shaped adapter URL never invents Paper or Fabric identity', () => {
  const boot = fixture(); boot.status.adapter = 'ws://127.0.0.1:25680';
  const h = harness({boot});
  assert.match(h.$('connection').textContent,/Adapter/);
  assert.doesNotMatch(h.$('connection').textContent,/Paper|Fabric/);
  h.event('state.update',{status:{adapter_kind:'Fabric'}});
  assert.match(h.$('connection').textContent,/Fabric/);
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
  const savedNow = now; now += 10_000;h.tick();now = savedNow;assert.equal(h.$('voice-mirror').hidden,true);
  send({state:'partial',turn:'t4',text:'x'});h.event('snapshot',{chat:[]});assert.equal(h.$('voice-mirror').hidden,true);
});

const spatialFixture = () => {
  const boot = fixture();
  boot.bodies = [{body:'h_a',name:'Oak',verb:'Building'},{body:'h_b',name:'Pip'},{body:'h_c',name:'Dot'}];
  boot.state = {bodies:[
    {body:'h_a',data:{pos:{x:0,y:64,z:0},owner:{player:'David',online:true,stop_epoch:'e1',pos:{x:3,y:64,z:4},snapshot:{looking_at:{x:40,y:64,z:0,block:'minecraft:stone'}}}}},
    {body:'h_b',data:{pos:{x:6,y:64,z:2}}},{body:'h_c',data:{pos:{x:-5,y:64,z:3}}}]};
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

test('ghost approval bar binds the exact tuple and fails closed on stale or rotated epochs',async () => {
  const h = harness({boot:spatialFixture()});
  h.event('voxel.delta',roofDelta);
  assert.equal(h.$('preview-bar').hidden,true);
  h.event('spatial.update',{body:'h_a',preview:ghost,claim:null,floor_y:null});
  assert.equal(h.$('preview-bar').hidden,false);
  assert.match(h.$('preview-text').textContent,/pv1.*abababababab.*3 cells/);
  assert.equal(h.$('preview-approve').disabled,false);
  await h.$('preview-approve').fire('click');
  assert.deepEqual(h.calls.at(-1),{path:'/api/preview',method:'POST',
    body:{decision:'approve',body:'h_a',preview_id:'pv1',digest:ghost.digest,owner_stop_epoch:'e1'}});
  await h.$('preview-clear').fire('click');
  assert.equal(h.calls.at(-1).body.decision,'clear');
  // A rotated owner stop_epoch disables both buttons without a server round trip.
  const before = h.calls.length;
  h.event('state.update',{state:{bodies:[{body:'h_a',data:{owner:{player:'David',online:true,stop_epoch:'e2'}}}]}});
  assert.equal(h.$('preview-approve').disabled,true);
  assert.equal(h.$('preview-clear').disabled,true);
  assert.match(h.$('preview-text').textContent,/stale/);
  await h.$('preview-approve').fire('click');
  assert.equal(h.calls.filter(call => call.path === '/api/preview').length,2);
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
  assert.match(h.$('steer-pill').textContent,/Spruce Roof \(roof\) · 0,64,0\.\.2,64,1/);
  h.$('chat-input').value = 'make it spruce';
  await h.$('chat-form').fire('submit');
  assert.equal(h.calls.at(-1).path,'/api/chat');
  assert.equal(h.calls.at(-1).body.text,'[steer part_id=roof part="Spruce Roof" bbox=0,64,0..2,64,1] make it spruce');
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
  assert.match(sent.body.text,/^\[retry part_id=roof part="Spruce Roof" bbox=0,64,0\.\.2,64,0\] .*2 out_of_reach.*4\.0 m/);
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
  h.event('spatial.update',{body:'h_a',preview:null,claim:{min:{x:-8,y:60,z:-8},max:{x:12,y:90,z:12}},floor_y:64});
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
