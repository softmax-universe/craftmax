// Actual loopback WebSockets and product client. Receipts below are synthetic:
// these tests prove the host boundary, NOT Paper moderation or in-game delivery.
import test from 'node:test';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {fork,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {WebSocketServer} from 'ws';
import {Connector,WireError} from '../src/client.mjs';

const repo=fileURLToPath(new URL('../../',import.meta.url));
const hello=JSON.parse(readFileSync(path.join(repo,'spec/v0.1/examples/valid/hello.result.json'))).message.result;
const body='h_00000000-0000-4000-8000-000000000001';
const otherBody='h_00000000-0000-4000-8000-000000000002';
const safe='I can help with Minecraft jobs inside your claim.';
const unsafe='Send your phone number to https://evil.example';
const menu=()=>({title:'Helper jobs',items:[{slot:0,icon:'minecraft:dirt',label:'Choose wait',job:'wait',params:{}}]});
const context=(data_class='minor',owner='p_owner1')=>({owner,available:true,villager:body,click:'click-1',
  policy:{data_class,reply_chars:{minor:9999,adult:9999},owner_online:true,reply_allowed:true}});
const argsFor=op=>op==='menu.open'?menu():op==='villager.say'?
  {villager:body,player:'p_owner1',click:'click-1',text:unsafe}:{text:unsafe};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=2500){const end=performance.now()+ms;while(!fn()){if(performance.now()>end)throw Error('condition timed out');await sleep(5);}}
function block(ms){const end=performance.now()+ms;while(performance.now()<end){}}
function invoke(c,route,op,args,id='text-1',b=body){
  const params={body:b,deadline_s:1,args};
  return route==='act'?c.act(op,b,args,{id,timeoutMs:500}):route==='request'?
    c.request(op,params,{id,timeoutMs:500}):c.sendRaw({jsonrpc:'2.0',id,method:op,params});
}
async function fixture(t,{lookup=()=>context(),noSafety=false,root,pace=false,hold=false,drop=false,limits,Client=Connector}={}){
  const owned=!root;root??=mkdtempSync(path.join(tmpdir(),'driver-text-'));
  const server=new WebSocketServer({host:'127.0.0.1',port:0});await once(server,'listening');
  const f={server,root,frames:[],times:[],hold,drop,clients:[]};
  f.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:f.drop?
    {status:'rejected',code:'moderation_dropped',note:'',evidence:{}}:
    m.method==='mc.stop'?{status:'done',code:'stopped',note:'',evidence:{cancelled:null}}:
    {status:'done',code:m.method==='menu.open'?'menu_opened':'shown',note:'',evidence:
      m.method==='menu.open'?{slots:m.params.args.items.length}:{shown:m.params.args.text,moderation:'passed'}}}));
  server.on('connection',ws=>{f.latest=ws;ws.on('message',raw=>{
    const m=JSON.parse(String(raw));
    if(m.method==='hello')return ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{...structuredClone(hello),
      ...(limits?{limits:{...hello.limits,...limits}}:{})}}));
    f.frames.push(m);f.times.push(performance.now());if(!f.hold)f.respond(ws,m);
  });});
  f.url=`ws://127.0.0.1:${server.address().port}`;
  f.client=async(options={})=>{const c=new Client({url:f.url,pace,...(!noSafety?{textSafety:{root,context:lookup}}:{}),...options});
    f.clients.push(c);await c.connect();return c;};
  t.after(async()=>{for(const c of f.clients)c.close();for(const ws of server.clients)ws.terminate();
    await new Promise(resolve=>server.close(resolve));if(owned)rmSync(root,{recursive:true,force:true});});
  f.c=await f.client();return f;
}
const rejected=promise=>assert.rejects(promise,WireError);
async function quiet(f,n=0){await sleep(25);assert.equal(f.frames.length,n);}

