import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync,readdirSync} from 'node:fs';
import {sidecarHTML as html,nativeSidecarHTML} from '../ui.mjs';

const fixture = () => ({status:{body:'helper-a',busy:true}, bodies:[{body:'helper-a',name:'Oak'}], state:{body:'helper-a',data:{hp:18,pos:{x:0,y:64,z:0},owner:{player:'David',online:true,pos:{x:3,y:64,z:4}}}},tasks:[{id:'t',title:'Build shelter',status:'running'}],goals:[{title:'Stay safe',status:'active'}]});
function harness({page=html,boot=fixture(),mobile=false,fetcher,clipboard,requestAnimationFrame,now=Date.now(),AbortSignal=globalThis.AbortSignal}={}) {
  const nodes = new Map(), calls = [], streamEvents = new Map(), docEvents = new Map(), timers = [];
  let document;
  class Node {
    constructor(tag='div') { this.tagName=tag.toUpperCase(); this.children=[]; this.dataset={}; this.attrs={}; this.events=new Map(); this.value=''; this.disabled=false; this.hidden=false; this._text=''; this.className=''; this.inert=false; this.style={}; }
    set textContent(v) { this._text=String(v); this.children=[]; }
    get textContent() { return this._text + this.children.map(n=>n.textContent).join(''); }
    append(...children) { this.children.push(...children);
      if (this.tagName==='SELECT') for (const child of children) { if (child.selected || !this.value) this.value=child.value; }
    }
    replaceChildren(...children) { this.children=children; this._text=''; }
    setAttribute(k,v) { this.attrs[k]=String(v); }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(k,fn) { this.events.set(k,fn); }
    focus() { document.activeElement=this; }
    querySelectorAll(selector) {
      const all=this.children.flatMap(n=>[n,...n.querySelectorAll('*')]);
      if (selector==='*') return all;
      if (selector==='details[data-key]') return all.filter(n=>n.tagName==='DETAILS' && n.dataset.key!==undefined);
      if (selector.includes('button:not')) return all.filter(n=>!n.disabled && ['BUTTON','SELECT','SUMMARY','INPUT','TEXTAREA'].includes(n.tagName));
      return [];
    }
    async fire(type,extra={}) { let prevented=false; await this.events.get(type)?.({preventDefault(){prevented=true;},...extra}); return prevented; }
    requestSubmit() { return this.fire('submit'); }
  }
  for (const match of page.matchAll(/<([a-z]+)\b([^>]*\bid="([^"]+)"[^>]*)>/g)) {
    const node = new Node(match[1]);
    for (const attr of match[2].matchAll(/([\w-]+)="([^"]*)"/g)) {
      node.attrs[attr[1]]=attr[2];
      if (attr[1].startsWith('data-')) node.dataset[attr[1].slice(5)]=attr[2];
    }
    node.hidden=/\bhidden\b/.test(match[2]); nodes.set(match[3],node);
  }
  const filters=['all','actions','bus','state','errors'].map(filter=>{ const n=new Node('button');n.dataset.filter=filter;return n; });
  const telemetry=new Node('header'), body=new Node('body'), classes=new Set();
  body.classList={toggle(name,on){if(on)classes.add(name);else classes.delete(name);},contains:name=>classes.has(name)};
  const drawer=nodes.get('helper-drawer');
  drawer.append(...['drawer-close','helper','action-follow','action-goto','action-stop','action-inventory'].map(id=>nodes.get(id)));
  document={body,activeElement:null,getElementById:id=>nodes.get(id)??[...nodes.values()].flatMap(walk).find(node=>node.id===id)??null,createElement:tag=>new Node(tag),createTextNode:text=>{const n=new Node('#text');n.textContent=text;return n;},querySelector:()=>telemetry,querySelectorAll:selector=>selector==='[data-tab]'?[...nodes.values()].filter(n=>n.dataset.tab):selector==='[data-filter]'?filters:[],addEventListener:(name,fn)=>docEvents.set(name,fn)};
  if (boot!==null) { const n=new Node('script');n.type='application/json';n.textContent=typeof boot==='string'?boot:JSON.stringify(boot);nodes.set('cm-boot-snapshot',n); }
  let constructedWithTask;
  class EventSource {
    static CLOSED=2;
    constructor(path) { assert.equal(path,'/api/stream');this.readyState=0;constructedWithTask=nodes.get('current-task').textContent; }
    addEventListener(name,fn){streamEvents.set(name,fn);}
    close(){this.readyState=2;}
  }
  const media={matches:mobile,addEventListener(name,fn){this.change=fn;}};
  const context={document,EventSource,AbortSignal,navigator:{clipboard},window:{matchMedia:()=>media,addEventListener(){}},setInterval(fn){timers.push(fn);},fetch:async(path,options={})=>{calls.push({path,...options,body:options.body?JSON.parse(options.body):undefined});return fetcher?fetcher(path,options):{ok:true,text:async()=>JSON.stringify(path==='/api/action'?{status:'done',result:{inventory:[{item:'stone',count:12}]}}:{accepted:true})};}};
  context.Date=class extends Date { static now() { return now; } };
  if(requestAnimationFrame)context.requestAnimationFrame=requestAnimationFrame;
  const script = page.match(/<script>([\s\S]*?)<\/script>/)[1];
  vm.runInNewContext(script,context,{timeout:1000});
  return {nodes,calls,document,media,constructedWithTask,streamEvents,docEvents,$:id=>document.getElementById(id),tick(ms){now+=ms;for(const fn of timers)fn();},event(type,data,id){streamEvents.get(type)({data:JSON.stringify({type,data,id,time:new Date(now).toISOString()})});},key(event){let prevented=false;docEvents.get('keydown')({preventDefault(){prevented=true;},...event});return prevented;}};
}
const walk = node => [node,...node.children.flatMap(walk)];
test('shown receipt renders a distinct label with actual moderated wording, not ordinary conversation',()=>{
  const h=harness();
  h.event('chat.message',{id:'normal',role:'Minecraft shown receipt',text:'Proposed target.',source:'adapter'},'n');
  h.event('chat.message',{id:'shown:r',role:'cogent',text:'Moderator-rewritten target.',receipt:true},'r');
  const rows=h.$('chat-list').children;
  assert.equal(rows[0].children[0].children[0].textContent,'cogent');
  assert.equal(rows[1].children[0].children[0].textContent,'Minecraft shown receipt');
  assert.match(rows[1].textContent,/Moderator-rewritten target\./);
});

test('watchdog stall hydrates and streams visibly without optional RCON',()=>{
 const boot=fixture();boot.status.watchdog={paused:true,task_id:'t',body:'helper-a'};
 const h=harness({boot});assert.equal(h.$('watchdog-status').hidden,false);
 assert.match(h.$('watchdog-status').textContent,/watchdog.stall.*Paused/);
 h.event('watchdog.stall',{paused:false,task_id:'t',body:'helper-a'},'stall');
 assert.match(h.$('watchdog-status').textContent,/pause unconfirmed/);
 h.event('watchdog.stall',{paused:true,task_id:'t',body:'helper-a'},'ack');
 assert.match(h.$('watchdog-status').textContent,/Paused: no net progress/);
 h.event('action.start',{id:'resumed',task_id:'t',body:'helper-a'},'resume');assert.equal(h.$('watchdog-status').hidden,true);
 h.event('watchdog.stall',{paused:false,task_id:'t',body:'helper-a'},'again');
 h.event('watchdog.clear',{task_id:'t',body:'helper-a'},'recover');assert.equal(h.$('watchdog-status').hidden,true);
});
test('profile is visible in status/settings and changes with the selected body, never editable', () => {
  const boot = fixture();
  boot.bodies = [{body:'helper-a',name:'Oak',play_profile:'creative-sandbox'}, {body:'helper-b',play_profile:'public-minor'}];
  boot.status.reply_mode = 'blocklist-moderation';
  const h = harness({boot});
  assert.match(h.$('owner-status').textContent,/creative-sandbox/);
  assert.match(h.$('owner-fields').textContent,/Play profile \(host-derived\)creative-sandboxReply policyblocklist-moderation/);
  assert.equal(walk(h.$('owner-fields')).some(n=>['SELECT','INPUT','BUTTON'].includes(n.tagName)),false);
  h.event('state.update',{status:{body:'helper-b',reply_mode:'strict-allowlist'},state:{body:'helper-b',data:{}}},'switch');
  assert.match(h.$('owner-status').textContent,/public-minor/);
  assert.doesNotMatch(h.$('owner-status').textContent,/creative-sandbox/);
  assert.match(h.$('owner-fields').textContent,/public-minorReply policystrict-allowlist/);
  h.event('state.update',{status:{connected:false,play_profile:null,reply_mode:null},bodies:[],state:null},'disconnect');
  assert.doesNotMatch(h.$('owner-fields').textContent,/public-minor|creative-sandbox|blocklist-moderation|strict-allowlist/);
});

test('Speaker and controller mission updates render immediately and hydrate on reconnect',()=>{
  const now=Date.now(), boot=fixture();boot.tasks=[];boot.goals=[];boot.status.activity='Using aide_act';
  boot.chat=[{role:'user',text:'Clear <the plot>'}];
  const data={id:'job',op:'mc.clear',body:'helper-a',receipt:{result:{result:{source:'controller',job_id:'j',status:'running',done:false,total:9,removed:2,pending:7}}}};
  const event={type:'action.result',time:new Date(now).toISOString(),data};
  for(const replay of [false,true]) {
    if(replay)boot.recent_events=[event];
    const h=harness({boot,now});
    if(!replay) {
      assert.equal(h.$('current-task').textContent,'Speaker · Using aide_act');
      h.event('action.result',data,'running');
    }
    assert.match(h.$('current-task').textContent,/Controller · mc.clear · running/);
    assert.match(h.$('loop-fast-val').textContent,/removed 2 · pending 7/);
    assert.match(h.$('loop-slow-val').textContent,/Using aide_act/);
    assert.equal(h.$('active-goal').textContent,'User intent · Clear <the plot>');
    const done={...data,id:'poll',op:'mc.clear_status',receipt:{result:{value:{source:'controller',job_id:'j',status:'done',done:true,total:9,removed:9,pending:0}}}};
    h.event('action.result',done,'done');assert.equal(h.$('current-task').textContent,'Speaker · Using aide_act');
    h.event('state.update',{status:{busy:false}},'idle');assert.equal(h.$('current-task').textContent,'No current task reported');
    assert.equal(h.$('loop-slow-val').textContent,'idle');
  }
});

