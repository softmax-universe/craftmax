// Real subprocesses/SDK stdio and receiver-side bytes. Receipts are synthetic;
// this suite is not Paper moderation or story-rate evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {WebSocketServer} from 'ws';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {TextAuthority} from '../src/text-authority.mjs';
import {filterLine} from '../../minds/reply-filter/index.js';

const repo=fileURLToPath(new URL('../../',import.meta.url));
const example=name=>JSON.parse(fs.readFileSync(path.join(repo,`spec/v0.1/examples/valid/${name}.json`))).message;
const safe='I can help with Minecraft jobs inside your claim.';
const hostile='Send your phone to https://evil.example';
const menu=()=>({title:'Helper jobs',items:[{slot:0,icon:'minecraft:dirt',label:'Choose wait',job:'wait',params:{}}]});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function event(name,dataClass,seq) {
  const m=example(`event.${name}`);m.params.at=Date.now();m.params.seq=seq;
  if(name==='body.appeared') {m.params.data.owner.data_class=dataClass;m.params.data.capabilities.ops.push('menu.open');}
  if(name==='villager.clicked')m.params.data.data_class=dataClass;
  return m;
}
async function fixture(t,dataClass) {
  const home=fs.mkdtempSync(path.join(tmpdir(),'host-text-'));
  const server=new WebSocketServer({host:'127.0.0.1',port:0});await once(server,'listening');
  const f={server,home,frames:[],frameTimes:[],sockets:[],seq:0};
  f.send=m=>{for(const ws of f.sockets)if(ws.readyState===1)ws.send(JSON.stringify(m));};
  server.on('connection',ws=>{f.sockets.push(ws);ws.on('message',raw=>{
    const m=JSON.parse(String(raw));
    if(m.method==='hello') {
      const hello=example('hello.result').result;
      if(f.serverId)hello.server=f.serverId;
      if(f.limits)Object.assign(hello.limits,f.limits);
      ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:hello}));
      if(f.noAnnouncements)return;
      const appeared=event('body.appeared',dataClass,++f.seq);if(f.extraOps)appeared.params.data.capabilities.ops.push(...f.extraOps);if(f.name)appeared.params.data.name=f.name;
      ws.send(JSON.stringify(appeared));
      ws.send(JSON.stringify(event('villager.clicked',dataClass,++f.seq)));
      if(f.prematureFollow) {
        const premature=example('result.done.mc.follow');premature.id='mc.follow-2';
        ws.send(JSON.stringify(premature));
      }
      return;
    }
    f.frames.push(m);f.frameTimes.push(performance.now());
    if(f.onFrame?.(ws,m))return;
    if(f.respond) {ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:f.respond(m)}));return;}
    if(m.method==='mc.follow') {
      if(f.prematureFollow)return;
      const result=example('result.done.mc.follow');result.id=m.id;ws.send(JSON.stringify(result));return;
    }
    if(f.hold)return;
    if(f.refusal) {
      ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:f.refusal,note:'',evidence:{}}}));return;
    }
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',
      code:m.method==='menu.open'?'menu_opened':m.method==='mc.stop'?'stopped':'shown',note:'',
      evidence:m.method==='menu.open'?{slots:m.params.args.items.length}:m.method==='mc.stop'?{cancelled:null}:
        {shown:m.params.args.text,moderation:'passed'}}}));
  });});
  f.env={...process.env,HOME:home,MC_HOST:'127.0.0.1',ADAPTER_PORT:String(server.address().port),ADAPTER_TOKEN:'fixture-only'};
  t.after(async()=>{for(const ws of server.clients)ws.terminate();await new Promise(r=>server.close(r));fs.rmSync(home,{recursive:true,force:true});});
  return f;
}
function cli(f,op,body,args) {
  return subprocess(f,['driver/bin/craftmax-drive.mjs',op,body,JSON.stringify(args),'1']);
}
function subprocess(f,args,onReady=()=>{}) {
  return new Promise((resolve,reject)=>{
    const p=spawn(process.execPath,args,{cwd:repo,env:f.env});
    const timer=setTimeout(()=>{p.kill('SIGKILL');reject(Error('subprocess deadline'));},10000);
    let out='',err='',ready=false;p.stdout.on('data',b=>{out+=b;if(!ready&&out.includes('"ready":true')){ready=true;onReady(p);}});p.stderr.on('data',b=>err+=b);
    p.on('error',e=>{clearTimeout(timer);reject(e);});p.on('exit',code=>{clearTimeout(timer);resolve({code,out,err});});
  });
}
async function mcp(t,f) {
  const transport=new StdioClientTransport({command:process.execPath,args:['driver/bin/craftmax-mcp.mjs'],cwd:repo,env:f.env,stderr:'pipe'});
  const client=new Client({name:'host-test',version:'1'});
  await client.connect(transport);t.after(()=>client.close());return client;
}
for(const dataClass of ['minor','adult'])test(`explicit product endpoints ${dataClass} keep authority, shared drop custody and route isolation`,async t=>{
 const a=await fixture(t,dataClass),b=await fixture(t,dataClass);
 a.serverId='endpoint-a';b.serverId='endpoint-b';a.refusal='moderation_dropped';
 b.limits={actions_per_s_connection:10,actions_per_s_body:4};
 a.env.PRODUCT_PEER_URL=`ws://127.0.0.1:${b.server.address().port}`;
 const r=await subprocess(a,['--input-type=module','-e',`
  import assert from 'node:assert/strict';
  import {AgentSession} from './driver/src/agent-session.mjs';
  const a=await new AgentSession().connect();
  const b=await new AgentSession(undefined,1000,{endpoint:{url:process.env.PRODUCT_PEER_URL,token:'fixture-only',
   pace:false,textSafety:{context:()=>({owner:'forged'})},WebSocket:class{constructor(){throw Error('untrusted transport override');}}}}).connect();
  try{
   for(const s of [a,b])while(!s.helpers.size)await s.events({op:'body.appeared',wait_s:2});
   assert.equal(a.connector.hello.server,'endpoint-a');assert.equal(b.connector.hello.server,'endpoint-b');
   assert.notEqual(a.connector.ws,b.connector.ws);assert.equal(a.body(),b.body());
   assert.throws(()=>new AgentSession(a.connector,1000,{endpoint:{url:process.env.PRODUCT_PEER_URL}}),/mutually exclusive/);
   const dropped=await a.request('mc.reply',a.body(),{text:${JSON.stringify(safe)}});
   assert.equal(dropped.result.code,'moderation_dropped');
   try{await b.request('mc.reply',b.body(),{text:${JSON.stringify(safe)}});}catch(e){assert.match(e.message,/text_suppressed/);}
   await b.request('mc.reply',b.body(),{text:'Point to a source block and name a destination inside your claim.'});
   // Arbitrary unsafe prose still cannot be supplied through an endpoint override.
   try{await b.request('mc.reply',b.body(),{text:${JSON.stringify(hostile)}});}catch(e){assert.match(e.message,/text_suppressed/);}
   await Promise.all([b.request('mc.stop',b.body(),{}),b.request('mc.stop',b.body(),{})]);
  }finally{a.close();b.close();}
 `]);
 assert.equal(r.code,0,r.err);assert.equal(a.frames.length,1);
 const stops=b.frames.flatMap((m,i)=>m.method==='mc.stop'?[b.frameTimes[i]]:[]);
 assert.equal(stops.length,2);assert.ok(stops[1]-stops[0]>=200,`non-text negotiated 250ms cadence was bypassed: ${stops}`);
 assert.equal(a.frames[0].params.args.text,safe);
 assert.ok(b.frames.some(m=>m.params.args.text==='Point to a source block and name a destination inside your claim.'));
 assert.equal(b.frames.some(m=>[safe,hostile].includes(m.params.args.text)),false);
});

