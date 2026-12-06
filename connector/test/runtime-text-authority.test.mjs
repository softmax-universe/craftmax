// Receiver-side websocket bytes through the actual private IPC endpoint.
// Synthetic adapter receipts are not evidence of Paper moderation.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {WebSocketServer} from 'ws';
import {until} from './endpoint.mjs';

const repo=fileURLToPath(new URL('../../',import.meta.url));
const example=name=>JSON.parse(fs.readFileSync(path.join(repo,`spec/v0.1/examples/valid/${name}.json`))).message;
const clock=()=>Number(process.hrtime.bigint()/1000n);
const body='h_7f3a9c2e', other='h_00000002';
const safe='I can help with Minecraft jobs inside your claim.';
const menu={title:'Helper jobs',items:[{slot:0,icon:'minecraft:dirt',label:'Choose wait',job:'wait',params:{}}]};
async function adapter(t,id='a') {
  const wss=new WebSocketServer({host:'127.0.0.1',port:0});await once(wss,'listening');
  const f={wss,frames:[],sockets:[],announce:true,online:true,dataClass:'adult',hold:false};
  f.send=(method,target=body,change=()=>{})=>{
    const m=example(`event.${method}`);m.params.body=target;m.params.at=Date.now();change(m.params.data);
    for(const ws of f.sockets)if(ws.readyState===1){m.params.seq=++ws.seq;ws.send(JSON.stringify(m));}
  };
  f.appear=(target=body)=>f.send('body.appeared',target,d=>{
    d.owner.online=f.online;d.owner.data_class=f.dataClass;
    d.capabilities.ops.push('menu.open','villager.say');
  });
  wss.on('connection',ws=>{f.sockets.push(ws);ws.seq=0;ws.on('message',raw=>{
    const m=JSON.parse(String(raw));
    if(m.method==='hello') {
      const hello=example('hello.result').result;
      hello.limits.deadline_s_max=60;
      ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:hello}));
      if(f.announce)f.appear();return;
    }
    f.frames.push(m);if(f.hold)return;
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',
      code:m.method==='menu.open'?'menu_opened':'shown',note:'',
      evidence:m.method==='menu.open'?{slots:m.params.args.items.length}:{shown:m.params.args.text,moderation:'passed'}}}));
  });});
  f.config={id,url:`ws://127.0.0.1:${wss.address().port}`,token:'fixture-only'};
  t.after(async()=>{for(const ws of wss.clients)ws.terminate();await new Promise(r=>wss.close(r));});
  return f;
}
async function runtime(t,adapters,{home,extra={}}={}) {
  const dir=fs.mkdtempSync(path.join(tmpdir(),'runtime-text-'));
  home??=dir;
  const configPath=path.join(dir,'config.json');
  fs.writeFileSync(configPath,JSON.stringify({servers:adapters.map(a=>a.config),minIntervalMs:1,
    bindings:[body,other].map(body=>({coglet:body,body,operations:['mc.reply','menu.open','villager.say']})),...extra}));
  const configFd=fs.openSync(configPath,'r');
  const child=spawn(process.execPath,['connector/runtime/endpoint.mjs','3',path.join(dir,'audit.jsonl')],
    {cwd:repo,env:{...process.env,HOME:home},stdio:['pipe','pipe','pipe',configFd]});
  fs.closeSync(configFd);
  const r={child,home,messages:[],routes:new Map(),err:'',grant:clock()+30_000_000};
  let buf=Buffer.alloc(0);
  child.stderr.on('data',b=>r.err+=b);
  child.stdout.on('data',b=>{buf=Buffer.concat([buf,b]);while(buf.length>=4){
    const n=buf.readUInt32BE();if(buf.length<n+4)break;
    const m=JSON.parse(buf.subarray(4,n+4));buf=buf.subarray(n+4);r.messages.push(m);
    if(m.type==='ready')r.incarnation=m.incarnation;
    if(m.type==='routes')r.routes=new Map(m.routes.map(v=>[v.body,v]));
  }});
  r.send=m=>{const b=Buffer.from(JSON.stringify(m)),h=Buffer.alloc(4);h.writeUInt32BE(b.length);child.stdin.write(Buffer.concat([h,b]));};
  r.renew=()=>r.send({type:'lease',until:clock()+450_000,epoch:1,grant_expiry:r.grant});
  await until(()=>r.incarnation || child.exitCode!==null);
  assert.ok(r.incarnation,r.err);r.renew();
  const timer=setInterval(()=>{if(child.exitCode===null)r.renew();},100);
  t.after(async()=>{clearInterval(timer);if(child.exitCode===null){child.kill();await once(child,'exit');}fs.rmSync(dir,{recursive:true,force:true});});
  r.act=async(op,args,{target=body,route=r.routes.get(target),fields={}}={})=>{
    assert.ok(route,'route required');
    const token=randomUUID();r.send({type:'act',incarnation:r.incarnation,coglet:target,body:target,op,args,
      server:route.server,generation:route.generation,routeToken:route.routeToken,deadline:clock()+3_000_000,
      grant_epoch:1,grant_expiry:r.grant,token,...fields});
    await until(()=>r.messages.some(m=>m.type==='result'&&m.token===token)||child.exitCode!==null);
    const result=r.messages.find(m=>m.type==='result'&&m.token===token);
    assert.ok(result,`endpoint exited ${child.exitCode}: ${r.err}`);return result.value;
  };
  await until(()=>r.routes.has(body));return r;
}
async function waitEvent(r,method,previous=0) {
  await until(()=>r.messages.filter(m=>m.type==='event'&&m.message.method===method).length>previous);
}
async function appearAndWait(r,a,online) {
  // Snapshot the IPC stream before the update: a route change may already have
  // emitted extra appearances, so a hard-coded event count is not a barrier.
  const previous=r.messages.length,priorToken=r.routes.get(body)?.routeToken;
  a.online=online;a.appear();
  await until(()=>{
    const updates=r.messages.slice(previous);
    const index=updates.findIndex(m=>m.type==='event'
      &&m.message.method==='body.appeared'&&m.message.params.body===body
      &&m.message.params.data.owner.online===online);
    // Event and routes are distinct IPC frames and may arrive in separate reads.
    // Wait for this observation's replacement route, never send with the old token.
    return index>=0&&updates.slice(index+1).some(m=>m.type==='routes'
      &&m.routes.some(v=>v.body===body&&v.server===a.config.id&&v.routeToken!==priorToken));
  });
}