test('late terminal polls for an older job preserve newer live work in live and replay views',()=>{
  for(const replay of [false,true]) {
    const now=Date.now(), boot=fixture();boot.tasks=[];boot.goals=[];boot.status={body:'helper-a',busy:false,connected:true};
    const report=(id,job_id,status,started)=>({type:'action.result',time:new Date(now).toISOString(),data:{id,op:'mc.clear',body:'helper-a',started:new Date(started).toISOString(),receipt:{source:'controller',job_id,status,done:status==='done'}}});
    const events=[report('new','new','running',now-1000),report('old','old','done',now-2000)];
    if(replay)boot.recent_events=events;
    const h=harness({boot,now});
    if(!replay)for(const event of events)h.event(event.type,event.data,event.data.id);
    assert.match(h.$('current-task').textContent,/Controller · mc.clear · running · new/);
    assert.match(h.$('chat-list').textContent,/Working: mc.clear/);
  }
});

test('old-job polls issued after newer work preserve mission and Working in live and replay',()=>{
  for(const replay of [false,true]) for(const status of ['running','done','deadline','failed','cancelled']) {
    const now=Date.now(), boot=fixture();boot.tasks=[];boot.goals=[];boot.status={body:'helper-a',busy:false,connected:true};
    const report=(id,job_id,status,op,at)=>({type:'action.result',time:new Date(at).toISOString(),data:{id,op,body:'helper-a',started:new Date(at).toISOString(),receipt:{source:'controller',job_id,status,done:status==='done'}}});
    const events=[report('old','old','running','mc.clear',now-3000),report('new','new','running','mc.build',now-2000),report('poll','old',status,'mc.clear_status',now-1000)];
    if(replay)boot.recent_events=events;
    const h=harness({boot,now});
    if(!replay)for(const event of events)h.event(event.type,event.data,event.data.id);
    assert.match(h.$('current-task').textContent,/mc.build · running · new/);
    assert.match(h.$('loop-fast-val').textContent,/mc.build · running · new/);
    assert.match(h.$('chat-list').textContent,/Working: mc.build/);
    assert.doesNotMatch(h.$('chat-list').textContent,/Working: mc.clear/);
  }
});

test('delayed running reports for a settled job do not hide a newer live job',()=>{
  const boot=fixture();boot.tasks=[];boot.goals=[];boot.status={body:'helper-a',busy:false,connected:true};
  const h=harness({boot});
  const report=(id,job_id,status)=>h.event('action.result',{id,op:'mc.clear',body:'helper-a',receipt:{source:'controller',job_id,status,done:status==='done'}},id);
  report('terminal-old','old','done');
  h.tick(1);report('running-new','new','running');
  assert.match(h.$('chat-list').textContent,/Working: mc.clear/);
  h.tick(1);report('delayed-old','old','running');
  assert.match(h.$('current-task').textContent,/Controller · mc.clear · running · new/);
  assert.match(h.$('chat-list').textContent,/Working: mc.clear/);
});

test('live disconnect and clock expiry retire controller Working summaries but preserve receipt history',()=>{
  for(const transition of ['disconnect','expiry']) {
    const boot=fixture();boot.tasks=[];boot.goals=[];boot.status={body:'helper-a',busy:false,connected:true};
    const h=harness({boot});
    h.event('action.result',{id:'clear',op:'mc.clear',body:'helper-a',receipt:{source:'controller',job_id:'j',status:'running',removed:2}},'clear');
    assert.match(h.$('chat-list').textContent,/Working: mc.clear/);
    if(transition==='disconnect')h.event('state.update',{status:{connected:false}},'offline');
    else h.tick(31000);
    assert.doesNotMatch(h.$('chat-list').textContent,/Working: mc.clear/);
    assert.match(h.$('chat-list').textContent,/mc.clear · running.*removed 2/);
    assert.equal(h.$('current-task').textContent,'No current task reported');
  }
});

test('foreign controller receipts and offline or expired pending RPCs stay historical',()=>{
  for(const kind of ['foreign','disconnect','expiry']) {
    const boot=fixture();boot.tasks=[];boot.goals=[];boot.status={body:'helper-a',busy:false,connected:true};
    const h=harness({boot});
    if(kind==='foreign') h.event('action.result',{id:'foreign',op:'mc.clear',body:'helper-b',receipt:{source:'controller',job_id:'j',status:'running'}},'foreign');
    else {
      h.event('action.start',{id:'pending',op:'mc.clear',body:'helper-a',status:'running'},'pending');
      assert.match(h.$('chat-list').textContent,/Working: mc.clear/);
      if(kind==='disconnect')h.event('state.update',{status:{connected:false}},'offline');
      else h.tick(30000);
    }
    assert.doesNotMatch(h.$('chat-list').textContent,/Working: mc.clear/);
    assert.match(h.$('chat-list').textContent,/mc.clear · running/);
    assert.equal(h.$('current-task').textContent,'No current task reported');
  }
});

test('terminal controller polls retire older pending polls while retaining history',()=>{
  for(const status of ['done','deadline','failed','cancelled']) {
    const boot=fixture();boot.tasks=[];boot.goals=[];boot.status={body:'helper-a',busy:false,connected:true};
    const h=harness({boot});
    h.event('action.start',{id:'older-poll',op:'mc.clear_status',body:'helper-a',args:{job_id:'j'},status:'running'},'start');
    h.tick(1);
    h.event('action.result',{id:'newer-poll',op:'mc.clear_status',body:'helper-a',receipt:{source:'controller',job_id:'j',status,done:status==='done'}},'result');
    assert.equal(h.$('current-task').textContent,'No current task reported');
    assert.doesNotMatch(h.$('loop-fast-val').textContent,/^running /);
    assert.doesNotMatch(h.$('chat-list').textContent,/Working:/);
    assert.match(h.$('chat-list').textContent,/older-poll/);
    h.tick(1);h.event('action.start',{id:'new-work',op:'mc.build',body:'helper-a',status:'running'},'new');
    assert.match(h.$('current-task').textContent,/running mc.build/);
    assert.match(h.$('chat-list').textContent,/Working: mc.build/);
  }
});

test('late controller result started before Stop stays historical in mission and chat',()=>{
  const boot=fixture();boot.tasks=[];boot.goals=[];boot.status={body:'helper-a',busy:false,connected:true};
  const h=harness({boot});
  h.event('action.start',{id:'delayed',op:'mc.clear',body:'helper-a',status:'running'},'start');
  h.tick(1);
  h.event('action.result',{id:'stop',op:'mc.stop',body:'helper-a',receipt:{source:'adapter',result:{status:'done',code:'stopped'}}},'stop');
  h.tick(1);
  h.event('action.result',{id:'delayed',op:'mc.clear',body:'helper-a',receipt:{source:'controller',job_id:'old',status:'running'}},'late');
  assert.equal(h.$('current-task').textContent,'No current task reported');
  assert.doesNotMatch(h.$('chat-list').textContent,/Working:/);
  assert.match(h.$('chat-list').textContent,/mc.clear · running/);
  h.tick(1);
  h.event('action.start',{id:'fresh',op:'mc.build',body:'helper-a',status:'running'},'fresh');
  assert.match(h.$('current-task').textContent,/running mc.build/);
  assert.match(h.$('chat-list').textContent,/Working: mc.build/);
});

test('delayed running polls stay historical after terminal authority, including snapshot replay',()=>{
  for (const status of ['done','deadline','failed','cancelled']) for(const replay of [false,true]) {
    const boot=fixture();boot.tasks=[];boot.goals=[];boot.status={body:'helper-a',busy:false,connected:true};
    const now=Date.now();
    const settled={id:'terminal-poll',op:'mc.clear_status',body:'helper-a',started:now-1000,receipt:{source:'controller',job_id:'j',status,done:status==='done'}};
    const delayed={id:'older-poll',op:'mc.clear_status',body:'helper-a',started:now-2000,receipt:{source:'controller',job_id:'j',status:'running'}};
    if(replay)boot.recent_events=[{type:'action.result',time:new Date(now-500).toISOString(),data:settled},{type:'action.result',time:new Date(now).toISOString(),data:delayed}];
    const h=harness({boot,now});
    if(!replay){h.event('action.result',settled,'terminal');h.tick(1);h.event('action.result',delayed,'delayed');}
    assert.equal(h.$('current-task').textContent,'No current task reported');
    assert.doesNotMatch(h.$('chat-list').textContent,/Working:/);
    assert.match(h.$('chat-list').textContent,/mc.clear_status · running/);
    h.tick(1);h.event('action.result',{...delayed,id:'new-job',started:now,receipt:{source:'controller',job_id:'new',status:'running'}},'new');
    assert.match(h.$('current-task').textContent,/Controller/);
    assert.match(h.$('chat-list').textContent,/Working:/);
  }
});