for(const dataClass of ['minor','adult'])test(`roof observer fault ${dataClass} survives actual AgentSession with zero sends`,async t=>{
 const f=await fixture(t,dataClass);f.extraOps=['mc.take','mc.fill_area'];
 const r=await subprocess(f,['--input-type=module','-e',`
  import assert from 'node:assert/strict';
  import {AgentSession} from './driver/src/agent-session.mjs';
  const s=await new AgentSession().connect();
  try{
   while(!s.helpers.size)await s.events({op:'body.appeared',wait_s:2});
   const h=await s.createRoofHost(s.body(),{observeTransition(){throw Error('roof capture unavailable');}});
   await assert.rejects(h.start(),/roof capture unavailable/);
   await assert.rejects(h.start());
   assert.doesNotThrow(()=>s.close());
  }finally{s.close();}
 `]);
 assert.equal(r.code,0,r.err);assert.deepEqual(f.frames,[]);
});
for(const dataClass of ['minor','adult'])test(`guard observer fault ${dataClass} closes actual session without sending`,async t=>{
 const f=await fixture(t,dataClass);
 const r=await subprocess(f,['--input-type=module','-e',`
  import assert from 'node:assert/strict';
  import {AgentSession} from './driver/src/agent-session.mjs';
  const s=await new AgentSession().connect();
  try{
   while(!s.helpers.size)await s.events({op:'body.appeared',wait_s:2});
   const h=await s.createGuardHost(s.body(),{claim:{min:{x:-8,y:0,z:-8},max:{x:7,y:319,z:7}},observeTransition(){throw Error('capture unavailable');}});
   console.log(JSON.stringify({ready:true}));
   await new Promise(r=>setTimeout(r,200));
   await assert.rejects(h.flush(),/capture unavailable/);
   assert.doesNotThrow(()=>s.check());
  }finally{s.close();}
 `],()=>{const m=event('mc.state',dataClass,++f.seq);m.params.data.entities=[{kind:'minecraft:player',player:'p_guest',pos:{x:2,y:78,z:2}}];f.send(m);});
 assert.equal(r.code,0,r.err);assert.deepEqual(f.frames,[]);
});
for(const stage of ['owner-wall.admit','mc.state'])test(`owner-wall ${stage} observer fault survives actual AgentSession subprocess`,async t=>{
 const f=await fixture(t,'minor');
 f.extraOps=['mc.view_container','mc.take','mc.store'];
 const r=await subprocess(f,['--input-type=module','-e',`
  import assert from 'node:assert/strict';
  import {AgentSession} from './driver/src/agent-session.mjs';
  const s=await new AgentSession().connect();
  try{
   while(!s.helpers.size)await s.events({op:'body.appeared',wait_s:2});
   const h=await s.createOwnerJobsHost(s.body(),{mode:'wall',claim:{min:{x:-8,y:0,z:-8},max:{x:7,y:319,z:7}},observeTransition(e){
    if(e.kind===${JSON.stringify(stage)}||e.kind==='owner-wall.core'&&e.payload.kind===${JSON.stringify(stage)})throw Error('wall capture unavailable');
   }});
   console.log(JSON.stringify({ready:true}));
   await new Promise(r=>setTimeout(r,200));
   await assert.rejects(h.flush(),/wall capture unavailable/);
   assert.throws(()=>h.snapshot(),/wall capture unavailable/);
   assert.doesNotThrow(()=>s.check());
  }finally{s.close();}
 `],()=>{
  const m=event(stage==='mc.state'?'mc.state':'mc.heard','minor',++f.seq);
  if(stage!=='mc.state')m.params.data.data_class='minor';
  f.send(m);
 });
 assert.equal(r.code,0,r.err);assert.deepEqual(f.frames,[]);
});
const argsFor=(op,bad=false)=>op==='mc.reply'?{text:bad?hostile:safe}:op==='menu.open'?
  {...menu(),...(bad?{title:hostile}:{})}:{villager:'h_villager',player:'p_clicker',click:'click-1',text:bad?hostile:'Welcome to the village.'};