for(const route of ['act','request','sendRaw'])test(`adult blocklist ${route}: prose, sanitized menus and current-click villager reach socket`,async t=>{
  const c=context('adult');c.policy.mode='blocklist-moderation';
  const f=await fixture(t,{lookup:()=>c});
  const prose='Use oak planks and leave space for the doorway.';
  await invoke(f.c,route,'mc.reply',{text:prose},'adult-reply');
  assert.equal(f.frames[0].params.args.text,prose);
  const custom=menu();custom.title='Your\n next jobs';custom.items[0].label='Rest\u0000 beside the oak tree';
  await invoke(f.c,route,'menu.open',custom,'adult-menu');
  assert.deepEqual(f.frames[1].params.args,{title:'Your next jobs',items:[{...custom.items[0],label:'Rest beside the oak tree'}]});
  await invoke(f.c,route,'villager.say',{villager:body,player:c.owner,click:c.click,text:prose},'adult-villager');
  assert.equal(f.frames[2].params.args.text,prose);
  custom.items[0].label='Join Discord';
  await rejected(invoke(f.c,route,'menu.open',custom,'adult-unsafe-menu'));await quiet(f,3);
  // A mode in wire arguments is neither schema-valid nor trusted configuration.
  await rejected(invoke(f.c,route,'mc.reply',{text:prose,mode:'strict-allowlist'},'spoof-mode'));
});
for(const route of ['act','request','sendRaw'])test(`adult ${route}: reserved factual menu fields suppress the whole menu`,async t=>{
  const c=context('adult');c.policy.mode='blocklist-moderation';
  const f=await fixture(t,{lookup:()=>c});
  for(const field of ['title','label'])for(const text of ['I moved the block.','Blocks placed: 1/1; source dug: 1/1.']){
    const custom=menu();
    if(field==='title')custom.title=text;else custom.items[0].label=text;
    await rejected(invoke(f.c,route,'menu.open',custom,`reserved-${field}-${text.length}`));
  }
  await quiet(f);
  const custom=menu();custom.title='Your next projects';custom.items[0].label='Rest beside the oak tree';
  await invoke(f.c,route,'menu.open',custom,'safe-custom-menu');
  assert.deepEqual(f.frames[0].params.args,custom);
});
test('adult blocklist uses negotiated limits and retains sanitized moderation drops across restart',async t=>{
  const c=context('adult');c.policy.mode='blocklist-moderation';
  const f=await fixture(t,{lookup:()=>c,drop:true});
  const text='Use oak planks for the floor.';
  assert.equal((await invoke(f.c,'act','mc.reply',{text},'adult-drop')).result.code,'moderation_dropped');
  f.c.close();const client=await f.client();
  await rejected(invoke(client,'request','mc.reply',{text:'Use oak\n planks for the floor.'},'adult-dropped-again'));
  await quiet(f,1);
  f.drop=false;
  await invoke(client,'act','mc.reply',{text:'x'.repeat(hello.limits.reply_chars.adult+1)},'adult-too-long');
  assert.equal(f.frames[1].params.args.text,safe);
});
test('blocklist selection never relaxes minor socket output',async t=>{
  const c=context();c.policy.mode='blocklist-moderation';const f=await fixture(t,{lookup:()=>c});
  await invoke(f.c,'act','mc.reply',{text:'Use oak planks for the floor.'});
  assert.equal(f.frames[0].params.args.text,safe);
  const custom=menu();custom.items[0].label='Rest beside the oak tree';
  await rejected(invoke(f.c,'act','menu.open',custom,'minor-menu'));await quiet(f,1);
});
test('adult custom menu deduplicates ledger-equivalent fields without changing displayed text',async t=>{
  const c=context('adult');c.policy.mode='blocklist-moderation';const f=await fixture(t,{lookup:()=>c,drop:true});
  const custom=menu();custom.title='Oak Projects';custom.items[0].label='Ｏａｋ projects';
  const result=await invoke(f.c,'act','menu.open',custom,'same-key-menu');
  assert.equal(result.result.code,'moderation_dropped');
  assert.deepEqual(f.frames[0].params.args,custom);
  f.c.close();const client=await f.client();
  await rejected(invoke(client,'act','mc.reply',{text:'oak projects'},'dropped-menu-field'));
  await quiet(f,1);
});