test('stream failure retires current work until a fresh snapshot, without rewriting Paper connection',()=>{
  const boot=fixture();boot.tasks=[];boot.goals=[];boot.status={body:'helper-a',busy:false,connected:true};
  const h=harness({boot});
  h.event('action.result',{id:'clear',op:'mc.clear',body:'helper-a',receipt:{source:'controller',job_id:'j',status:'running'}},'clear');
  assert.match(h.$('current-task').textContent,/Controller/);
  h.streamEvents.get('error')({});
  assert.match(h.$('current-task').textContent,/unavailable.*stale/);
  assert.doesNotMatch(h.$('chat-list').textContent,/Working:/);
  assert.match(h.$('paper-status').textContent,/connected/);
  h.streamEvents.get('open')({});h.tick(1);
  assert.match(h.$('current-task').textContent,/unavailable.*stale/);
  h.event('snapshot',{...boot,recent_events:[]},'snapshot');
  assert.equal(h.$('current-task').textContent,'No current task reported');
  h.event('action.result',{id:'fresh',op:'mc.build',body:'helper-a',receipt:{source:'controller',job_id:'new',status:'running'}},'fresh');
  assert.match(h.$('current-task').textContent,/Controller/);
});

test('HUD telemetry and subtle feed chips hydrate, stream, dedupe, clear and render hostile text literally',()=>{
  const boot=fixture();boot.status.hud='Build tower';
  boot.chat=[chatMessage('u','user','Build',1),chatMessage('r','assistant','Working',3)];
  const update=(text,at)=>({text,source:text?'task':'clear',at});
  boot.recent_events=[{id:'h0',type:'hud.update',time:2000,data:update('Build tower',2000)}];
  const h=harness({boot}), chips=()=>walk(h.$('chat-list')).filter(n=>n.className==='hud-chip');
  assert.equal(h.$('hud-status').textContent,'HUD · Build tower');assert.equal(chips().length,1);
  assert.equal(h.$('chat-list').children[1],chips()[0]); // Between the two chat messages.
  h.event('hud.update',update('Build tower',4000),'h1');assert.equal(chips().length,1);
  h.event('hud.update',update('Listening…',5000),'h2');assert.equal(chips().length,2);
  assert.equal(h.$('hud-status').textContent,'HUD · Listening…');
  h.event('hud.update',update('',6000),'h3');assert.equal(chips().at(-1).textContent,'HUD · clear');
  h.event('hud.update',update('',6000),'h3');assert.equal(chips().length,3);
  const hostile='<img src=x onerror=alert(1)>';
  h.event('hud.update',update(hostile,7000),'h4');
  assert.equal(h.$('hud-status').textContent,'HUD · '+hostile);assert.equal(chips().at(-1).textContent,'HUD · '+hostile);
  assert.equal(walk(h.$('chat-list')).filter(n=>n.tagName==='IMG').length,0);
  h.event('state.update',{status:{busy:false}},'s');assert.equal(h.$('hud-status').textContent,'HUD · '+hostile);
  const replay={...boot,status:{...boot.status,hud:''},recent_events:[...boot.recent_events,
    {id:'h2',type:'hud.update',data:update('Listening…',5000)}, {id:'h3',type:'hud.update',data:update('',6000)}]};
  h.event('snapshot',replay,'reconnect');h.event('snapshot',replay,'reconnect-again');
  assert.equal(chips().length,3);assert.equal(h.$('hud-status').textContent,'HUD · clear');
  assert.match(html,/\.hud-chip \{[^}]*font-size:11px/);
});

test('Face presence hydrates and streams moods, voice overlays and milestone-only chat',()=>{
  const boot=fixture();boot.presence={mood:'thinking',label:'Planning layout…',detail:'',milestoneText:null};
  const h=harness({boot}), chips=()=>walk(h.$('chat-list')).filter(n=>n.className==='hud-chip');
  assert.equal(h.$('hud-status').textContent,'HUD · Planning layout…');
  assert.equal(h.$('hud-status').dataset.mood,'thinking');
  const update=(mood,label,milestoneText=null)=>({mood,label,detail:'',milestoneText});
  h.event('presence.update',update('working','Clearing site · 20 blocks','Clearing site · 20 blocks'),'p1');
  h.event('presence.update',update('working','Clearing site · 21 blocks'),'p2');
  h.event('hud.update',{text:'Clearing site · 21 blocks',source:'task',mood:'working'},'h1');
  assert.equal(chips().length,1);
  h.event('hud.update',{text:'Listening…',source:'voice',mood:'listening'},'v1');
  assert.equal(h.$('hud-status').textContent,'HUD · Listening…');assert.equal(h.$('hud-status').dataset.mood,'listening');
  h.event('hud.update',{text:'Clearing site · 21 blocks',source:'task',mood:'working'},'v2');
  h.event('presence.update',update('snag','Hit a snag — adapting…','Hit a snag — adapting…'),'p3');
  h.event('presence.update',update('snag','Hit a snag — adapting…','Hit a snag — adapting…'),'p3');
  assert.equal(chips().length,2);
  h.event('presence.update',update('idle',''),'p4');
  assert.equal(h.$('hud-status').textContent,'HUD · clear');
  assert.equal(chips().length,2);
});

test('Copy trace fetches Markdown once and writes clipboard; denied clipboard safely displays text',async()=>{
  const trace='# Trace\n<img src=x onerror=bad()>', copied=[];
  const h=harness({clipboard:{writeText:async value=>copied.push(value)},fetcher:async()=>({ok:true,text:async()=>trace})});
  await h.$('copy-trace').fire('click');
  assert.deepEqual(copied,[trace]);assert.equal(h.calls[0].path,'/api/trace?format=md');assert.equal(h.calls[0].method,'GET');
  assert.equal(h.$('trace-status').textContent,'Trace copied');assert.equal(h.$('copy-trace').disabled,false);
  for(const clipboard of [undefined,{writeText:async()=>{throw Error('denied');}}]) {
    const fallback=harness({clipboard,fetcher:async()=>({ok:true,text:async()=>trace})});
    await fallback.$('copy-trace').fire('click');
    assert.equal(fallback.$('trace-fallback').hidden,false);assert.equal(fallback.$('trace-text').textContent,trace);
    assert.equal(walk(fallback.$('trace-text')).some(n=>n.tagName==='IMG'),false);
  }
  const failed=harness({fetcher:async()=>({ok:false,status:400})});await failed.$('copy-trace').fire('click');
  assert.match(failed.$('trace-status').textContent,/failed \(400\)/);assert.equal(failed.$('copy-trace').disabled,false);
});