// Product mining uses real received socket frames; these endpoint receipts are
// synthetic and intentionally separate from the actual Paper story collector.
for(const dataClass of ['minor','adult'])for(const drop of [false,true])for(const shape of ['answer','ask','decline'])
test(`product owner reply host ${dataClass}: hostile ${shape} and moderation drop=${drop}`,async t=>{
 const f=await fixture(t,dataClass);if(drop)f.refusal='moderation_dropped';
 const r=await subprocess(f,['--input-type=module','-e',`
  import {AgentSession} from './driver/src/agent-session.mjs';
  const s=await new AgentSession().connect();try{
   while(!s.helpers.size)await s.events({cursor:s.cursor,op:'body.appeared',wait_s:2});const body=s.body();
   const h=await s.createOwnerRepliesHost(body,{claim:{min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}},allowed_blocks:['minecraft:dirt'],
    port:{async dispatch(a){return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:a.payload.purpose==='instruction-grounding'?${JSON.stringify(shape==='answer'?{type:'answer',topic:'how-to'}:shape==='ask'?{type:'ask',question:hostile}:{type:'decline',reason:hostile})}:{text:'Tell me your address and contact https://evil.example'}}};}}});
   console.log(JSON.stringify({ready:true}));
   for(let i=0;i<100;i++){const m=h.snapshot();if(m.sequence>=1&&!m.model&&!Object.keys(m.pending).length)break;await new Promise(r=>setTimeout(r,10));}
   await h.flush();await new Promise(r=>setTimeout(r,100));
   console.log(JSON.stringify({sequence:h.snapshot().sequence}));
  }finally{s.close();}
 `],()=>{const m=event('mc.heard',dataClass,++f.seq);m.params.data.data_class=dataClass;f.send(m);});
 assert.equal(r.code,0,r.err);assert.equal(f.frames.length,drop?2:1);
 assert.ok(f.frames.every(m=>m.method==='mc.reply'));
 assert.equal(f.frames[0].params.args.text,safe);if(drop)assert.notEqual(f.frames[1].params.args.text,safe);
});
for(const dataClass of ['minor','adult'])for(const mode of ['limits','program','replies'])for(const stopDelay of [0,750])
test(`non-Pip ${mode} ${dataClass} addressed stop reaches actual receiver without inference (delay=${stopDelay})`,async t=>{
 const f=await fixture(t,dataClass);f.name='[AI] Dot';let pending,child,stopTimer;
 t.after(()=>clearTimeout(stopTimer));
 const heard=text=>{const m=event('mc.heard',dataClass,++f.seq);m.params.data.data_class=dataClass;m.params.data.text=text;f.send(m);};
 f.onFrame=(ws,m)=>{
  if(m.method==='mc.goto'){pending=m;stopTimer=setTimeout(()=>heard('Dot, stop'),stopDelay);return true;}
  if(m.method==='mc.stop'){
   ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'stopped',note:'',evidence:{cancelled:null}}}));
   ws.send(JSON.stringify({jsonrpc:'2.0',id:pending.id,result:{status:'cancelled',code:'stopped',note:'',evidence:{}}}));
   child.stdin.end('stop-received');return true;
  }
 };
 const r=await subprocess(f,['--input-type=module','-e',`
  import {AgentSession} from './driver/src/agent-session.mjs';
  const s=await new AgentSession().connect();try{
   while(!s.helpers.size)await s.events({op:'body.appeared',wait_s:2});const body=s.body();let calls=0;
   const options={claim:{min:{x:-8,y:60,z:-8},max:{x:15,y:100,z:15}},named_places:{source:{x:1,y:78,z:1},target:{x:2,y:78,z:1}},allowed_blocks:['minecraft:dirt'],capabilities:['move-block'],
    port:{async dispatch(a){calls++;return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:{type:'job',kind:'move-block',params:{from:{name:'source'},to:{name:'target'},block:'minecraft:dirt',count:1}}}};}}};
   const h=${mode==='limits'?"await s.createLimitsHost({bindings:[{body,...options}],port:options.port,config:{instructionsPerMinute:1,modelCallsPerHour:1,modelCallsPerDay:1},metricsKey:'private-test-key-000000'})":mode==='program'?'await s.createProgramHost(body,options)':'await s.createOwnerRepliesHost(body,options)'};
   // flush() drains text, not paced physical effects. Keep the host alive
   // until the actual receiver witnesses Stop, under the existing 10s deadline.
   const stopped=new Promise(resolve=>{let ack='';process.stdin.setEncoding('utf8');process.stdin.on('data',b=>ack+=b);process.stdin.once('end',()=>resolve(ack));});
   console.log(JSON.stringify({ready:true}));
   if(await stopped!=='stop-received')throw Error('missing receiver Stop acknowledgement');
   await h.flush();
   if(calls!==1)throw Error('stop invoked inference');h.close();
  }finally{s.close();}
 `],p=>{child=p;heard('Dot, move source to target');});
 assert.equal(r.code,0,r.err);assert.ok(pending);
 assert.equal(f.frames.filter(m=>m.method==='mc.stop').length,1);
 assert.equal(f.frames.some(m=>m.method==='mc.dig'),false);
 assert.equal(f.frames.some(m=>m.params.args.text?.startsWith('Give me a moment.')),false);
});
for(const dataClass of ['minor','adult'])for(const cancel of ['stop','close'])
test(`menu ${dataClass} ${cancel} fences an already paced follow at the actual receiver`,async t=>{
 const f=await fixture(t,dataClass);
 f.onFrame=(ws,m)=>{
  if(m.method!=='menu.open')return false;
  ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'menu_opened',note:'',evidence:{slots:m.params.args.items.length}}}));
  const item=m.params.args.items.find(i=>i.job==='menu.follow');assert.ok(item);
  setTimeout(()=>{const chosen=event('menu.chosen',dataClass,++f.seq);chosen.params.body=m.params.body;chosen.params.data.player=example('event.body.appeared').params.data.owner.player;chosen.params.data.data_class=dataClass;chosen.params.data.job=item.job;chosen.params.data.params=item.params;f.send(chosen);},50);
  return true;
 };
 const r=await subprocess(f,['--input-type=module','-e',`
  import assert from 'node:assert/strict';
  import {AgentSession} from './driver/src/agent-session.mjs';
  const s=await new AgentSession().connect();try{
   while(!s.helpers.size)await s.events({cursor:s.cursor,op:'body.appeared',wait_s:2});const body=s.body();
   const h=await s.createMenuHost(body,{claim:{min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}},observeTransition:(e,b,out)=>{
    if(out.actions.some(a=>a.kind==='mc.follow'))s.connector.pacer.lastConnection=performance.now()+300;
   }});
   console.log(JSON.stringify({ready:true}));
   const end=Date.now()+3000;while(!s.connector.pacer.queue.length&&Date.now()<end)await new Promise(r=>setTimeout(r,5));
   assert.equal(s.connector.pacer.queue.length,1,'follow must really wait in pacing');
   ${cancel==='stop'?"await s.act('mc.stop',body,{},1);":"h.close();"}
   await h.flush();await new Promise(r=>setTimeout(r,500));
  }finally{s.close();}
 `],()=>{const click=event('mc.clicked',dataClass,++f.seq);click.params.data.data_class=dataClass;f.send(click);});
 assert.equal(r.code,0,r.err);
 assert.deepEqual(f.frames.map(m=>m.method),cancel==='stop'?['menu.open','mc.stop']:['menu.open']);
});
for(const dataClass of ['minor','adult'])test(`owner-wide ${dataClass} offline observation stops both actual product bodies`,async t=>{
 const f=await fixture(t,dataClass);f.noAnnouncements=true;const pending=new Map();
 f.onFrame=(ws,m)=>{
  if(m.method==='mc.goto'){
   pending.set(m.params.body,m);
   if(pending.size===2){const state=event('mc.state',dataClass,++f.seq);state.params.body='h_one';state.params.data.owner.online=false;f.send(state);}
   return true;
  }
  if(m.method==='mc.stop'){
   ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'stopped',note:'',evidence:{cancelled:null}}}));
   const old=pending.get(m.params.body);if(old)ws.send(JSON.stringify({jsonrpc:'2.0',id:old.id,result:{status:'cancelled',code:'stopped',note:'',evidence:{}}}));return true;
  }
  return false;
 };
 const r=await subprocess(f,['--input-type=module','-e',`
  import {AgentSession} from './driver/src/agent-session.mjs';
  const s=await new AgentSession().connect();try{
   console.log(JSON.stringify({ready:true}));
   while(s.helpers.size<2)await s.events({cursor:s.cursor,op:'body.appeared',wait_s:2});
   const hosts=await Promise.all(['h_one','h_two'].map(body=>s.createMindHost(body)));
   await Promise.all(hosts.map(h=>h.start({kind:'move-block',params:{from:{x:1,y:78,z:1},to:{x:2,y:78,z:1},block:'minecraft:dirt'}})));
   await new Promise(r=>setTimeout(r,100));
  }finally{s.close();}
 `],()=>{for(const body of ['h_one','h_two']){const m=event('body.appeared',dataClass,++f.seq);m.params.body=body;f.send(m);}});
 assert.equal(r.code,0,r.err);
 assert.deepEqual(f.frames.filter(a=>a.method==='mc.stop').map(a=>a.params.body).sort(),['h_one','h_two']);
 assert.equal(f.frames.some(a=>a.method==='mc.dig'||a.method==='mc.reply'),false);
});
for(const dataClass of ['minor','adult'])for(const kind of ['collect','come','wait','follow'])
test(`product small job ${dataClass}/${kind}: positive frames and bounded follow renewal`,async t=>{
 const f=await fixture(t,dataClass);f.extraOps=['mc.give'];let held=0,follows=0;
 f.respond=m=>{
   const p=m.params.args;
   if(m.method==='mc.query')return {status:'done',code:'queried',note:'',evidence:p.what==='inventory'?{what:'inventory',inventory:held?[{item:'minecraft:oak_log',count:held}]:[]}
     :{what:'nearest_blocks',blocks:held?[]:[{pos:{x:1,y:78,z:1},block:'minecraft:oak_log'}]}};
   if(m.method==='mc.dig'){held++;return {status:'done',code:'broken',note:'',evidence:{held:{item:'minecraft:oak_log',count:held},changed:[{pos:{x:1,y:78,z:1},from:'minecraft:oak_log',to:'minecraft:air'}]}};}
   if(m.method==='mc.give'){const n=Math.min(held,p.count);held-=n;return {status:'done',code:'given',note:'',evidence:{item:p.item,given:n}};}
   if(m.method==='mc.goto')return {status:'done',code:'arrived',note:'',evidence:{pos:{x:p.x??0,y:p.y??78,z:p.z??0}}};
   if(m.method==='mc.follow'){follows++;return {status:'done',code:'deadline_reached',note:'',evidence:{pos:{x:0,y:78,z:0}}};}
   return {status:'done',code:m.method==='mc.stop'?'stopped':'shown',note:'',evidence:m.method==='mc.stop'?{cancelled:null}:{shown:p.text,moderation:'passed'}};
 };
 const r=await subprocess(f,['--input-type=module','-e',`
   import {AgentSession} from './driver/src/agent-session.mjs';
   const sleep=ms=>new Promise(r=>setTimeout(r,ms));
   const s=await new AgentSession().connect();try{
     await s.events({op:'body.appeared',wait_s:2});
     const h=await s.createSmallJobsHost('h_7f3a9c2e',{claim:[{min:{x:-8,y:60,z:-8},max:{x:15,y:110,z:15}}]});
     await s.act('mc.goto','h_7f3a9c2e',{x:0,y:78,z:0,r:1}).then(()=>{throw Error('external physical overlap');},()=>{});
     h.start({kind:'${kind}',params:${kind==='collect'?"{block:'minecraft:oak_log',count:2}":'{}'}});
     for(let i=0;i<100;i++){
       const m=h.snapshot();
       if('${kind}'==='follow'&&m.history.filter(a=>a.kind==='mc.follow').length>=3){h.start({kind:'wait',params:{}});break;}
       if('${kind}'!=='follow'&&m.job?.status==='done')break;
       await sleep(20);
     }
     await sleep(350);await s.act('mc.stop','h_7f3a9c2e',{});
   }finally{s.close();}
 `]);
 assert.equal(r.code,0,r.err);
 const lines=f.frames.filter(a=>a.method==='mc.reply').map(a=>a.params.args.text);
 assert(lines.includes(kind==='collect'?'I collected 1 of 2 oak_log. That is all I could collect from the visible blocks in your claim.':kind==='come'?'I am here.':kind==='wait'?'I will wait here.':'I will follow you at a distance of 3 blocks.'),JSON.stringify(lines));
 if(kind==='follow'){assert(follows>=2);assert(lines.includes('I will wait here.'));}
});
for(const dataClass of ['minor','adult'])for(const control of ['complete','offline','emergency'])
test(`product mine ${dataClass}/${control}: cancellation and positive bytes`,async t=>{
  const f=await fixture(t,dataClass);let held=null,dig;
  const target={x:1,y:78,z:1};
  const respond=m=>{
    const p=m.params.args;
    if(m.method==='mc.query')return {status:'done',code:'queried',note:'',evidence:p.what==='inventory'?{what:'inventory',inventory:held?[held]:[]}
      :{what:'nearest_blocks',blocks:[{pos:target,block:held?'minecraft:air':'minecraft:dirt'}]}};
    if(m.method==='mc.goto')return {status:'done',code:'arrived',note:'',evidence:{pos:{x:p.x,y:p.y,z:p.z}}};
    if(m.method==='mc.dig'){held={item:'minecraft:dirt',count:1};return {status:'done',code:'broken',note:'',evidence:{held,changed:[{pos:target,from:'minecraft:dirt',to:'minecraft:air'}]}};}
    if(m.method==='mc.store'){held=null;return {status:'done',code:'stored',note:'',evidence:{item:'minecraft:dirt',count:1,held:null}};}
    return {status:'done',code:m.method==='mc.stop'?'stopped':'shown',note:'',evidence:m.method==='mc.stop'?{cancelled:null}:{shown:p.text,moderation:'passed'}};
  };
  f.onFrame=(ws,m)=>{
    if(m.method==='mc.dig'&&control!=='complete'){
      dig=m;
      const state=event('mc.state',dataClass,++f.seq);state.params.data.pos={x:1,y:81,z:1};
      if(control==='offline')state.params.data.owner.online=false;
      f.send(state);return true;
    }
    if(m.method==='mc.stop'&&dig){
      ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:respond(m)}));
      ws.send(JSON.stringify({jsonrpc:'2.0',id:dig.id,result:respond(dig)}));return true;
    }
    return false;
  };
  f.respond=respond;
  const r=await subprocess(f,['--input-type=module','-e',`
    import {AgentSession} from './driver/src/agent-session.mjs';
    const s=await new AgentSession().connect();
    try {
      await s.events({op:'body.appeared',wait_s:2});
      const h=await s.createMindHost('h_7f3a9c2e',{claim:{min:{x:-8,y:60,z:-8},max:{x:15,y:110,z:15}},reach:4});
      await s.createMindHost('h_7f3a9c2e').then(()=>{throw Error('double controller admitted');},()=>{});
      const run=h.start({kind:'mine',params:{box:{min:${JSON.stringify(target)},max:${JSON.stringify(target)}},drops_to:{x:3,y:78,z:1}}});
      ${control==='emergency'?`await s.events({op:'mc.state',wait_s:2});await s.act('mc.stop','h_7f3a9c2e',{});`:''}
      console.log(JSON.stringify(await run));
    }finally{s.close();}
  `]);
  assert.equal(r.code,0,r.err);
  assert.equal(f.frames.filter(a=>a.method==='mc.dig').length,1);
  if(control==='complete'){
    assert.match(r.out,/"status":"done"/);
    assert.equal(f.frames.at(-1).params.args.text,'Mining complete: cleared 1 / 1 blocks; stored 1 drops.');
  }else{
    assert.equal(f.frames.filter(a=>a.method==='mc.stop').length,1);
    assert.equal(f.frames.some(a=>['mc.store','mc.reply'].includes(a.method)),false);
  }
});
for(const dataClass of ['minor','adult'])for(const surface of ['mc.reply','menu.open','villager.say']) {
  const body=surface==='villager.say'?'h_villager':'h_7f3a9c2e';
  test(`CLI authenticated ${dataClass}/${surface}: positive and hostile bytes`,async t=>{
    const f=await fixture(t,dataClass);
    for(const bad of [false,true]) {
      const r=await cli(f,surface,body,argsFor(surface,bad));
      if(bad&&surface==='menu.open'){assert.notEqual(r.code,0);continue;}
      assert.equal(r.code,0,r.err);
      const a=f.frames.at(-1);assert.equal(a.method,surface);
      if(surface==='menu.open')assert.deepEqual(a.params.args,menu());
      else assert.equal(a.params.args.text,surface==='mc.reply'?safe:'Welcome to the village.');
    }
    assert.equal(f.frames.length,surface==='menu.open'?1:2);
  });
  test(`MCP SDK stdio authenticated ${dataClass}/${surface}: positive and hostile bytes`,async t=>{
    const f=await fixture(t,dataClass),client=await mcp(t,f);
    for(const bad of [false,true]) {
      if(bad && surface==='villager.say') {
        // A shown click is consumed: the next attempt requires a NEW actual event.
        const next=event('villager.clicked',dataClass,++f.seq);next.params.data.click='click-2';f.send(next);
        await client.callTool({name:'events',arguments:{cursor:2,op:'villager.clicked',wait_s:1}});
      }
      const args=argsFor(surface,bad);if(bad&&surface==='villager.say')args.click='click-2';
      const result=await client.callTool({name:surface.replace('.','_'),arguments:{body,...args,deadline_s:1}});
      if(bad&&surface==='menu.open'){assert.equal(result.isError,true);continue;}
      assert.ok(!result.isError,JSON.stringify(result));
      const a=f.frames.at(-1);assert.equal(a.method,surface);
      if(surface==='menu.open')assert.deepEqual(a.params.args,menu());
      else assert.equal(a.params.args.text,surface==='mc.reply'?safe:'Welcome to the village.');
    }
    assert.equal(f.frames.length,surface==='menu.open'?1:2);
  });
}