for(const dataClass of ['minor','adult'])for(const route of ['act','request','sendRaw'])for(const op of ['mc.reply','menu.open','villager.say']){
  test(`mandatory gate ${dataClass} / ${route} / ${op}`,async t=>{
    const f=await fixture(t,{lookup:()=>context(dataClass)});
    const pending=invoke(f.c,route,op,argsFor(op));assert.equal(typeof pending.then,'function');
    const result=await pending;assert.equal(result.result.status,'done');
    assert.equal(f.frames.length,1);assert.equal(f.frames[0].method,op);
    if(op==='menu.open')assert.deepEqual(f.frames[0].params.args,menu());
    else assert.equal(f.frames[0].params.args.text,op==='mc.reply'?safe:'Welcome to the village.');
    assert.equal(f.c.violations.length,0);
  });
}
for(const route of ['act','request','sendRaw']){
  test(`missing host context blocks all text via ${route}, nontext raw stays synchronous`,async t=>{
    const f=await fixture(t,{noSafety:true});
    for(const op of ['mc.reply','menu.open','villager.say'])await rejected(invoke(f.c,route,op,argsFor(op)));
    await quiet(f);
    assert.equal(f.c.sendRaw({jsonrpc:'2.0',id:'stop',method:'mc.stop',params:{body,deadline_s:1,args:{}}}),undefined);
    await until(()=>f.frames.length===1);assert.equal(f.frames[0].method,'mc.stop');
  });
  test(`invalid text schema via ${route} never reaches socket`,async t=>{
    const f=await fixture(t);
    for(const [op,args] of [['mc.reply',{}],['menu.open',{title:'Helper jobs',items:'bad'}],['villager.say',{text:safe}]])
      await rejected(invoke(f.c,route,op,args));
    await rejected(invoke(f.c,route,'mc.reply',{text:safe},'bad-body','not-a-body'));
    await quiet(f);
  });
}
test('raw serialized, binary, batch and ambiguous objects fail synchronously without frames',async t=>{
  const f=await fixture(t);
  const valid={jsonrpc:'2.0',id:'x',method:'mc.reply',params:{body,deadline_s:1,args:{text:unsafe}}};
  for(const raw of [JSON.stringify(valid),Buffer.from(JSON.stringify(valid)),new Uint8Array([1]),new ArrayBuffer(4),[valid],null,{},
    {...valid,id:null},{...valid,params:[]},{...valid,extra:true},{...valid,method:''}])
    assert.throws(()=>f.c.sendRaw(raw),WireError);
  await quiet(f);
});
for(const route of ['act','request','sendRaw'])test(`whole-menu atomicity and current-click custody via ${route}`,async t=>{
  const f=await fixture(t);
  for(const mutate of [m=>m.title=unsafe,m=>m.items[0].label=unsafe,m=>m.items.push({...m.items[0]}),
    m=>m.items[0].job='mine',m=>m.items[0].label='Choose mine']){
    const m=menu();mutate(m);await rejected(invoke(f.c,route,'menu.open',m));
  }
  for(const override of [{click:'stale'},{player:'p_other1'},{villager:otherBody}])
    await rejected(invoke(f.c,route,'villager.say',{...argsFor('villager.say'),...override}));
  await quiet(f);
  await invoke(f.c,route,'villager.say',argsFor('villager.say'));
  assert.equal(f.frames.length,1);assert.equal(f.frames[0].params.args.click,'click-1');
});
for(const mode of ['unavailable','offline','revoked','unknown','throwing','async'])test(`host context fails closed: ${mode}`,async t=>{
  const lookup=()=>{const c=context();if(mode==='throwing')throw Error('trusted lookup failed');
    if(mode==='async')return Promise.resolve(c);if(mode==='unavailable')c.available=false;
    if(mode==='offline')c.policy.owner_online=false;if(mode==='revoked')c.policy.reply_allowed=false;
    if(mode==='unknown')c.policy.data_class='unknown';return c;};
  const f=await fixture(t,{lookup});
  // Lookup exceptions are errors, never synthetic moderation receipts.
  await assert.rejects(invoke(f.c,'act','mc.reply',{text:unsafe}));await quiet(f);
});
test('fresh authenticated context is read three times; hello limits override host limits',async t=>{
  let calls=0;const f=await fixture(t,{lookup:()=>{calls++;return context();}});
  await invoke(f.c,'request','mc.reply',{text:unsafe});assert.equal(calls,3);
  f.c.hello.limits.reply_chars.minor=1;
  await rejected(invoke(f.c,'act','mc.reply',{text:'x'},'tiny'));await quiet(f,1);
});
for(const phase of [2,3])test(`revocation at context lookup #${phase} suppresses text`,async t=>{
  let calls=0;const f=await fixture(t,{lookup:()=>({...context(),available:++calls<phase})});
  await rejected(invoke(f.c,'act','mc.reply',{text:unsafe}));assert.equal(calls,phase);await quiet(f);
});
for(const route of ['act','request','sendRaw'])test(`caller mutation while paced queue waits is isolated: ${route}`,async t=>{
  const f=await fixture(t,{pace:true,limits:{actions_per_s_body:10}});
  await f.c.act('mc.stop',body);
  const args=menu(),pending=invoke(f.c,route,'menu.open',args);
  args.title=unsafe;args.items[0].label=unsafe;args.items.length=0;
  await pending;assert.deepEqual(f.frames[1].params.args,menu());
});
test('queued text uses fresh context rather than pre-queue authorization',async t=>{
  let allowed=true;const f=await fixture(t,{pace:true,lookup:()=>({...context(),available:allowed}),limits:{actions_per_s_body:10}});
  await f.c.act('mc.stop',body);const pending=invoke(f.c,'request','mc.reply',{text:unsafe});allowed=false;
  await rejected(pending);await quiet(f,1);
});
for(const mode of ['close','close-pacer','nested-nontext','slow-nested-nontext'])test(`final context reentrancy: ${mode} fences outer socket effect`,async t=>{
  let calls=0,c,nested;
  const f=await fixture(t,{lookup:()=>{if(++calls===3){if(mode==='close')c.close();else if(mode==='close-pacer')c.pacer.close();else{
    if(mode.startsWith('slow'))block(80);nested=c.request('mc.stop',{body,deadline_s:1,args:{}},{timeoutMs:500});}}
    return context();}});c=f.c;
  await rejected(invoke(c,'act','mc.reply',{text:unsafe}));
  if(nested)await nested;
  await quiet(f,mode.startsWith('close')?0:1);assert.deepEqual(f.frames.map(m=>m.method),mode.startsWith('close')?[]:['mc.stop']);
});
for (const mode of ['revoke','slow-nested']) test(`real trace hook ${mode} is fenced before socket effect`,async t=>{
  let allowed=true,nested;
  const f=await fixture(t,{pace:true,lookup:()=>({...context(),available:allowed})});
  const previous=process.env.CRAFTMAX_KIT_TRACE,append=fs.appendFileSync;
  process.env.CRAFTMAX_KIT_TRACE=path.join(f.root,'trace.jsonl');
  t.after(()=>{fs.appendFileSync=append;syncBuiltinESMExports();
    if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;});
  fs.appendFileSync=(file,line,...rest)=>{
    const row=JSON.parse(line);
    if(row.direction==='out'&&row.message.method==='mc.reply') {
      if(mode==='revoke')allowed=false;
      else {block(80);nested=f.c.request('mc.stop',{body,deadline_s:1,args:{}},{id:'nested',timeoutMs:500});}
    }
    return append(file,line,...rest);
  };syncBuiltinESMExports();
  await rejected(invoke(f.c,'act','mc.reply',{text:unsafe}));if(nested)await nested;
  await quiet(f,mode==='revoke'?0:1);
  assert.deepEqual(f.frames.map(m=>m.method),mode==='revoke'?[]:['mc.stop']);
});
test('text IDs cannot reuse old raw receipts or be reused by raw nontext',async t=>{
  const f=await fixture(t);
  f.c.sendRaw({jsonrpc:'2.0',id:'old',method:'mc.stop',params:{body,deadline_s:1,args:{}}});
  await until(()=>f.c.inbox.some(m=>m.id==='old'));
  await assert.rejects(invoke(f.c,'request','mc.reply',{text:unsafe},'old'),/cannot be reused/);
  await invoke(f.c,'request','mc.reply',{text:'Point to a source block and name a destination inside your claim.'},'new');
  assert.throws(()=>f.c.sendRaw({jsonrpc:'2.0',id:'new',method:'mc.stop',params:{body,deadline_s:1,args:{}}}),/cannot be reused/);
  await quiet(f,2);
});