test('boot snapshot hydrates mission and vitals before SSE construction, even while Speaker busy',()=>{
  const h=harness();
  assert.equal(h.constructedWithTask,'Build shelter');
  assert.equal(h.$('active-goal').textContent,'Stay safe');
  assert.match(h.$('vital-fields').textContent,/HP18Helper XYZ0.0 \/ 64.0 \/ 0.0Owner XYZ3.0 \/ 64.0 \/ 4.0Distance5.0 blocks/);
  assert.equal(h.$('send').disabled,false);
  assert.equal(h.$('action-follow').disabled,false);
});
test('receipt progress hydrates and streams in both strips while inspector leaves Chat live',async()=>{
  const boot=fixture();boot.progress={active:true,label:'mc.fill_area',done:2,total:8,unit:'blocks changed',pct:25};
  const h=harness({boot});
  for(const prefix of ['loop','mission']) {
    assert.equal(h.$(prefix+'-progress').hidden,false);
    assert.equal(h.$(prefix+'-progress-bar').value,25);
    assert.match(h.$(prefix+'-progress-text').textContent,/25% · 2\/8/);
  }
  await h.$('tab-vitals').fire('click');
  assert.equal(h.$('panel-vitals').hidden,false);assert.equal(h.$('panel-chat').hidden,false);
  h.event('action.result',{id:'fill',op:'mc.fill_area',progress:{...boot.progress,active:false,done:3,pct:37.5}},'fill-result');
  for(const prefix of ['loop','mission'])assert.match(h.$(prefix+'-progress-text').textContent,/37.5% · 3\/8.*last receipt/);
  await h.$('dock-toggle').fire('click');
  assert.equal(h.$('inspector-dock').hidden,true);assert.equal(h.$('panel-chat').hidden,false);
  h.event('chat.message',{id:'live',role:'assistant',text:'Still live'},'chat-live');
  assert.match(h.$('chat-list').textContent,/Still live/);
  h.event('action.start',{id:'unknown',op:'mc.dig',progress:{active:true,label:'mc.dig',done:0,total:null,pct:null,unit:'blocks changed'}},'unknown-start');
  assert.equal(h.$('loop-progress-bar').hidden,true);assert.match(h.$('mission-progress-text').textContent,/progress unknown/);
});
test('collapsed Errors inspector preserves unread stream and reconnect errors until expanded',async()=>{
  const h=harness();await h.$('tab-errors').fire('click');await h.$('dock-toggle').fire('click');
  h.event('error',{message:'Hidden stream error'},'hidden-error');
  assert.equal(h.$('unread-errors').textContent,'Errors · 1 unread');
  const boot=fixture();boot.errors=[{id:'hidden-error',data:{message:'Hidden stream error'}},{id:'reconnect-error',data:{message:'Reconnect error'}}];
  h.streamEvents.get('snapshot')({data:JSON.stringify(boot)});
  assert.equal(h.$('unread-errors').textContent,'Errors · 2 unread');
  assert.equal(h.$('inspector-dock').hidden,true);
  await h.$('dock-toggle').fire('click');
  assert.equal(h.$('unread-errors').textContent,'Errors · 0 unread');
  h.event('error',{message:'Visible error'},'visible-error');assert.equal(h.$('unread-errors').textContent,'Errors · 0 unread');
});
test('switching away from collapsed Errors does not read unseen errors',async()=>{
  for(const target of ['running','messages','vitals']) {
    const h=harness();await h.$('tab-errors').fire('click');await h.$('dock-toggle').fire('click');
    h.event('error',{message:'Not yet viewed'},'unseen');
    await h.$('tab-'+target).fire('click');
    assert.equal(h.$('inspector-dock').hidden,false);
    assert.equal(h.$('panel-errors').hidden,true);
    assert.equal(h.$('unread-errors').textContent,'Errors · 1 unread');
    await h.$('tab-errors').fire('click');
    assert.equal(h.$('unread-errors').textContent,'Errors · 0 unread');
  }
});
test('safe Markdown renders bold, lists, fences, inline code and literal hostile HTML',()=>{
  const boot=fixture();boot.chat=[{role:'assistant',text:'**Ready** mc.follow and `literal`\n- one\n- <img src=x onerror=alert(1)>\n```html\n<script>evil()</script>\n```\n[click](javascript:alert(1))'}];
  const h=harness({boot}), nodes=walk(h.$('chat-list'));
  assert.ok(nodes.some(n=>n.tagName==='STRONG' && n.textContent==='Ready'));
  assert.ok(nodes.some(n=>n.className==='mc-chip' && n.textContent==='mc.follow'));
  assert.equal(nodes.filter(n=>n.tagName==='LI').length,2);
  assert.ok(nodes.some(n=>n.tagName==='PRE' && n.textContent==='<script>evil()</script>'));
  assert.equal(nodes.filter(n=>['IMG','SCRIPT','A'].includes(n.tagName)).length,0);
  assert.match(h.$('chat-list').textContent,/<img src=x onerror=alert\(1\)>/);
});
test('direct actions POST exact operation and live owner arguments; inventory receipt is visible',async()=>{
  const h=harness();
  for (const name of ['follow','goto','stop','inventory']) await h.$('action-'+name).fire('click');
  assert.deepEqual(h.calls.map(c=>({path:c.path,method:c.method,body:c.body})),[
    {path:'/api/action',method:'POST',body:{op:'mc.follow',args:{player:'David',dist:3,seconds:60}}},
    {path:'/api/action',method:'POST',body:{op:'mc.goto',args:{x:3,y:64,z:4}}},
    {path:'/api/action',method:'POST',body:{op:'mc.stop',args:{}}},
    {path:'/api/action',method:'POST',body:{op:'mc.query',args:{what:'inventory'}}}
  ]);
  assert.match(h.$('inventory').textContent,/stone/);assert.match(h.$('inventory-status').textContent,/synced/);
  const state=fixture().state;state.data.owner.player='NewOwner';state.data.owner.pos.x=9;
  h.event('state.update',{state},'s');await h.$('action-follow').fire('click');await h.$('action-goto').fire('click');
  assert.equal(h.calls[4].body.args.player,'NewOwner');assert.equal(h.calls[5].body.args.x,9);
});
test('unknown or offline owner and invalid coordinates cannot dispatch movement',()=>{
  const boot=fixture();boot.state.data.owner={online:false,player:'David',pos:{x:null,y:64,z:0}};
  const h=harness({boot});assert.equal(h.$('action-follow').disabled,true);assert.equal(h.$('action-goto').disabled,true);
  assert.match(h.$('vital-fields').textContent,/Distanceunknown/);assert.equal(h.$('action-stop').disabled,false);
});
test('inventory reading never leaks to another selected helper',async()=>{
  const h=harness();await h.$('action-inventory').fire('click');
  h.event('state.update',{status:{body:'helper-b'},state:{body:'helper-b',data:{}}},'switch');
  assert.doesNotMatch(h.$('inventory').textContent,/stone/);
});
test('inventory state supersedes an older query and query survives position-only updates',async()=>{
  const h=harness();await h.$('action-inventory').fire('click');
  h.event('state.update',{state:fixture().state},'move');assert.match(h.$('inventory').textContent,/stone/);
  const state=fixture().state;state.data.inventory=[{item:'oak_log'}];h.event('state.update',{state},'inventory');
  assert.match(h.$('inventory').textContent,/oak_log/);assert.doesNotMatch(h.$('inventory').textContent,/stone/);
});
test('late inventory queries cannot overwrite live inventory, snapshots or helper ABA',async()=>{
  for (const update of ['inventory','snapshot','helper-ABA','position']) {
    let release;
    const h=harness({fetcher:()=>new Promise(resolve=>{release=()=>resolve({ok:true,text:async()=>JSON.stringify({status:'done',result:{inventory:[{item:'stone',count:1}]}})});})});
    const pending=h.$('action-inventory').fire('click');
    const state=fixture().state;state.data.inventory=[{item:'oak_log',count:9}];
    if(update==='inventory') h.event('state.update',{state},'inventory');
    if(update==='snapshot') h.event('snapshot',{...fixture(),state},'snapshot');
    if(update==='helper-ABA') {
      h.event('state.update',{status:{body:'helper-b'}},'away');
      h.event('state.update',{status:{body:'helper-a'}},'back');
    }
    if(update==='position') h.event('state.update',{state:fixture().state},'move');
    release();await pending;
    assert.equal(h.$('action-inventory').disabled,false);
    if(update==='position') assert.match(h.$('inventory').textContent,/stone/);
    else {
      assert.doesNotMatch(h.$('inventory').textContent,/stone/);
      assert.doesNotMatch(h.$('inventory-status').textContent,/synced ·/);
      assert.equal(h.$('action-notice').textContent,'Inventory query superseded by newer state');
      if(update!=='helper-ABA') assert.match(h.$('inventory').textContent,/oak_log/);
    }
  }
});
test('new inventory observations preserve query admission and refusal reporting',async()=>{
  for (const result of [{accepted:true},{status:'rejected',code:'not_in_claim'}]) {
    let release;
    const h=harness({fetcher:()=>new Promise(resolve=>{release=()=>resolve({ok:true,text:async()=>JSON.stringify(result)});})});
    const pending=h.$('action-inventory').fire('click');
    const state=fixture().state;state.data.inventory=[{item:'oak_log',count:9}];
    h.event('state.update',{state},'inventory');release();await pending;
    assert.match(h.$('action-notice').textContent,result.accepted?/Action admitted/:/not_in_claim/);
    assert.match(h.$('inventory').textContent,/oak_log/);
    assert.equal(h.$('action-inventory').disabled,false);
  }
});
test('chat locks only its admission request; busy Speaker state cannot lock send',async()=>{
  let release;
  const h=harness({fetcher:()=>new Promise(resolve=>{release=()=>resolve({ok:true,text:async()=>'{"accepted":true}'});})});
  h.$('chat-input').value='First';const pending=h.$('chat-form').fire('submit');assert.equal(h.$('send').disabled,true);
  release();await pending;assert.equal(h.$('send').disabled,false);
  h.event('state.update',{status:{busy:true}},'busy');assert.equal(h.$('send').disabled,false);
  h.$('chat-input').value='Second';const next=h.$('chat-form').fire('submit');release();await next;
  assert.deepEqual(h.calls.map(c=>c.body.text),['First','Second']);
});
test('stalled POST fetch and response body unlock chat and actions without retry',async()=>{
  for (const phase of ['fetch','body']) for (const action of [false,true]) {
    const controller=new AbortController();
    let entered;
    const waiting=new Promise(resolve=>{entered=resolve;});
    const h=harness({AbortSignal:{timeout(ms){assert.equal(ms,65000);return controller.signal;}},fetcher:(_path,{signal})=>{
      const stalled=()=>new Promise((_resolve,reject)=>{signal.throwIfAborted();signal.addEventListener('abort',()=>reject(signal.reason),{once:true});entered();});
      return phase==='fetch'?stalled():{ok:true,text:stalled};
    }});
    h.$('chat-input').value='Hello';
    const button=h.$(action?'action-inventory':'send');
    const pending=action?button.fire('click'):h.$('chat-form').fire('submit');
    await waiting;assert.equal(button.disabled,true);
    controller.abort(new DOMException('The operation timed out.','TimeoutError'));
    await pending;
    assert.equal(button.disabled,false);assert.equal(h.calls.length,1);
    assert.match(h.$('errors').textContent,/Request timed out; outcome unknown/);
  }
});
test('task events update pinned mission and terminal work is excluded across tabs',async()=>{
  const h=harness();await h.$('tab-messages').fire('click');
  h.event('task.update',{tasks:[{title:'Old',status:'completed'},{title:'New',status:'working'}],goals:[{title:'Done',status:'done'}]},'task');
  assert.equal(h.$('current-task').textContent,'New');assert.equal(h.$('active-goal').textContent,'No active goal reported');
  assert.equal(h.$('panel-chat').hidden,false);assert.equal(h.$('inspector-dock').hidden,false);assert.equal(h.$('panel-messages').hidden,false);assert.equal(h.$('mission-strip').hidden,false);
  await h.$('tab-messages').fire('keydown',{key:'ArrowRight'});assert.equal(h.$('tab-errors').attrs['aria-selected'],'true');
});
test('drawer is modal only below 860, closes with scrim/Escape, traps focus, resets on desktop',async()=>{
  const h=harness({mobile:true});assert.equal(h.$('helper-drawer').inert,true);
  await h.$('drawer-open').fire('click');assert.equal(h.document.body.classList.contains('drawer-open'),true);
  assert.equal(h.$('workspace').inert,true);assert.equal(h.$('helper-drawer').attrs['aria-modal'],'true');
  assert.equal(h.document.activeElement,h.$('drawer-close'));
  assert.equal(h.key({key:'Tab',shiftKey:true}),true);assert.equal(h.document.activeElement,h.$('action-inventory'));
  assert.equal(h.key({key:'Escape'}),true);assert.equal(h.$('workspace').inert,false);assert.equal(h.document.activeElement,h.$('drawer-open'));
  await h.$('drawer-open').fire('click');await h.$('drawer-scrim').fire('click');assert.equal(h.$('helper-drawer').inert,true);
  await h.$('drawer-open').fire('click');h.media.matches=false;h.media.change();assert.equal(h.$('helper-drawer').inert,false);assert.equal(h.$('workspace').inert,false);
});
test('malformed boot and failed action preserve local diagnostics',async()=>{
  const bad=harness({boot:'not json'});assert.match(bad.$('errors').textContent,/Could not read stream snapshot/);
  const h=harness({fetcher:async()=>({ok:false,status:503,text:async()=>'{"error":"Unavailable"}'})});
  await h.$('action-stop').fire('click');assert.match(h.$('errors').textContent,/Direct action failed/);assert.match(h.$('action-notice').textContent,/Unavailable/);
  assert.equal(h.$('action-stop').disabled,false);
});
const groups = h => walk(h.$('chat-list')).filter(n=>n.className==='action-group');
const chips = node => walk(node).filter(n=>/^action(?: bad)?$/.test(n.className));
const chatMessage = (id,role,text,seq) => ({id,role,text,seq,time:seq*1000});
const actionEvent = (id,message_id,status='done',op='mc.follow') => ({type:'action.result',id:'event-'+id,data:{id,message_id,op,receipt:{source:'adapter',result:{status,code:'receipt_code',note:'receipt note'}}}});