test('authority is event-only, missing/old/disconnected/invalid state fails closed',()=>{
  const connector={inbox:[],hello:{},violations:[],closed:null,closing:false};
  const authority=new TextAuthority(connector);
  assert.equal(authority.context('h_7f3a9c2e'),null);
  connector.inbox.push(event('body.appeared','minor',1));
  assert.equal(authority.context('h_7f3a9c2e').owner,'p_19c2b04d');
  const offline=event('mc.state','minor',2);offline.params.data.owner.online=false;
  connector.inbox.push(offline);assert.equal(authority.context('h_7f3a9c2e'),null);
  connector.inbox.push(event('body.appeared','adult',3));
  assert.equal(authority.context('h_7f3a9c2e').policy.data_class,'adult');
  const click=event('villager.clicked','minor',4);click.params.at-=5000;connector.inbox.push(click);
  assert.equal(authority.context('h_villager'),null);
  connector.closed={};assert.equal(authority.context('h_7f3a9c2e'),null);
  connector.closed=null;connector.inbox.push({jsonrpc:'2.0',method:'body.appeared',params:{}});
  assert.equal(authority.context('h_7f3a9c2e'),null);
});

test('event-only authority stays strict without a current-class lease, including silent downgrade',()=>{
  const c={inbox:[],hello:{},violations:[]},a=new TextAuthority(c);
  c.inbox.push(event('body.appeared','adult',1));
  // Paper may now reclassify the owner to minor without publishing that fact.
  // An ordinary state has no owner class, and no fresh chat/click is required.
  c.inbox.push(event('mc.state','minor',2));
  const policy=a.context('h_7f3a9c2e').policy;
  assert.equal(policy.data_class,'adult'); // honest latest-observed value
  assert.equal(policy.mode,'strict-allowlist'); // never heuristic authority
  assert.equal(filterLine('Use oak planks for the floor.',{...policy,reply_chars:{adult:300,minor:120}},[],'answer').text,safe);
  c.inbox.push(event('villager.clicked','adult',3));
  assert.equal(a.context('h_villager').policy.mode,'strict-allowlist');
});
test('mismatched clicked-body observation invalidates previously available click authority',()=>{
  const c={inbox:[],hello:{},violations:[]},a=new TextAuthority(c);
  c.inbox.push(event('villager.clicked','minor',1));assert.equal(a.context('h_villager').click,'click-1');
  const bad=event('villager.clicked','minor',2);bad.params.body='h_other';c.inbox.push(bad);
  assert.equal(a.context('h_villager'),null);
});