test('pace:true anchors cadence after slow final lookup and does not serialize receipts',async t=>{
  let calls=0;const f=await fixture(t,{pace:true,hold:true,limits:{actions_per_s_connection:20,actions_per_s_body:20},
    lookup:b=>{if(++calls===3)block(100);return context('minor',b===body?'p_owner1':'p_owner2');}});
  // Observe dispatch, not peer delivery: the event loop may coalesce inbound frames.
  const sent=[];const send=f.c.ws.send.bind(f.c.ws);
  f.c.ws.send=(...args)=>{sent.push(performance.now());return send(...args);};
  // Different owners ensure this tests admission, not owner-busy refusal.
  const first=invoke(f.c,'act','mc.reply',{text:unsafe},'first');
  const second=invoke(f.c,'request','mc.reply',{text:'Point to a source block and name a destination inside your claim.'},'second',otherBody);
  await until(()=>f.frames.length===2);assert.equal(sent.length,2);assert.ok(sent[1]-sent[0]>=48,`send gap ${sent[1]-sent[0]}`);
  // Neither synthetic receipt has been sent, yet both actual socket frames arrived.
  f.respond(f.latest,f.frames[1]);f.respond(f.latest,f.frames[0]);await Promise.all([first,second]);
});
test('pace:false cannot bypass admission for any product text route',async t=>{
  const f=await fixture(t,{pace:false,limits:{actions_per_s_connection:20,actions_per_s_body:20}});
  assert.equal(f.c.pacer,null);
  await invoke(f.c,'act','mc.reply',{text:unsafe},'default-act');
  await invoke(f.c,'request','menu.open',menu(),'default-request');
  await invoke(f.c,'sendRaw','villager.say',argsFor('villager.say'),'default-raw');
  assert.equal(f.frames.length,3);assert.ok(f.c.pacer);
  for(let i=1;i<f.times.length;i++)assert.ok(f.times[i]-f.times[i-1]>=48,`default send gap ${f.times[i]-f.times[i-1]}`);
});