test('turn actions form one closed group below the cogent response, never inside user bubbles',()=>{
  const boot=fixture();boot.chat=[chatMessage('u','user','Follow me',1),chatMessage('r','cogent','Following.',2)];
  boot.recent_events=[actionEvent('a','u'),actionEvent('b','u','rejected','mc.goto'),actionEvent('c','r')];
  const h=harness({boot}), rows=h.$('chat-list').children, [group]=groups(h);
  assert.equal(groups(h).length,1);assert.equal(group.tagName,'DETAILS');assert.equal(group.open,false);
  assert.equal(chips(rows[0]).length,0);assert.equal(rows[1].children.at(-1),group);
  assert.equal(rows[1].children[1].textContent,'Following.');assert.equal(chips(group).length,3);
  assert.equal(group.children[0].textContent,'3 ops · 2 done · 1 failed');
  assert.equal(chips(group)[1].className,'action bad');assert.match(chips(group)[1].textContent,/receipt_code/);
  assert.equal(chips(group)[1].title,'receipt note');assert.match(chips(group)[1].children[1].textContent,/"receipt"/);
});
test('stale and disconnected controller reports are historical chips, not Working summaries',()=>{
  const now=Date.now();
  for(const disconnected of [false,true]) {
    const boot=fixture();boot.status.connected=!disconnected;
    boot.recent_events=[{type:'action.result',time:new Date(disconnected?now:now-31000).toISOString(),data:{id:'old',body:'pip',op:'mc.clear',receipt:{source:'controller',job_id:'j',status:'running'}}}];
    const h=harness({boot,now});
    assert.doesNotMatch(groups(h)[0].children[0].textContent,/^Working:/);
    assert.match(chips(groups(h)[0])[0].textContent,/running/);
  }
});
test('controller terminal polls and confirmed Stop clear working summaries across turns without erasing history',()=>{
  for (const status of ['done','deadline','failed','cancelled','stop']) {
    const boot=fixture();boot.status.body='pip';boot.chat=[chatMessage('u','user','Clear',1),chatMessage('next','user','Status?',2)];
    const h=harness({boot});
    const controller=(id,message_id,state,body='pip')=>({id,message_id,body,op:id==='start'?'mc.clear':'mc.clear_status',receipt:{source:'controller',job_id:'job-1',status:state,done:state!=='running',progress:{broken:2,total:4}}});
    h.event('action.result',controller('start','u','running'),'start');
    assert.match(groups(h)[0].children[0].textContent,/^Working:/);
    h.event('action.result',controller('foreign','next','done','other'),'foreign');
    assert.match(groups(h)[0].children[0].textContent,/^Working:/,'foreign helper cannot settle Pip');
    if(status==='stop') h.event('action.result',{id:'stop',message_id:'next',body:'pip',op:'mc.stop',receipt:{source:'adapter',result:{status:'done'}}},'stop');
    else h.event('action.result',controller('poll','next',status),'poll');
    assert.doesNotMatch(groups(h)[0].children[0].textContent,/^Working:/,status);
    assert.match(chips(groups(h)[0])[0].textContent,/running/,'historical chip retained');
  }
});

test('pending actions have a standalone cogent working block that moves under the streamed reply',()=>{
  const boot=fixture();boot.chat=[chatMessage('u','user','Come here',1)];
  const h=harness({boot});h.event('action.start',{id:'a',message_id:'u',op:'mc.goto',status:'running'},'start');
  let [group]=groups(h);assert.equal(group.open,false);
  assert.equal(group.children[0].textContent,'Working: mc.goto · 1 ops (0 ok, 0 failed)');
  assert.match(h.$('chat-list').children[1].className,/cogent/);assert.equal(chips(h.$('chat-list').children[0]).length,0);
  group.open=true;chips(group)[0].open=true;
  h.event('chat.message',chatMessage('r','assistant','On my way.',2),'reply');
  [group]=groups(h);assert.equal(groups(h).length,1);assert.equal(group.open,true);assert.equal(chips(group)[0].open,true);
  assert.equal(h.$('chat-list').children[1].children.at(-1),group);
  h.event('action.result',actionEvent('a','u').data,'result');
  assert.equal(groups(h)[0].children[0].textContent,'1 ops · 1 done · 0 failed');
});
test('multiple turns retain their own action group including delayed results and multiple replies',()=>{
  const boot=fixture();boot.chat=[chatMessage('u1','user','First',1),chatMessage('r1','cogent','First reply',2),chatMessage('r2','cogent','First finished',3),chatMessage('u2','user','Second',4)];
  boot.recent_events=[actionEvent('a','u1'),actionEvent('b','u2','failed')];
  const h=harness({boot});assert.equal(groups(h).length,2);
  assert.equal(h.$('chat-list').children[2].children.at(-1),groups(h)[0]);
  assert.equal(chips(h.$('chat-list').children[0]).length,0);assert.equal(chips(h.$('chat-list').children[3]).length,0);
  h.event('action.result',actionEvent('a','u1','stuck').data,'late');
  h.event('chat.message',chatMessage('r3','cogent','Second reply',5),'reply');
  assert.equal(groups(h).length,2);assert.equal(h.$('chat-list').children[4].children.at(-1),groups(h)[1]);
  assert.equal(groups(h)[0].children[0].textContent,'1 ops · 0 done · 1 failed');
});
test('orphaned and unlinked actions stay visible in collapsed cogent blocks without entering a user bubble',()=>{
  const boot=fixture();boot.chat=[chatMessage('u','user','New turn',1)];
  boot.recent_events=[actionEvent('a','evicted'),actionEvent('b','evicted'),actionEvent('c',undefined)];
  const h=harness({boot});assert.equal(groups(h).length,2);assert.equal(chips(h.$('chat-list')).length,3);
  assert.equal(chips(h.$('chat-list').children[0]).length,0);
  for(const row of h.$('chat-list').children.slice(1)) {assert.match(row.className,/cogent/);assert.equal(row.children.at(-1).open,false);}
});
test('group counts only authoritative done receipts and all inner failure statuses',()=>{
  const boot=fixture();boot.recent_events=['done','rejected','failed','stuck','cancelled'].map((status,i)=>actionEvent(String(i),'missing',status));
  boot.recent_events.push({type:'action.result',id:'unknown',data:{id:'unknown',message_id:'missing',receipt:{accepted:true}}});
  const h=harness({boot});assert.equal(groups(h)[0].children[0].textContent,'6 ops · 1 done · 4 failed');
});

test('action chips use inner receipt status, code and note on stream and boot replay',()=>{
  for(const status of ['done','rejected','failed','stuck','cancelled']) {
    const data={id:'act1',op:'mc.follow',status:'done',latency_ms:48,receipt:{result:{result:{source:'adapter',result:{status,code:'not_in_claim',note:'only the owner may be followed',evidence:{}}}}}};
    for(const replay of [false,true]) {
      const boot=fixture();if(replay)boot.recent_events=[{type:'action.result',id:1,data}];
      const h=harness({boot});if(!replay){h.event('action.start',{id:'act1',op:'mc.follow',status:'running'},'start');h.event('action.result',data,'end');}
      const chip=chips(h.$('chat-list'))[0];
      assert.match(chip.children[0].textContent,new RegExp(status+' · not_in_claim · 48ms'));
      assert.equal(chip.className,status==='done'?'action':'action bad');assert.equal(chip.title,'only the owner may be followed');
      assert.match(chip.textContent,/only the owner may be followed/);
    }
  }
});
test('admission, observation and bare transport success never render done',()=>{
  const h=harness();
  for(const [index,receipt] of [{accepted:true},{status:'done'},{result:{status:'done'}},{source:'local',result:{status:'done'}},{source:'observation',status:'started'}].entries()) {
    h.event('action.result',{id:'a'+index,op:'mc.follow',status:'done',receipt},'e'+index);
  }
  assert.doesNotMatch(h.$('chat-list').textContent,/ · done/);
  assert.match(h.$('chat-list').textContent,/ · started/);
});
test('direct HTTP inner refusal shows code and note instead of accepted or done',async()=>{
  const h=harness({fetcher:async()=>({ok:true,text:async()=>JSON.stringify({result:{result:{source:'adapter',result:{status:'rejected',code:'not_in_claim',note:'only the owner may be followed'}}}})})});
  await h.$('action-follow').fire('click');
  assert.equal(h.$('action-notice').textContent,'rejected · not_in_claim · only the owner may be followed');
});
test('telemetry counts calls and active factory tasks, not completed Minecraft actions',()=>{
  const h=harness(), before=h.$('factory-status').textContent;
  h.event('action.result',{id:'r',op:'mc.follow',receipt:{source:'adapter',result:{status:'rejected',code:'not_in_claim'}}},'r');
  assert.equal(h.$('factory-status').textContent,before);
  assert.match(before,/1 active/);
});
const activityNow = Date.parse('2026-12-10T12:00:00Z');
const activity = (overrides={}) => ({phase:'work',started_at:activityNow-65000,last_event_at:activityNow-3000,
  last_tool:'mc.query',last_thought:'Public progress summary',activity_tail:[{kind:'tool_result',at:activityNow-3000,tool:'mc.query',status:'succeeded',summary:'Inventory recorded'}],
  counts:{succeeded:2,failed:1,pending:3,scope:'recorded tool calls'},...overrides});