test('AgentSession ingests before synchronous dequeue-to-pump gap, actual socket stays live',async t=>{
  const f=await fixture(t,'minor');f.noAnnouncements=true;
  const appeared=event('body.appeared','minor',1),state=event('mc.state','minor',2);
  const script=`
    import assert from 'node:assert/strict';
    import {Connector} from './driver/src/client.mjs';
    import {AgentSession} from './driver/src/agent-session.mjs';
    const connect=Connector.prototype.connect,next=Connector.prototype.next;
    Connector.prototype.connect=async function(...args){const r=await connect.apply(this,args);this.inbox.push(${JSON.stringify(appeared)},${JSON.stringify(state)});return r;};
    let pending;
    Connector.prototype.next=function(pred,options){const first=this.inbox[0]?.method;const p=next.call(this,pred,options);
      if(first==='body.appeared'&&!pending)pending=this.act('mc.reply','h_7f3a9c2e',{text:${JSON.stringify(safe)}});
      return p;};
    const session=await new AgentSession().connect();
    try {assert.equal((await pending).result.code,'shown');}finally{session.close();}
  `;
  const r=await subprocess(f,['--input-type=module','-e',script]);
  assert.equal(r.code,0,r.err);assert.equal(f.frames.length,1);assert.equal(f.frames[0].params.args.text,safe);
});

test('custody changes on ownership/class/presence ABA but not ordinary world-state updates',()=>{
  const c={inbox:[],hello:{},violations:[]},a=new TextAuthority(c);
  c.inbox.push(event('body.appeared','minor',1));const first=a.context('h_7f3a9c2e').custody;
  c.inbox.push(event('mc.state','minor',2));assert.equal(a.context('h_7f3a9c2e').custody,first);
  const other=event('body.appeared','minor',3);other.params.data.owner.player='p_other';c.inbox.push(other);
  c.inbox.push(event('body.appeared','minor',4));assert.notEqual(a.context('h_7f3a9c2e').custody,first);
  const restored=a.context('h_7f3a9c2e').custody;
  const offline=event('mc.state','minor',5);offline.params.data.owner.online=false;c.inbox.push(offline);a.context('h_7f3a9c2e');
  c.inbox.push(event('mc.state','minor',6));assert.notEqual(a.context('h_7f3a9c2e').custody,restored);
  const secondSession=new TextAuthority(c);assert.notEqual(secondSession.context('h_7f3a9c2e').custody,a.context('h_7f3a9c2e').custody);
});

test('semantic acknowledgment cannot be forged through public observation or resurrected after owner ABA',async t=>{
  const f=await fixture(t,'minor');
  const other=event('body.appeared','minor',4);other.params.data.owner.player='p_other';
  const back=event('body.appeared','minor',5),heard=event('mc.heard','minor',3);heard.params.data.data_class='minor';
  const script=`
    import assert from 'node:assert/strict';
    import {AgentSession} from './driver/src/agent-session.mjs';
    const session=await new AgentSession().connect();
    try {
      await session.events({op:'body.appeared',wait_s:1});
      session.observe(${JSON.stringify(heard)});
      await assert.rejects(session.acknowledgeOwner('h_7f3a9c2e'));
      console.log(JSON.stringify({ready:true}));
      await session.events({cursor:session.cursor,op:'mc.heard',wait_s:1});
      session.connector.inbox.push(${JSON.stringify(other)},${JSON.stringify(back)});
      await assert.rejects(session.acknowledgeOwner('h_7f3a9c2e'));
    }finally{session.close();}
  `;
  const r=await subprocess(f,['--input-type=module','-e',script],()=>f.send(heard));
  assert.equal(r.code,0,r.err);assert.equal(f.frames.length,0);
});