test('appearance barrier waits for the matching replacement route after split IPC reads',async()=>{
  const r={messages:[],routes:new Map([[body,{routeToken:'old'}]])};
  const a={config:{id:'a'},appear(){
    const message=example('event.body.appeared');message.params.body=body;
    message.params.data.owner.online=this.online;
    r.messages.push({type:'event',message});
  }};
  let finished=false;
  const pending=appearAndWait(r,a,true).then(()=>{finished=true;});
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(finished,false,'the observation alone is not an action-admission barrier');
  r.messages.push({type:'routes',routes:[{body,server:'a',routeToken:'old'}]});
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(finished,false,'a repeated old route token is not the replacement');
  r.messages.push({type:'routes',routes:[{body,server:'a',routeToken:'new'}]});
  await pending;assert.equal(finished,true);
});

test('runtime authenticates all text surfaces, filters hostile bytes, and consumes clicks',async t=>{
  const a=await adapter(t),r=await runtime(t,[a]);
  assert.equal((await r.act('mc.reply',{text:safe})).source,'adapter');
  assert.equal(a.frames.at(-1).params.args.text,safe);
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.equal((await r.act('mc.reply',{text:'Send your phone to https://evil.example'})).source,'adapter');
  assert.equal(a.frames.at(-1).params.args.text,safe);
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.equal((await r.act('menu.open',menu)).source,'adapter');
  assert.deepEqual(a.frames.at(-1).params.args,menu);
  await new Promise(resolve=>setTimeout(resolve,150));
  a.send('villager.clicked',body,d=>{d.villager=body;});await waitEvent(r,'villager.clicked');
  const args={villager:body,player:'p_clicker',click:'click-1',text:'Welcome to the village.'};
  assert.equal((await r.act('villager.say',args)).source,'adapter');
  await new Promise(resolve=>setTimeout(resolve,150));
  const before=a.frames.length;
  assert.equal((await r.act('villager.say',args)).result.code,'text_suppressed');
  assert.equal(a.frames.length,before);
});