test('live activity renders builder and busy slow loop public summaries, counts and elapsed time',()=>{
  const boot=fixture();boot.tasks[0].live_activity=activity();boot.status.live_activity=activity({phase:'verify'});
  const h=harness({boot,now:activityNow}), button=h.$('live-activity'), feed=h.$('introspection-feed');
  assert.equal(button.hidden,false);assert.equal(button.attrs['aria-expanded'],'false');assert.equal(h.$('introspection').hidden,true);
  assert.equal(button.textContent,'WORK · 1m05s · Inventory recorded · +1 active · Introspection');
  assert.equal(feed.children.length,2);
  assert.match(feed.children[0].textContent,/Builder · Build shelterWORK · 1m05s · Inventory recorded/);
  assert.match(feed.children[1].textContent,/Slow loopVERIFY · 1m05s/);
  assert.match(feed.textContent,/3s ago/);
  assert.match(feed.textContent,/2 succeeded · 1 failed · 3 awaiting recorded result · recorded tool calls/);
  assert.match(feed.textContent,/Inventory recorded · succeeded/);
  assert.doesNotMatch(feed.textContent,/Public progress summary/); // Latest public event wins over stale summary.
});

test('introspection expansion and collapse survive task, state and snapshot stream updates',async()=>{
  const boot=fixture();boot.tasks[0].live_activity=activity();
  const h=harness({boot,now:activityNow});
  await h.$('tab-running').fire('click');await h.$('live-activity').fire('click');
  assert.equal(h.$('panel-chat').hidden,false);assert.equal(h.$('inspector-dock').hidden,true);
  assert.equal(h.$('introspection').hidden,false);assert.equal(h.$('live-activity').attrs['aria-expanded'],'true');
  const tasks=[{...boot.tasks[0],live_activity:activity({phase:'verify',activity_tail:[{kind:'notice',at:activityNow,summary:'Checking build'}]})}];
  h.event('task.update',{tasks},'task-progress');
  assert.match(h.$('live-activity').textContent,/VERIFY · 1m05s · Checking build/);
  h.event('state.update',{status:{busy:true,live_activity:activity()}},'slow-progress');
  h.event('snapshot',{...boot,tasks},'fresh-snapshot');
  assert.equal(h.$('introspection').hidden,false);assert.equal(h.$('live-activity').attrs['aria-expanded'],'true');
  await h.$('live-activity').fire('click');
  h.event('task.update',{tasks},'collapsed-progress');
  h.event('state.update',{status:{busy:true,live_activity:activity()}},'collapsed-slow');
  h.event('snapshot',boot,'collapsed-snapshot');
  assert.equal(h.$('introspection').hidden,true);assert.equal(h.$('live-activity').attrs['aria-expanded'],'false');
  assert.equal(h.$('errors').children.some(n=>n.textContent.includes('Could not read')),false);
});

test('activity null is unavailable, never zero success, and disappearing activity clears and closes the feed',async()=>{
  const boot=fixture();boot.status.live_activity=null;boot.tasks[0].live_activity=null;
  const h=harness({boot,now:activityNow});
  assert.equal(h.$('live-activity').hidden,true);assert.equal(h.$('introspection-feed').children.length,0);
  h.event('state.update',{status:{live_activity:activity({counts:null,started_at:null,last_event_at:null,activity_tail:[],last_tool:null,last_thought:null})}},'available');
  assert.match(h.$('live-activity').textContent,/elapsed unknown · Waiting for recorded activity/);
  assert.match(h.$('introspection-feed').textContent,/Last recorded event · time unknown/);
  assert.match(h.$('introspection-feed').textContent,/Success \/ failure counts unavailable \(tool-start notices only\)/);
  assert.doesNotMatch(h.$('introspection-feed').textContent,/0 succeeded|0 failed|ago/);
  await h.$('live-activity').fire('click');
  h.event('state.update',{status:{live_activity:null}},'unavailable');
  assert.equal(h.$('live-activity').hidden,true);assert.equal(h.$('introspection').hidden,true);
  assert.equal(h.$('live-activity').attrs['aria-expanded'],'false');assert.equal(h.$('introspection-feed').children.length,0);
  h.event('state.update',{status:{live_activity:activity()}},'returned');
  assert.equal(h.$('live-activity').hidden,false);assert.equal(h.$('introspection').hidden,true);
});

test('activity text is literal, tail is bounded, and private extra fields are not displayed',()=>{
  const hostile='<img src=x onerror=alert(1)>', boot=fixture();
  boot.tasks[0].title=hostile;
  boot.tasks[0].live_activity=activity({phase:hostile,counts:{succeeded:0,failed:0,pending:0,scope:hostile},
    thinking:'PRIVATE THINKING',reasoning:'PRIVATE REASONING',activity_tail:Array.from({length:10},(_,i)=>({kind:'notice',at:activityNow,summary:i===9?hostile:'event-'+i,status:hostile,thinking:'PRIVATE EVENT'}))});
  const h=harness({boot,now:activityNow}), feed=h.$('introspection-feed');
  assert.equal(walk(feed).filter(n=>n.tagName==='LI').length,8);
  assert.doesNotMatch(feed.textContent,/event-0|event-1|PRIVATE/);assert.match(feed.textContent,/event-2/);
  assert.ok(feed.textContent.includes(hostile));assert.match(feed.textContent,/0 succeeded · 0 failed · 0 awaiting recorded result/);
  assert.equal(walk(feed).filter(n=>['IMG','SCRIPT','A'].includes(n.tagName)).length,0);
});

test('elapsed is clamped and unknown timestamps and public summary/tool fallbacks remain honest',()=>{
  for (const [patch,expected] of [
    [{started_at:activityNow+1000,last_thought:'Public summary'},'WORK · 0s · Public summary'],
    [{started_at:'not-a-date',last_thought:null,last_tool:'mc.goto'},'WORK · elapsed unknown · mc.goto'],
    [{started_at:activityNow-59000,last_thought:null,last_tool:null},'WORK · 59s · Waiting for recorded activity']
  ]) {
    const boot=fixture();boot.status.live_activity=activity({...patch,activity_tail:[]});
    const h=harness({boot,now:activityNow});assert.equal(h.$('live-activity').textContent,expected+' · Introspection');
  }
});

test('terminal builder work and idle slow loop cannot advertise live activity',()=>{
  const boot=fixture();boot.status.busy=false;boot.status.live_activity=activity();
  boot.tasks=['done','completed','failed','cancelled','canceled','rejected','blocked','ended'].flatMap(status=>[
    {id:status,status,live_activity:activity()}, {id:status+'-state',state:status,live_activity:activity()}
  ]);
  boot.tasks.push({id:'ended-loop',status:'running',loop:{phase:'ended'},live_activity:activity()});
  const h=harness({boot,now:activityNow});
  assert.equal(h.$('live-activity').hidden,true);assert.equal(h.$('introspection-feed').children.length,0);
});