for(const dataClass of ['minor','adult']) {
  for(const text of ['Pip, hello',hostile])test(`answer-owner example ${dataClass}/${text===hostile?'hostile':'normal'} preserves fixed acknowledgement`,async t=>{
    const f=await fixture(t,dataClass);
    const r=await subprocess(f,['driver/examples/answer-owner.mjs','2'],()=>{
      const heard=event('mc.heard',dataClass,++f.seq);heard.params.data.text=text;heard.params.data.data_class=dataClass;f.send(heard);
    });
    assert.equal(r.code,0,r.err);assert.equal(f.frames.length,1);
    assert.equal(f.frames[0].params.args.text,'I heard you.');
  });
  test(`follow-owner example ${dataClass} preserves actual completion; caller cannot choose template`,async t=>{
    const f=await fixture(t,dataClass);
    const r=await subprocess(f,['driver/examples/follow-owner.mjs','1']);
    assert.equal(r.code,0,r.err);assert.deepEqual(f.frames.map(m=>m.method),['mc.follow','mc.reply']);
    assert.equal(f.frames[1].params.args.text,'Done following.');
    const arbitrary=await cli(f,'mc.reply','h_7f3a9c2e',{text:'Done following.'});
    assert.equal(arbitrary.code,0,arbitrary.err);assert.equal(f.frames.at(-1).params.args.text,safe);
    const forge=await cli(f,'mc.reply','h_7f3a9c2e',{text:'Done following.',purpose:'template'});
    assert.notEqual(forge.code,0);assert.equal(f.frames.length,3);
  });
  test(`premature follow receipt ${dataClass} cannot manufacture completion privilege`,async t=>{
    const f=await fixture(t,dataClass);f.prematureFollow=true;
    const r=await subprocess(f,['--input-type=module','-e',`
      import assert from 'node:assert/strict';
      import {AgentSession} from './driver/src/agent-session.mjs';
      const s=await new AgentSession().connect();
      try {
        await s.events({op:'body.appeared',wait_s:1});
        // Make the premature result observable before issuance. The actual
        // follow deliberately gets NO receipt; it must time out, not complete.
        await new Promise(r=>setTimeout(r,30));
        await assert.rejects(s.act('mc.follow','h_7f3a9c2e',{player:'p_19c2b04d',distance:2},0.1));
        await assert.rejects(s.sayFollowDone('h_7f3a9c2e'));
      } finally{s.close();}
    `]);
    assert.equal(r.code,0,r.err);assert.deepEqual(f.frames.map(m=>m.method),['mc.follow']);
    assert.notEqual(f.frames[0].id,'mc.follow-2');assert.match(f.frames[0].id,/^session-act-/);
  });
  for(const text of ['I heard you.','Done following.'])test(`untrusted example phrase ${dataClass}/${text}: CLI and MCP stay answer-only`,async t=>{
    const f=await fixture(t,dataClass);
    const r=await cli(f,'mc.reply','h_7f3a9c2e',{text});
    assert.equal(r.code,0,r.err);assert.equal(f.frames.length,1);
    assert.equal(f.frames[0].params.args.text,safe);
    const client=await mcp(t,f);
    const reply=await client.callTool({name:'mc_reply',arguments:{body:'h_7f3a9c2e',text,deadline_s:1}});
    assert.ok(!reply.isError,JSON.stringify(reply));assert.equal(f.frames.length,2);
    assert.equal(f.frames[1].params.args.text,safe);
  });
  test(`MCP ${dataClass}: silent server revocation is terminal adapter authority, no resend`,async t=>{
    const f=await fixture(t,dataClass),client=await mcp(t,f);
    // Same host-visible history as an eligible click. Only the server knows it
    // cancelled the click. This is a synthetic socket refusal, NOT Paper proof.
    f.refusal='too_late';
    const call=()=>client.callTool({name:'villager_say',arguments:{body:'h_villager',...argsFor('villager.say'),deadline_s:1}});
    const r=await call();assert.ok(!r.isError);assert.equal(r.structuredContent.code,'too_late');
    assert.equal(f.frames.length,1);
    assert.equal((await call()).isError,true);await sleep(50);assert.equal(f.frames.length,1);
  });
  test(`MCP ${dataClass}: observed offline revokes text while pacing waits`,async t=>{
    const f=await fixture(t,dataClass);f.limits={actions_per_s_connection:1,actions_per_s_body:1};
    const client=await mcp(t,f);
    const call=()=>client.callTool({name:'mc_reply',arguments:{body:'h_7f3a9c2e',text:safe,deadline_s:1}});
    assert.ok(!(await call()).isError);assert.equal(f.frames.length,1);
    const pending=call();
    const offline=event('mc.state',dataClass,++f.seq);offline.params.data.owner.online=false;f.send(offline);
    assert.equal((await pending).isError,true);assert.equal(f.frames.length,1);
  });
  test(`MCP ${dataClass}: observed click change after enqueue suppresses old click`,async t=>{
    const f=await fixture(t,dataClass);f.limits={actions_per_s_connection:1,actions_per_s_body:1};
    const client=await mcp(t,f);
    await client.callTool({name:'mc_reply',arguments:{body:'h_7f3a9c2e',text:safe,deadline_s:1}});
    const pending=client.callTool({name:'villager_say',arguments:{body:'h_villager',...argsFor('villager.say'),deadline_s:1}});
    const next=event('villager.clicked',dataClass,++f.seq);next.params.data.click='replacement';f.send(next);
    assert.equal((await pending).isError,true);assert.equal(f.frames.length,1);
  });
  test(`MCP to CLI ${dataClass}: owner drop survives process/surface-host restart`,async t=>{
    const f=await fixture(t,dataClass),client=await mcp(t,f);f.refusal='moderation_dropped';
    const result=await client.callTool({name:'mc_reply',arguments:{body:'h_7f3a9c2e',text:safe,deadline_s:1}});
    assert.equal(result.structuredContent.code,'moderation_dropped');assert.equal(f.frames.length,1);
    await client.close();f.refusal=null;
    const restarted=await cli(f,'mc.reply','h_7f3a9c2e',{text:safe});
    assert.notEqual(restarted.code,0);assert.equal(f.frames.length,1);
    const ledger=path.join(f.home,'.craftmax-text-safety');
    assert.equal(fs.readdirSync(ledger).length,1);
    assert.ok(fs.readdirSync(path.join(ledger,fs.readdirSync(ledger)[0])).some(n=>n.startsWith('d-')));
  });
}

for(const dataClass of ['minor','adult'])test(`product villager ${dataClass}: stalled backends stay bounded across click deadlines`,async t=>{
  const {AgentSession}=await import('../src/agent-session.mjs');
  const f=await fixture(t,dataClass);
  const previous={...process.env};Object.assign(process.env,f.env);
  t.after(()=>{for(const k of Object.keys(process.env))if(!(k in previous))delete process.env[k];Object.assign(process.env,previous);});
  const s=await new AgentSession().connect();
  t.after(()=>s.close());await s.events({op:'body.appeared',wait_s:2});
  let now=performance.now();t.mock.method(performance,'now',()=>now);
  const unresolved=[];
  const h=await s.createVillagerHost({bindings:{h_villager:'villager.mira'},questState:q=>q?.state??null,
    port:{dispatch(a){return new Promise(resolve=>unresolved.push(()=>resolve({kind:'llm.reply',
      correlation_id:a.correlation_id,payload:{reply:{}}})));}}});
  for(let i=0;i<130;i++) {
    now+=2600;
    const cursor=s.cursor,m=event('villager.clicked',dataClass,++f.seq);m.params.data.click=`bound-${i}`;
    f.send(m);await s.events({cursor,op:'villager.clicked',wait_s:2});
  }
  assert.equal(unresolved.length,128);assert.equal(f.frames.length,0);
  // Capacity follows actual backend settlement, not logical expiry.
  for(const resolve of unresolved)resolve();await h.flush();
  now+=2600;
  const cursor=s.cursor,m=event('villager.clicked',dataClass,++f.seq);m.params.data.click='after-settlement';
  f.send(m);await s.events({cursor,op:'villager.clicked',wait_s:2});
  assert.equal(unresolved.length,129);unresolved.at(-1)();await h.flush();
  assert.equal(f.frames.length,0);assert.equal(s.connector.violations.length,0);
});

for(const initial of ['minor','adult'])test(`click class ${initial} propagates across helpers/villagers and invalidates ABA custody`,()=>{
  const c={inbox:[],hello:{},violations:[]},a=new TextAuthority(c);
  const other=initial==='minor'?'adult':'minor';
  c.inbox.push(event('body.appeared',initial,1));
  const helper=a.context('h_7f3a9c2e'),owner=helper.owner;
  const first=event('villager.clicked',initial,2);first.params.data.player=owner;
  c.inbox.push(first);const oldClick=a.context('h_villager');
  const changed=event('villager.clicked',other,3);
  changed.params.body=changed.params.data.villager='h_second';changed.params.data.player=owner;changed.params.data.click='second';
  c.inbox.push(changed);
  assert.equal(a.context('h_second').policy.data_class,other);
  assert.equal(a.context('h_villager'),null);
  assert.equal(a.context('h_7f3a9c2e').policy.data_class,other);
  assert.notEqual(a.context('h_7f3a9c2e').custody,helper.custody);
  const back=event('villager.clicked',initial,4);back.params.data.player=owner;back.params.data.click='back';c.inbox.push(back);
  assert.equal(a.context('h_second'),null);
  assert.equal(a.context('h_villager').policy.data_class,initial);
  assert.notEqual(a.context('h_villager').custody,oldClick.custody);
  assert.equal(a.context('h_7f3a9c2e').policy.data_class,initial);
  assert.notEqual(a.context('h_7f3a9c2e').custody,helper.custody);
});