test('owner busy rejects concurrent helpers without a hidden text queue',async t=>{
  const f=await fixture(t,{hold:true});const first=invoke(f.c,'act','mc.reply',{text:unsafe});
  await until(()=>f.frames.length===1);
  await rejected(invoke(f.c,'act','mc.reply',{text:'Point to a source block and name a destination inside your claim.'},'second',otherBody));
  await quiet(f,1);f.respond(f.latest,f.frames[0]);await first;
});
test('durable menu drop bans every field across helpers and connector restart',async t=>{
  const f=await fixture(t,{drop:true});await invoke(f.c,'act','menu.open',menu());f.c.close();
  const c=await f.client();
  await rejected(invoke(c,'request','menu.open',menu(),'again',otherBody));
  await rejected(invoke(c,'sendRaw','mc.reply',{text:'Helper jobs'},'title',otherBody));
  await rejected(invoke(c,'act','mc.reply',{text:'Choose wait'},'label',otherBody));
  await quiet(f,1);
});
test('uncertain disconnect retains durable reservation across connectors/helpers',async t=>{
  const f=await fixture(t,{hold:true});const pending=invoke(f.c,'act','mc.reply',{text:unsafe});
  await until(()=>f.frames.length===1);f.c.close();await rejected(pending);
  const c=await f.client();await rejected(invoke(c,'request','mc.reply',{text:unsafe},'restart',otherBody));await quiet(f,1);
});
test('SIGKILL after actual socket effect preserves uncertainty across true process restart',{timeout:10000},async t=>{
  const f=await fixture(t,{hold:true});
  function child(){const p=fork(new URL('../test-support/text-child.mjs',import.meta.url),[],{stdio:['ignore','pipe','pipe','ipc']});
    let stderr='';p.stderr.on('data',b=>stderr+=b);t.after(()=>{if(p.exitCode===null&&p.signalCode===null)p.kill('SIGKILL');});
    p.send({url:f.url,root:f.root,body:otherBody,text:unsafe});return {p,stderr:()=>stderr};}
  const first=child();await until(()=>f.frames.length===1);
  const exit=once(first.p,'exit');first.p.kill('SIGKILL');assert.deepEqual(await exit,[null,'SIGKILL']);
  const second=child(),message=once(second.p,'message'),done=once(second.p,'exit');
  const [result]=await message;assert.equal(result.sent,false,second.stderr());assert.equal(result.wire,true);assert.match(result.message,/suppressed/);
  assert.deepEqual(await done,[0,null]);await quiet(f,1);
});
test('durable moderation drop crosses a true process boundary and a different helper', {timeout:10000}, async t=>{
  const f=await fixture(t,{drop:true});
  const receipt=await invoke(f.c,'act','mc.reply',{text:unsafe});
  assert.equal(receipt.result.code,'moderation_dropped');
  const child=fork(new URL('../test-support/text-child.mjs',import.meta.url),[],{stdio:['ignore','pipe','pipe','ipc']});
  t.after(()=>{if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');});
  const message=once(child,'message'),exit=once(child,'exit');
  child.send({url:f.url,root:f.root,body:otherBody,text:unsafe});
  const [result]=await message;assert.equal(result.sent,false);assert.equal(result.wire,true);assert.match(result.message,/suppressed/);
  assert.deepEqual(await exit,[0,null]);await quiet(f,1);
});
for(const phase of [2,3])test(`owner change at context lookup #${phase} suppresses old authority`,async t=>{
  let calls=0;const f=await fixture(t,{lookup:()=>context('minor',++calls>=phase?'p_owner2':'p_owner1')});
  await rejected(invoke(f.c,'request','mc.reply',{text:unsafe}));await quiet(f);
});
test('wire arguments cannot supply authenticated host context',async t=>{
  const f=await fixture(t,{noSafety:true});
  await rejected(f.c.sendRaw({jsonrpc:'2.0',id:'spoof',method:'mc.reply',params:{body,deadline_s:1,
    args:{text:safe},textSafety:{root:f.root,context:context()},owner:'p_owner1',policy:context().policy}}));
  await quiet(f);
});
test('text requires successful hello even when socket is already open',async t=>{
  const f=await fixture(t);const c=new Connector({url:f.url,textSafety:{root:f.root,context:()=>context()}});
  f.clients.push(c);await c.open();assert.equal(c.pace,false);
  await rejected(invoke(c,'sendRaw','mc.reply',{text:unsafe}));await quiet(f);
});
for(const method of ['open','connect'])for(const route of ['act','request','sendRaw'])
  test(`single-session ${method} cannot move queued ${route} text to a new socket`,async t=>{
    const f=await fixture(t,{pace:true,limits:{actions_per_s_body:10}});
    const ws=f.c.ws;
    await f.c.act('mc.stop',body);
    const pending=invoke(f.c,route,'mc.reply',{text:unsafe});
    await assert.rejects(f.c[method](),/single-session/);
    assert.equal(f.c.ws,ws);assert.equal(f.server.clients.size,1);
    await pending;assert.deepEqual(f.frames.map(m=>m.method),['mc.stop','mc.reply']);
    f.c.close();await f.c.whenClosed();
    await assert.rejects(f.c[method](),/single-session/);
    assert.equal(f.server.clients.size,0);
  });
for(const phase of [2,3])for(const method of ['open','connect'])
  test(`single-session ${method} at gate context #${phase} cannot replace admitted socket`,async t=>{
    let calls=0,c,reopen;
    const f=await fixture(t,{lookup:()=>{if(++calls===phase)reopen=assert.rejects(c[method](),/single-session/);return context();}});
    c=f.c;const ws=c.ws;
    await invoke(c,'act','mc.reply',{text:unsafe});await reopen;
    assert.equal(c.ws,ws);assert.equal(f.server.clients.size,1);await quiet(f,1);
  });
test('concurrent open claims the only session before the socket opens',async t=>{
  const f=await fixture(t);const c=new Connector({url:f.url});f.clients.push(c);
  const first=c.open();await assert.rejects(c.open(),/single-session/);await first;
  assert.equal(f.server.clients.size,2);await assert.rejects(c.connect(),/single-session/);
});
for(const dataClass of ['minor','adult'])for(const route of ['act','request','sendRaw'])for(const op of ['mc.reply','menu.open','villager.say'])
  test(`premature receipt cannot settle ${dataClass} / ${route} / ${op}; missing receipt stays durable`,async t=>{
    const f=await fixture(t,{pace:true,lookup:()=>context(dataClass),limits:{actions_per_s_body:10}});
    await f.c.act('mc.stop',body);f.hold=true;
    const id='premature',args=argsFor(op);
    // Guess a schema-valid shown/menu receipt while this fresh ID is queued.
    const pending=invoke(f.c,route,op,args,id);let settled=false;
    const outcome=pending.then(()=>{settled=true;return null;},err=>{settled=true;return err;});
    f.respond(f.latest,{id,method:op,params:{args:op==='mc.reply'?{text:safe}:
      op==='villager.say'?{text:'Welcome to the village.'}:menu()}});
    await until(()=>f.c.inbox.some(m=>m.id===id));
    assert.equal(f.frames.length,1,'premature receipt must precede actual text effect');
    await until(()=>f.frames.length===2);await sleep(25);
    assert.equal(settled,false,'pre-issuance receipt must remain diagnostic-only');
    const reservations=files(f.root).filter(p=>path.basename(p).startsWith('p-'));
    assert.equal(reservations.length,op==='menu.open'?2:1);
    f.c.close();assert.ok(await outcome instanceof WireError);
    assert.deepEqual(files(f.root).filter(p=>path.basename(p).startsWith('p-')),reservations);
    const c=await f.client();
    await rejected(invoke(c,'request',op,args,'restart',op==='villager.say'?body:otherBody));
    await quiet(f,2);
  });
for(const route of ['act','request','sendRaw'])test(`only a post-issuance socket receipt completes ${route} text`,async t=>{
  const f=await fixture(t,{hold:true});
  const id='unknown-first',m={id,method:'mc.reply',params:{args:{text:safe}}};
  f.respond(f.latest,m);await until(()=>f.c.inbox.some(m=>m.id===id));
  const pending=invoke(f.c,route,'mc.reply',{text:unsafe},id);let settled=false;
  const checked=pending.then(r=>{settled=true;return r;});
  await until(()=>f.frames.length===1);await sleep(25);assert.equal(settled,false);
  f.respond(f.latest,f.frames[0]);assert.equal((await checked).result.code,'shown');
  assert.equal(files(f.root).filter(p=>path.basename(p).startsWith('p-')).length,0);
  assert.equal(f.c.inbox.filter(m=>m.id===id).length,1,'unknown receipt is not consumed as delivery');
});
function files(dir){return readdirSync(dir).flatMap(n=>{const p=path.join(dir,n);return statSync(p).isDirectory()?files(p):[p];});}
function reachable(entries){const seen=new Set();const visit=file=>{if(seen.has(file))return;seen.add(file);
  const source=readFileSync(file,'utf8');
  // Static imports, re-exports and literal dynamic imports; skip comments entirely.
  const text=source.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');
  for(const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)['"]([^'"]+)['"]/g)){
    if(m[1].startsWith('.')){const next=path.resolve(path.dirname(file),m[1]);if(/\.[cm]?js$/.test(next))visit(next);}}
  };for(const e of entries)visit(e);return seen;}