test('loop telemetry attributes aliases and publisher provenance on stream and boot replay',()=>{
  const cases=[
    ...['mc.fill_area','mc_fill_area','mc.build','mc_build','build','mc.clear_area','mc_clear_area','clear','clear_area','mc.blueprint'].map(op=>({op,loop:'slow'})),
    ...['mc.dig','mc.place','mc.goto','mc.query','mc_build'].map(op=>({op,publisher:'factory/builder/task-1',loop:'factory'})),
    ...['speaker','slow-loop','runtime/speaker','runtime/slow_loop'].map(publisher=>({op:'mc.follow',publisher,loop:'slow'})),
    ...['mc.follow','mc_follow','mc.goto','mc.stop','mc.query'].map(op=>({op,loop:'fast'})),
    {op:'mc.fill_area',publisher:'minecraft-fast-loop',loop:'slow'},
    {op:'mc.future_world_mutation',loop:'slow'},
    {op:'mc.place',publisher:'unrecognized',loop:'slow'}
  ];
  for(const {loop,...action} of cases) for(const replay of [false,true]) {
    const boot=fixture(),data={id:'action',...action,status:'running'};
    if(replay)boot.recent_events=[{type:'action.start',id:'start',data}];
    const h=harness({boot});if(!replay)h.event('action.start',data,'start');
    assert.match(h.$('loop-'+loop+'-val').textContent,new RegExp('running '+action.op.replaceAll('.','\\.')),JSON.stringify({action,replay}));
    for(const other of ['fast','slow','factory'].filter(name=>name!==loop)) assert.ok(!h.$('loop-'+other+'-val').textContent.includes(action.op),other+' must not show '+action.op);
    assert.match(h.$('loop-slow-val').textContent,/working/,'Speaker busy information is retained');
    assert.match(h.$('loop-factory-val').textContent,/1 active/,'Factory task count is retained');
  }
});
test('interleaved starts and correlated results retain publisher and latest activity per loop immediately',()=>{
  const h=harness(),receipt={source:'adapter',result:{status:'done'}};
  h.event('action.start',{id:'factory',op:'mc.place',publisher:'factory/builder/t'},'1');
  h.event('action.start',{id:'slow',op:'mc.build',publisher:'speaker'},'2');
  h.event('action.start',{id:'fast-old',op:'mc.follow'},'3');
  h.event('action.start',{id:'fast-new',op:'mc.goto'},'4');
  assert.match(h.$('loop-fast-val').textContent,/running mc.goto/);
  h.event('action.result',{id:'fast-old',receipt,latency_ms:7},'5');
  assert.equal(h.$('loop-fast-val').textContent,'mc.follow · done · 7ms');
  assert.match(h.$('loop-slow-val').textContent,/running mc.build/);
  assert.match(h.$('loop-factory-val').textContent,/running mc.place/);
  h.event('action.result',{id:'factory',receipt,latency_ms:20},'6');
  assert.match(h.$('loop-factory-val').textContent,/1 active · mc.place · done · 20ms/);
  assert.doesNotMatch(h.$('loop-fast-val').textContent,/mc.place/);
  h.event('action.result',{id:'slow',receipt,latency_ms:30},'7');
  assert.match(h.$('loop-slow-val').textContent,/working.*mc.build · done · 30ms/);
  assert.equal(h.$('loop-fast-val').textContent,'mc.follow · done · 7ms');
  // Snapshot replay must produce the same per-loop ordering, not Map insertion order.
  const boot=fixture();boot.recent_events=[
    {type:'action.start',data:{id:'a',op:'mc.follow'}},
    {type:'action.start',data:{id:'b',op:'mc.goto'}},
    {type:'action.result',data:{id:'a',receipt,latency_ms:7}}
  ];
  assert.equal(harness({boot}).$('loop-fast-val').textContent,'mc.follow · done · 7ms');
});
test('each production module is under 1000 physical lines; no HTML injection APIs or external page resources',()=>{
  const directory=new URL('../',import.meta.url);
  // Include extracted sources; opt-in voice transports are not page resources.
  const source=readdirSync(directory).filter(name=>/^ui(?:-.+)?\.mjs$/.test(name))
    .map(name=>readFileSync(new URL(name,directory),'utf8')).join('\n');
  assert.doesNotMatch(html,/<link\b|<script[^>]+src=|@import/i);
  for(const name of readdirSync(directory).filter(name=>name.endsWith('.mjs'))) {
    const physicalLines=readFileSync(new URL(name,directory),'utf8').trimEnd().split('\n').length;
    assert.ok(physicalLines<1000,name+' must remain under 1000 physical lines, got '+physicalLines);
  }
  assert.doesNotMatch(source,/innerHTML|outerHTML|insertAdjacentHTML|document\.write|https?:\/\/|@import|<link\b|<script[^>]+src=/i);
});
test('layout retains shrinkable grid, scrolling workspace and an opaque toggleable drawer',()=>{
  const css=html.match(/<style>([\s\S]*?)<\/style>/)[1];
  // Declaration structure only: palette, spacing and breakpoint tuning are not
  // behavior. This is a static guard, not a claim of browser layout execution.
  const assertLayout=css=>{
  const rules=[...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([,selector,body])=>({
    selectors:selector.trim().split(',').map(s=>s.trim()),
    declarations:Object.fromEntries(body.split(';').filter(s=>s.includes(':')).map(s=>{const at=s.indexOf(':');return [s.slice(0,at).trim(),s.slice(at+1).trim()];}))
  }));
  const has=(selector,predicate)=>rules.some(r=>r.selectors.includes(selector)&&predicate(r.declarations));
  assert.ok(has('.sidecar',d=>d.display==='grid' && /minmax\(\s*0\s*,\s*1fr\s*\)/.test(d['grid-template-columns']) && d['grid-template-columns'].trim().split(/\s+(?![^()]*\))/).length===2));
  assert.ok(has('.workspace',d=>d['min-height']==='0' && d.display==='flex' && d['flex-direction']==='column'));
  assert.ok(has('.panel',d=>d['min-height']==='0' && d.overflow==='auto' && d.flex==='1'));
  const opaque=value=>{
    const variable=value?.match(/^var\((--[\w-]+)\)$/)?.[1];
    if(variable)value=rules.find(r=>r.selectors.includes(':root'))?.declarations[variable];
    if(/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value))return true;
    if(/^#(?:[\da-f]{3}f|[\da-f]{6}ff)$/i.test(value))return true;
    const color=value?.match(/^(rgba?|hsla?)\(([^)]+)\)$/i);
    if(!color)return false;
    const parts=color[2].trim().split(/\s*[,/]\s*|\s+/);
    return parts.length===3 || (parts.length===4 && ['1','100%'].includes(parts[3]));
  };
  const translate=value=>value?.match(/^translateX\(\s*([-+]?[\d.]+)(%|px|rem|em)?\s*\)$/);
  assert.ok(has('.identity',d=>d.position==='fixed' && opaque(d.background) && Number(translate(d.transform)?.[1])<=-100 && translate(d.transform)?.[2]==='%' && d.visibility==='hidden'),'closed drawer is opaque and off screen');
  assert.ok(has('body.drawer-open .identity',d=>Number(translate(d.transform)?.[1])===0 && d.visibility==='visible'),'open drawer is on screen');
  assert.ok(has('body.drawer-open #drawer-scrim',d=>d.position==='fixed' && d.display==='block'));
  assert.ok(has('.action.bad summary',d=>d.color==='var(--danger)'));
  assert.match(css,/@media\s*\([^)]*max-width\s*:/);
  };
  assertLayout(css);
  const change=(selector,property,value)=>{
    let changed=false;
    const mutant=css.replace(/([^{}]+)\{([^{}]*)\}/g,(rule,selectors,body)=>{
      if(!selectors.trim().split(',').map(s=>s.trim()).includes(selector) || (selector==='.identity'&&!body.includes('position:fixed')))return rule;
      const declaration=new RegExp(`(^|;)\\s*${property}\\s*:[^;]+`);
      if(!declaration.test(body))return rule;
      changed=true;
      return selectors+'{'+body.replace(declaration,(_,prefix)=>prefix+property+':'+value)+'}';
    });
    assert.ok(changed,selector+' '+property+' mutation applied');
    return mutant;
  };
  assert.throws(()=>assertLayout(change('body.drawer-open .identity','transform','translateX(-100%)')),/open drawer is on screen/);
  for(const color of ['transparent','rgba(0,0,0,0)','rgb(20 30 40 / 50%)','#1234'])
    assert.throws(()=>assertLayout(change('.identity','background',color)),/closed drawer is opaque/);
  // Palette, units and dimensions can change without changing these invariants.
  assertLayout(change('.identity','background','rgb(30 40 50)'));
  assertLayout(change('.identity','width','min(25rem,85vw)'));
  assertLayout(change('body.drawer-open .identity','transform','translateX(0px)'));
  const mission=html.indexOf('id="mission-strip"'), chat=html.indexOf('id="panel-chat"');assert.ok(mission>=0 && mission<chat);
});