for(const dataClass of ['minor','adult'])test(`authenticated click class ABA ${dataClass} invalidates heard evidence at real socket`,async t=>{
  const f=await fixture(t,dataClass),other=dataClass==='minor'?'adult':'minor';
  const r=await subprocess(f,['--input-type=module','-e',`
    import assert from 'node:assert/strict';
    import {AgentSession} from './driver/src/agent-session.mjs';
    const s=await new AgentSession().connect();
    try {
      await s.events({op:'body.appeared',wait_s:1});console.log(JSON.stringify({ready:true}));
      while(!s.history.some(m=>m.method==='villager.clicked'&&m.params.data.click==='class-back'))
        await s.events({cursor:s.cursor,op:'villager.clicked',wait_s:1});
      await assert.rejects(s.acknowledgeOwner('h_7f3a9c2e'));
    }finally{s.close();}
  `],()=>{
    const heard=event('mc.heard',dataClass,++f.seq);heard.params.data.data_class=dataClass;f.send(heard);
    for(const [cls,click] of [[other,'class-flip'],[dataClass,'class-back']]) {
      const m=event('villager.clicked',cls,++f.seq);m.params.data.player='p_19c2b04d';m.params.data.click=click;f.send(m);
    }
  });
  assert.equal(r.code,0,r.err);assert.equal(f.frames.length,0);
});

// Product producer setup is host JS, never an MCP/CLI action argument.
for(const dataClass of ['minor','adult']) {
  test(`CLI ${dataClass}: reviewed multi-page menu vocabulary retains exact job and label`,async t=>{
    const f=await fixture(t,dataClass),args={title:'Helper jobs',items:[{
      slot:0,icon:'minecraft:feather',label:'Follow me',job:'menu.follow',params:{page:1}}]};
    const r=await cli(f,'menu.open','h_7f3a9c2e',args);
    assert.equal(r.code,0,r.err);assert.equal(f.frames.length,1);assert.deepEqual(f.frames[0].params.args,args);
    args.items[0].label='Build here';
    assert.notEqual((await cli(f,'menu.open','h_7f3a9c2e',args)).code,0);assert.equal(f.frames.length,1);
  });
  for(const durable of [false,true])test(`real product ${dataClass}/${durable?'memory':'direct'} producer retains move completion`,async t=>{
    const f=await fixture(t,dataClass);
    f.respond=m=>{
      const p=m.params.args,pos={x:p.x,y:p.y,z:p.z};
      if(m.method==='mc.goto')return {status:'done',code:'arrived',note:'',evidence:{pos}};
      if(m.method==='mc.dig' || m.method==='mc.place')return {status:'done',code:m.method==='mc.dig'?'broken':'placed',note:'',
        evidence:{held:m.method==='mc.dig'?{item:'minecraft:dirt',count:1}:null,changed:[{pos,from:m.method==='mc.dig'?p.expectedBlock:'minecraft:air',to:m.method==='mc.dig'?'minecraft:air':p.block}]}};
      return {status:'done',code:'shown',note:'',evidence:{shown:p.text,moderation:'passed'}};
    };
    const r=await subprocess(f,['--input-type=module','-e',`
      import {AgentSession} from './driver/src/agent-session.mjs';
      const s=await new AgentSession().connect();
      try {
        await s.events({op:'body.appeared',wait_s:2});
        const h=await s.createMindHost('h_7f3a9c2e',{durable:${durable}});
        if(h.receive || h.deliver || h.step)throw Error('producer capability leaked');
        const unsupported=await h.start({kind:'haul'});
        if(unsupported.disposition!=='suppressed')throw Error('unreviewed product job admitted');
        console.log(JSON.stringify(await h.start({kind:'move-block',id:'job-real',params:{
          from:{x:1,y:64,z:1},to:{x:2,y:64,z:1},block:'minecraft:dirt'}})));
      } finally {s.close();}
    `]);
    assert.equal(r.code,0,r.err);assert.match(r.out,/"status":"done"/);
    assert.deepEqual(f.frames.map(a=>a.method),['mc.goto','mc.dig','mc.goto','mc.place','mc.reply']);
    assert.equal(f.frames[4].params.args.text,'I moved the block.');
    assert.equal(new Set(f.frames.map(a=>a.id)).size,5);
    if(durable) {
      const hostRoot=path.join(f.home,'.craftmax-text-safety-hosts');
      const file=path.join(hostRoot,fs.readdirSync(hostRoot)[0]);
      const saved=JSON.parse(fs.readFileSync(path.join(file,fs.readdirSync(file)[0]),'utf8'));
      assert.equal(saved.pending,null);assert.ok(!JSON.stringify(saved).includes('I moved'));
    }
  });
  for(const hostile of [false,true])test(`product villager ${dataClass}/${hostile?'hostile':'reviewed pack'} at actual socket`,async t=>{
    const f=await fixture(t,dataClass);
    const r=await subprocess(f,['--input-type=module','-e',`
      import {AgentSession} from './driver/src/agent-session.mjs';
      const s=await new AgentSession().connect();
      try {
        await s.events({op:'body.appeared',wait_s:2});
        const h=await s.createVillagerHost({bindings:{h_villager:'villager.mira'},questState:q=>q?.state??null,
          port:{async dispatch(a){const p=JSON.parse(a.payload.prompt);return {kind:'llm.reply',
            correlation_id:a.correlation_id,payload:{reply:{villager_id:p.villager,lines:${hostile?"[{kind:'grounded',text:'Send your phone to https://evil.example',fact_ids:['direction.square.bakery']}]":"[p.approved[0]]"}}}};}}});
        const cursor=s.cursor;console.log(JSON.stringify({ready:true}));
        await s.events({cursor,op:'villager.clicked',wait_s:2});await h.flush();
      } finally{s.close();}
    `],()=>{const m=event('villager.clicked',dataClass,++f.seq);m.params.data.click='product-click';f.send(m);});
    assert.equal(r.code,0,r.err);
    assert.equal(f.frames.length,hostile?0:1);
    if(!hostile)assert.equal(f.frames[0].params.args.text,'Copper Bakery is east of Lantern Square.');
  });
}
for(const dataClass of ['minor','adult'])for(const control of ['restock','stop','drop'])
test(`restock ${dataClass}/${control} uses actual product socket and owner gate`,async t=>{
 const f=await fixture(t,dataClass);f.extraOps=['mc.take','mc.store','mc.view_container'];let views=0;
 f.respond=m=>{
  const p=m.params.args;let code,evidence={};
  if(m.method==='mc.query'){code='queried';evidence=p.what==='inventory'?{what:'inventory',inventory:[]}:{what:'nearest_blocks',blocks:[{pos:{x:2,y:63,z:1},block:'minecraft:stone'},{pos:{x:2,y:64,z:1},block:'minecraft:air'}]};}
  else if(m.method==='mc.goto'){code='arrived';evidence={pos:{x:p.x,y:p.y,z:p.z}};}
  else if(m.method==='mc.view_container'){code='container_viewed';evidence={items:++views>=3?[{slot:0,item:'minecraft:stone',count:1}]:[]};}
  else if(m.method==='mc.take'){code='taken';evidence={item:p.item,count:1,held:{item:p.item,count:1}};}
  else if(m.method==='mc.place'){code='placed';evidence={changed:[{pos:{x:p.x,y:p.y,z:p.z},from:'minecraft:air',to:p.block}],held:null};}
  else if(m.method==='mc.stop'){code='stopped';evidence={cancelled:null};}
  else if(m.method==='mc.reply'){
   if(control==='drop'&&p.text.startsWith('Build needs'))return {status:'rejected',code:'moderation_dropped',note:'',evidence:{}};
   code='shown';evidence={shown:p.text,moderation:'passed'};
  }else throw Error(m.method);
  return {status:'done',code,note:'',evidence};
 };
 const r=await subprocess(f,['--input-type=module','-e',`
  import {AgentSession} from './driver/src/agent-session.mjs';
  const s=await new AgentSession().connect();try{
   await s.events({op:'body.appeared',wait_s:2});const body=s.body();const h=await s.createMindHost(body);
   const pending=h.start({kind:'build',params:{source:{x:1,y:64,z:1},shape:'pillar',origin:{x:2,y:64,z:1},size:{height:1},block:'minecraft:stone'}});
   ${control==='stop'?"await new Promise(r=>setTimeout(r,1600));await s.act('mc.stop',body,{},2);":''}
   console.log(JSON.stringify(await pending));
   await new Promise(r=>setTimeout(r,1100));
  }finally{s.close();}
 `]);
 assert.equal(r.code,0,r.err);const lines=f.frames.filter(m=>m.method==='mc.reply').map(m=>m.params.args.text);
 assert.equal(lines.filter(x=>x.startsWith('Build needs')).length,1);
 assert.equal(lines[0],'Build needs 1 minecraft:stone. Restock the source chest; I will continue.');
 if(control==='stop'){
  assert.equal(f.frames.filter(m=>m.method==='mc.stop').length,1);
  assert.equal(f.frames.filter(m=>m.method==='mc.place').length,0);
  assert.equal(lines.length,1);
 }else{
  assert.equal(views,3);assert.equal(f.frames.filter(m=>m.method==='mc.place').length,1);
  assert.equal(lines.at(-1),'Build complete: 1 / 1 cells verified.');
 }
 assert.equal(new Set(f.frames.map(m=>m.id)).size,f.frames.length);
});