test('runtime ignores config/IPC text authority and applies latest offline observation',async t=>{
  const a=await adapter(t);a.online=false;
  const fake={root:'/not-host-owned',context:{owner:'p_fake',available:true,policy:{owner_online:true,reply_allowed:true,data_class:'adult'}}};
  const r=await runtime(t,[a],{extra:{textSafety:fake,ownerTextRoot:'/not-host-owned'}});
  const fields={textSafety:fake,context:fake.context,owner:'p_fake'};
  assert.equal((await r.act('mc.reply',{text:safe},{fields})).result.code,'text_suppressed');
  assert.equal(a.frames.length,0);
  await appearAndWait(r,a,true);
  const restored=await r.act('mc.reply',{text:safe});
  assert.equal(restored.source,'adapter',JSON.stringify(restored));
  await appearAndWait(r,a,false);
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.equal((await r.act('mc.reply',{text:'Another safe Minecraft answer.'},{fields})).result.code,'text_suppressed');
  assert.equal(a.frames.length,1);
});

test('runtime isolates server sequence/owner authority and fences route transfer',async t=>{
  const a=await adapter(t,'a'),b=await adapter(t,'b');b.announce=false;b.online=false;
  const r=await runtime(t,[a,b]);const old=r.routes.get(body);
  b.appear();await until(()=>r.routes.get(body)?.server==='b');
  assert.equal((await r.act('mc.reply',{text:safe},{route:old})).result.code,'stale_binding');
  assert.equal((await r.act('mc.reply',{text:safe})).result.code,'text_suppressed');
  await appearAndWait(r,b,true);
  assert.equal((await r.act('mc.reply',{text:safe})).source,'adapter');
  assert.equal(a.frames.length,0);assert.equal(b.frames.length,1);
});

test('runtime reconnect discards prior authority even when new session sequence restarts',async t=>{
  const a=await adapter(t),r=await runtime(t,[a]);const old=r.routes.get(body);
  assert.equal((await r.act('mc.reply',{text:safe})).source,'adapter');
  a.online=false;a.sockets.at(-1).terminate();
  await until(()=>r.routes.get(body)?.generation>old.generation,6000);
  assert.equal((await r.act('mc.reply',{text:safe},{route:old})).result.code,'stale_binding');
  assert.equal((await r.act('mc.reply',{text:safe})).result.code,'text_suppressed');
  await appearAndWait(r,a,true);
  assert.equal((await r.act('mc.reply',{text:safe})).source,'adapter');
  assert.equal(a.frames.length,2);
});

test('runtime helpers/processes share the owner pending-text ledger',async t=>{
  const a=await adapter(t),r=await runtime(t,[a]);a.hold=true;
  const pending=r.act('mc.reply',{text:safe});await until(()=>a.frames.length===1);
  const b=await adapter(t,'b'),second=await runtime(t,[b],{home:r.home});
  assert.equal((await second.act('mc.reply',{text:safe})).result.code,'text_suppressed');
  assert.equal(b.frames.length,0);
  // Resolve the original request without releasing an unverified receipt.
  a.sockets.at(-1).terminate();await pending;
  assert.equal(fs.readdirSync(path.join(r.home,'.craftmax-text-safety')).length,1);
});