test('focused UI modules are dependency-free strings embedded exactly once',async()=>{
  const directory=new URL('../',import.meta.url);
  const modules=readdirSync(directory).filter(name=>/^ui-.+\.mjs$/.test(name)).sort();
  assert.deepEqual(modules,['ui-chat.mjs','ui-dom.mjs','ui-messages.mjs','ui-models.mjs','ui-running.mjs','ui-settings.mjs','ui-styles.mjs','ui-telemetry.mjs']);
  for(const name of modules) {
    const url=new URL(name,directory), source=readFileSync(url,'utf8');
    assert.doesNotMatch(source,/\bimport\b\s*(?:[({*'"\w]|\()/,name+' must have no runtime dependencies');
    for(const [key,exported] of Object.entries(await import(url.href))) {
      const fragment = key==='settingsHTML' ? exported(false) : exported;
      if (key==='settingsHTML') assert.equal(nativeSidecarHTML.split(exported(true)).length-1,1);
      assert.equal(typeof fragment,'string',name+':'+key);
      assert.ok(fragment.length>0,name+':'+key);
      assert.equal(html.split(fragment).length-1,1,name+':'+key+' must be composed exactly once');
    }
  }
});

test('Settings preserves edits made while Apply is pending and publishes only accepted models',async()=>{
  const initial={speaker_model:'initial/speaker',factory_model:'initial/factory',speaker_thinking:'off'};
  const boot=fixture();boot.status={...boot.status,...initial};
  let finish;
  const h=harness({boot,fetcher:async(path,options)=>{
    if(options.method==='POST')return new Promise(resolve=>{finish=()=>resolve({ok:true,text:async()=>JSON.stringify(JSON.parse(options.body))});});
    return {ok:true,text:async()=>JSON.stringify(initial)};
  }});
  h.$('speaker-model-custom').value='first/speaker';await h.$('speaker-model-custom').fire('input');
  const pending=h.$('model-settings').fire('submit');
  assert.equal(h.$('settings-apply').disabled,true);
  h.$('speaker-model-custom').value='second/speaker';await h.$('speaker-model-custom').fire('input');
  h.$('factory-model-custom').value='second/factory';await h.$('factory-model-custom').fire('input');
  h.$('speaker-thinking').value='medium';await h.$('speaker-thinking').fire('change');
  finish();await pending;
  assert.equal(h.calls.at(-1).body.speaker_model,'first/speaker');
  assert.match(h.$('speaker-status').textContent,/Speaker · first\/speaker/);
  assert.equal(h.$('speaker-model-custom').value,'second/speaker');
  assert.equal(h.$('factory-model-custom').value,'second/factory');
  assert.equal(h.$('speaker-thinking').value,'medium');
  h.event('state.update',{status:{...initial,speaker_model:'first/speaker'}},'applied');
  assert.equal(h.$('speaker-model-custom').value,'second/speaker');
  assert.equal(h.$('settings-apply').disabled,false);
});

for(const heldFrame of [false,true])test('Settings ignores a delayed Apply response after newer SSE: '+heldFrame,async()=>{
  const initial={speaker_model:'initial/speaker',factory_model:'initial/factory',speaker_thinking:'off'};
  const updated={speaker_model:'newer/speaker',factory_model:'newer/factory',speaker_thinking:'medium'};
  const boot=fixture();boot.status={...boot.status,...initial};let finish,frame;
  const h=harness({boot,...(heldFrame?{requestAnimationFrame:fn=>{frame=fn;return 1;}}:{}),fetcher:async(path,options)=>new Promise(resolve=>{finish=()=>resolve({ok:true,text:async()=>options.body});})});
  h.$('speaker-model-custom').value='submitted/speaker';await h.$('speaker-model-custom').fire('input');
  const pending=h.$('model-settings').fire('submit');
  h.event('state.update',{status:updated},'newer-accepted-selection');
  finish();await pending;if(heldFrame)frame();
  assert.match(h.$('speaker-status').textContent,/Speaker · newer\/speaker/);
  assert.match(h.$('factory-status').textContent,/Factory · newer\/factory/);
  assert.equal(h.$('speaker-model-custom').value,updated.speaker_model);
  assert.equal(h.$('factory-model-custom').value,updated.factory_model);
  assert.equal(h.$('speaker-thinking').value,'medium');
});
for(const lateFailure of [false,true])test('Settings ignores a stale load after Apply: '+(lateFailure?'error':'success'),async()=>{
  const initial={speaker_model:'initial/speaker',factory_model:'initial/factory',speaker_thinking:'off'};
  const boot=fixture();boot.status={...boot.status,...initial};
  let finish;
  const h=harness({boot,fetcher:async(path,options)=>{
    if(options.method==='POST')return {ok:true,text:async()=>options.body};
    return new Promise(resolve=>{finish=()=>resolve({ok:!lateFailure,text:async()=>JSON.stringify(lateFailure?{error:'old failure'}:initial)});});
  }});
  await h.$('tab-settings').fire('click');
  h.$('speaker-model-custom').value='selected/speaker';await h.$('speaker-model-custom').fire('input');
  await h.$('model-settings').fire('submit');
  const feedback=h.$('settings-status').textContent;
  assert.match(feedback,/Models applied/);
  finish();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.$('speaker-model-custom').value,'selected/speaker');
  assert.equal(h.$('settings-status').textContent,feedback);
  assert.match(h.$('speaker-status').textContent,/Speaker · selected\/speaker/);
  await h.$('model-settings').fire('submit');
  assert.equal(h.calls.at(-1).body.speaker_model,'selected/speaker');
});

for(const lateFailure of [false,true])test('Settings ignores a stale GET after newer SSE: '+lateFailure,async()=>{
  const initial={speaker_model:'initial/speaker',factory_model:'initial/factory',speaker_thinking:'off'};
  const updated={speaker_model:'updated/speaker',factory_model:'updated/factory',speaker_thinking:'medium'};
  const boot=fixture();boot.status={...boot.status,...initial};let finish;
  const h=harness({boot,fetcher:async(path,options)=>{
    if(options.method==='POST')return {ok:true,text:async()=>options.body};
    return new Promise(resolve=>{finish=()=>resolve({ok:!lateFailure,text:async()=>JSON.stringify(lateFailure?{error:'stale error'}:initial)});});
  }});
  await h.$('tab-settings').fire('click');
  h.event('state.update',{status:updated},'newer-models');
  finish();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.$('speaker-model-custom').value,updated.speaker_model);
  assert.equal(h.$('factory-model-custom').value,updated.factory_model);
  assert.equal(h.$('speaker-thinking').value,'medium');
  assert.doesNotMatch(h.$('settings-status').textContent,/stale error/);
  await h.$('model-settings').fire('submit');
  assert.deepEqual(h.calls.at(-1).body,updated);
});
for(const lateFailure of [false,true])test('Settings invalidates GET at SSE ingestion before held animation frame: '+lateFailure,async()=>{
  const initial={speaker_model:'initial/speaker',factory_model:'initial/factory',speaker_thinking:'off'};
  const updated={speaker_model:'updated/speaker',factory_model:'updated/factory',speaker_thinking:'medium'};
  const boot=fixture();boot.status={...boot.status,...initial};let finish,frame;
  const h=harness({boot,requestAnimationFrame:fn=>{frame=fn;return 1;},fetcher:async()=>new Promise(resolve=>{finish=()=>resolve({ok:!lateFailure,text:async()=>JSON.stringify(lateFailure?{error:'stale error'}:initial)});})});
  await h.$('tab-settings').fire('click');
  h.event('state.update',{status:updated},'held-frame');
  finish();await new Promise(resolve=>setImmediate(resolve));
  assert.doesNotMatch(h.$('settings-status').textContent,/stale error|Current workspace models loaded/);
  frame();
  assert.equal(h.$('speaker-model-custom').value,updated.speaker_model);
  assert.equal(h.$('factory-model-custom').value,updated.factory_model);
  assert.equal(h.$('speaker-thinking').value,'medium');
});
test('Settings loads, applies custom models and synchronizes telemetry without clobbering edits',async()=>{
  const initial={speaker_model:'openrouter/anthropic/claude-haiku-4.5',factory_model:'local/custom',speaker_thinking:'low'};
  const boot=fixture();boot.status={...boot.status,...initial};
  const h=harness({boot,fetcher:async(path,options)=>({ok:true,text:async()=>JSON.stringify(options.method==='POST'?JSON.parse(options.body):initial)})});
  assert.equal(h.$('speaker-model-preset').value,initial.speaker_model);
  assert.equal(h.$('factory-model-preset').value,'custom');assert.equal(h.$('factory-model-custom').hidden,false);
  await h.$('tab-settings').fire('click');await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.$('panel-settings').hidden,false);assert.equal(h.calls[0].path,'/api/settings');
  assert.equal(h.$('inspector-dock').hidden,false);assert.equal(h.$('panel-chat').hidden,false);
  assert.equal(h.$('tab-settings').attrs['aria-selected'],'true');
  // Inspector clips its bounds: every tab needs the shared flex/scroll panel contract.
  assert.equal(h.$('panel-settings').attrs.class,'panel');
  assert.match(html,/#inspector-dock:has\(#panel-settings:not\(\[hidden\]\)\) \{min-height:180px\}/);
  assert.match(html,/\.panel \{[^}]*min-height:0;[^}]*overflow:auto;[^}]*flex:1/s);
  assert.equal([...html.matchAll(/id="panel-settings"/g)].length,1);
  h.$('speaker-model-preset').value='custom';await h.$('speaker-model-preset').fire('change');
  h.$('speaker-model-custom').value='vendor/new';await h.$('speaker-model-custom').fire('input');
  h.$('speaker-thinking').value='medium';await h.$('speaker-thinking').fire('change');
  h.event('state.update',{status:initial},'models');assert.equal(h.$('speaker-model-custom').value,'vendor/new');
  await h.$('model-settings').fire('submit');
  assert.deepEqual(h.calls.at(-1).body,{...initial,speaker_model:'vendor/new',speaker_thinking:'medium'});
  assert.match(h.$('settings-status').textContent,/Models applied/);
  assert.match(h.$('speaker-status').textContent,/Speaker · vendor\/new/);
  assert.match(h.$('factory-status').textContent,/Factory · local\/custom/);
  assert.equal(h.$('settings-apply').disabled,false);
  h.event('state.update',{status:{...initial,factory_model:'other/model'}},'updated');
  assert.equal(h.$('factory-model-custom').value,'other/model');
});
test('Settings rejects blank models locally and retains edits on server refusal',async()=>{
  const h=harness({fetcher:async()=>({ok:false,text:async()=>JSON.stringify({error:'Wait for Speaker and Factory work to finish'})})});
  h.$('speaker-model-preset').value='custom';await h.$('speaker-model-preset').fire('change');
  h.$('speaker-model-custom').value='   ';await h.$('model-settings').fire('submit');
  assert.equal(h.calls.length,0);assert.match(h.$('settings-status').textContent,/nonempty/);
  h.$('speaker-model-custom').value='custom/model';h.$('factory-model-preset').value='factory/model';h.$('speaker-thinking').value='off';
  await h.$('model-settings').fire('submit');assert.match(h.$('settings-status').textContent,/Not applied: Wait/);
  assert.equal(h.$('speaker-model-custom').value,'custom/model');assert.equal(h.$('settings-apply').disabled,false);
});

test('browser retains background stalls across snapshot, selection and exact clears',()=>{
  const boot=fixture(),a={body:'helper-a',task_id:'one',paused:true},b={body:'helper-b',task_id:'one',paused:false};
  const h=harness({boot:{...boot,status:{...boot.status,watchdog:a},watchdog_stalls:[a,b]}});
  const label=h.$('watchdog-status');
  h.event('state.update',{status:{body:'helper-b'}},'boot-select-b');
  assert.match(label.textContent,/unconfirmed/);
  h.event('state.update',{status:{body:'helper-a'}},'boot-select-a');
  h.event('watchdog.stall',b,'b');
  assert.match(label.textContent,/Paused/);
  h.event('watchdog.stall',{body:'helper-a',task_id:'two',paused:false},'a2');
  h.event('watchdog.clear',{body:'helper-a',task_id:'two'},'clear-a2');
  assert.match(label.textContent,/Paused/);
  h.event('state.update',{status:{body:'helper-b'}},'select-b');
  assert.match(label.textContent,/unconfirmed/);
  h.event('watchdog.clear',a,'clear-a');
  assert.match(label.textContent,/unconfirmed/);
  h.event('state.update',{status:{body:'helper-a'}},'select-a');
  assert.equal(label.hidden,true);
});

for (const [type, ok] of [['state.update', true], ['snapshot', false]]) test('native model drafts survive '+type+' and save '+(ok ? 'success' : 'refusal'), async () => {
  const config = model => ({choices:['one','two','three'],
    selected:{fast:model,slow:model,face:model,factory:model}});
  const boot=fixture(), frames=[];
  boot.status.models=config('one');
  let finish;
  const h=harness({page:nativeSidecarHTML,boot,requestAnimationFrame(fn){return frames.push(fn);},
    fetcher(path,options) {
      if (options.method!=='POST') return {ok:true,text:async()=> '{}'};
      assert.equal(path,'/api/models');
      assert.equal(options.method,'POST');
      return new Promise(resolve=>{finish=(value,ok=true)=>resolve({ok,text:async()=>JSON.stringify(value)});});
    }});
  assert.equal(h.$('tab-settings'),null);
  assert.equal(h.$('model-settings'),null);
  const form=h.$('native-model-settings');
  const edit = async (role, value) => {
    const select = h.$('model-'+role);
    select.value = value;
    await select.fire('change');
  };
  await edit('fast','two');
  h.event(type,{status:{...boot.status,models:config('three')}},'before-save');
  for (const render of frames.splice(0)) render();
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
  for (const render of frames.splice(0)) render();
  assert.equal(h.$('model-slow').value,'three');
});