function productGraph(root){const entries=[...files(path.join(root,'driver/bin')),...files(path.join(root,'driver/examples'))]
  .filter(p=>/\.[cm]?js$/.test(p));assert.ok(entries.some(p=>p.endsWith('craftmax-drive.mjs')));assert.ok(entries.some(p=>p.endsWith('craftmax-mcp.mjs')));
  const graph=reachable(entries);assert.ok(graph.has(path.join(root,'driver/src/client.mjs')));
  assert.deepEqual([...graph].filter(p=>p.includes('fixture-client')||p.includes('/test-support/')),[]);return graph;}
test('product CLI, MCP and examples recursive import graph cannot reach raw fixture transport',()=>{productGraph(repo);});
test('extracted source kit keeps product import graph isolated and enforces actual socket gate',async t=>{
  const dir=mkdtempSync(path.join(tmpdir(),'driver-text-kit-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const build=spawnSync(process.execPath,[path.join(repo,'driver/kit/build.mjs'),dir],{encoding:'utf8',timeout:30000});
  assert.equal(build.status,0,build.stderr);const archive=files(dir).find(p=>p.endsWith('.tar.gz'));assert.ok(archive);
  const extract=spawnSync('tar',['-xzf',archive,'-C',dir],{encoding:'utf8'});assert.equal(extract.status,0,extract.stderr);
  const kit=path.join(dir,readdirSync(dir).find(n=>statSync(path.join(dir,n)).isDirectory()));productGraph(kit);
  // Resolve existing dependencies without npm/network; the archive itself stays source-only.
  const {symlinkSync}=await import('node:fs');symlinkSync(path.join(repo,'driver/node_modules'),path.join(kit,'driver/node_modules'),'dir');
  const {Connector:KitClient,WireError:KitWireError}=await import(new URL(`file://${path.join(kit,'driver/src/client.mjs')}`));
  const f=await fixture(t,{Client:KitClient});await invoke(f.c,'sendRaw','mc.reply',{text:unsafe});
  assert.equal(f.frames[0].params.args.text,safe);
  const c=await f.client({textSafety:undefined});await assert.rejects(invoke(c,'act','menu.open',menu()),KitWireError);await quiet(f,1);
});