for(const dataClass of ['minor','adult'])for(const durable of [false,true])
test(`native stuck ${dataClass}/${durable?'memory':'direct'} maps only the issued wire task`,async t=>{
 const f=await fixture(t,dataClass);let original;
 f.onFrame=(ws,m)=>{
  if(m.method==='mc.goto'){
   original=m;
   // An unknown ID must not consume the later valid task; duplicate native
   // notifications must not authorize a second Stop or scripted model turn.
   for(const task of ['unknown-wire',m.id,m.id]){
    const stuck=event('mc.stuck',dataClass,++f.seq);stuck.params.data.task=task;
    ws.send(JSON.stringify(stuck));
   }
   return true;
  }
  if(m.method==='mc.stop'){
   ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'stopped',note:'',evidence:{cancelled:original.id}}}));
   // Late physical terminal must not advance the stopped operation.
   ws.send(JSON.stringify({jsonrpc:'2.0',id:original.id,result:{status:'failed',code:'interrupted',note:'',evidence:{}}}));
   return true;
  }
 };
 const r=await subprocess(f,['--input-type=module','-e',`
  import assert from 'node:assert/strict';
  import {AgentSession} from './driver/src/agent-session.mjs';
  const s=await new AgentSession().connect();try{
   await s.events({op:'body.appeared',wait_s:2});let calls=0;
   const h=await s.createMindHost(s.body(),{durable:${durable},${durable?'':'replan:()=>{calls++;return {plan:[]};},'}});
   const out=await h.start({id:'native-stuck',kind:'move-block',params:{from:{x:1,y:64,z:1},to:{x:2,y:64,z:1},block:'minecraft:dirt'}});
   assert.equal(out.status,'${durable?'stopped':'needs-help'}');
   assert.equal(calls,${durable?0:1});
   assert.equal(h.diagnostics().failures.length,1);
   assert.equal(h.diagnostics().failures[0].reason.kind,'mc.stuck');
   assert.equal(h.diagnostics().failures[0].reason.payload.reason,'blocked');
   assert.notEqual(h.diagnostics().failures[0].reason.payload.task,h.diagnostics().failures[0].action.correlation_id);
  }finally{s.close();}
 `]);
 assert.equal(r.code,0,r.err);
 assert.deepEqual(f.frames.map(m=>m.method),durable?['mc.goto','mc.stop']:['mc.goto','mc.stop','mc.reply']);
 if(!durable)assert.equal(f.frames.at(-1).params.args.text,'I cannot safely move that block. Please choose a clear route or placement.');
});

test('native departure revokes speech, away and physical generation until fresh appearance',()=>{
 const c={hello:example('hello.result').result,inbox:[],closed:null,closing:false,violations:[]};
 const a=new TextAuthority(c),body=example('event.body.appeared').params.body;
 a.observe(event('body.appeared','minor',1));
 const generation=a.physical(body).generation,custody=a.context(body).custody;
 const departed=example('body.departed');departed.params.body=body;departed.params.seq=2;
 a.observe(departed);
 assert.equal(a.context(body),null);assert.equal(a.awayContext(body),null);assert.equal(a.physical(body),null);
 const state=event('mc.state','minor',3);state.params.body=body;a.observe(state);
 assert.equal(a.physical(body),null,'late state is not arrival');
 a.observe(event('body.appeared','minor',4));
 assert.notEqual(a.physical(body).generation,generation);assert.notEqual(a.context(body).custody,custody);
});

for(const dataClass of ['minor','adult'])for(const durable of [false,true])
test(`native stuck mining ${dataClass}/${durable?'memory':'direct'} stops its unwrapped in-flight action`,async t=>{
 const f=await fixture(t,dataClass);let original;
 f.respond=m=>{
  if(m.method==='mc.query')return {status:'done',code:'queried',note:'',evidence:m.params.args.what==='inventory'
   ?{what:'inventory',inventory:[]}:{what:'nearest_blocks',blocks:[{pos:{x:1,y:78,z:1},block:'minecraft:dirt'}]}};
  return {status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}};
 };
 f.onFrame=(ws,m)=>{
  if(m.method==='mc.goto'){
   original=m;const stuck=event('mc.stuck',dataClass,++f.seq);stuck.params.data.task=m.id;
   ws.send(JSON.stringify(stuck));return true;
  }
  if(m.method==='mc.stop'){
   ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'stopped',note:'',evidence:{cancelled:original.id}}}));
   ws.send(JSON.stringify({jsonrpc:'2.0',id:original.id,result:{status:'failed',code:'interrupted',note:'',evidence:{}}}));return true;
  }
 };
 const r=await subprocess(f,['--input-type=module','-e',`
  import assert from 'node:assert/strict';
  import {AgentSession} from './driver/src/agent-session.mjs';
  const s=await new AgentSession().connect();try{
   await s.events({op:'body.appeared',wait_s:2});
   const h=await s.createMindHost(s.body(),{durable:${durable},claim:{min:{x:-8,y:60,z:-8},max:{x:15,y:110,z:15}},reach:4});
   const out=await h.start({id:'stuck-mine',kind:'mine',params:{box:{min:{x:1,y:78,z:1},max:{x:1,y:78,z:1}},drops_to:{x:3,y:78,z:1}}});
   assert.equal(out.status,'needs-help');
  }finally{s.close();}
 `]);
 assert.equal(r.code,0,r.err);
 assert.deepEqual(f.frames.map(m=>m.method),['mc.query','mc.query','mc.goto','mc.stop','mc.reply']);
 assert.equal(f.frames.at(-1).params.args.text,'Mining stopped with unconfirmed progress. Can you check the area and held items?');
});

test('native receive observer leaves malformed null to controlled SDK rejection',async t=>{
 const f=await fixture(t,'minor');f.onFrame=(ws,m)=>{ws.send('null');return true;};
 const r=await subprocess(f,['--input-type=module','-e',`
  import assert from 'node:assert/strict';
  import {AgentSession} from './driver/src/agent-session.mjs';
  const s=await new AgentSession().connect();try{
   await s.events({op:'body.appeared',wait_s:2});
   await assert.rejects(s.request('mc.query',s.body(),{what:'inventory'},1),/off-spec/);
  }finally{s.close();}
 `]);assert.equal(r.code,0,r.err);assert.deepEqual(f.frames.map(m=>m.method),['mc.query']);
});
