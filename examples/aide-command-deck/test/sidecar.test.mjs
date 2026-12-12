import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once,EventEmitter} from 'node:events';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Sidecar,createSidecarHandler,sanitize,observeController} from '../sidecar.mjs';
import {sidecarHTML} from '../ui.mjs';
import {builderDetail,cachedBuilderDetail} from '../factory.mjs';
import {deckControls} from '../controls.mjs';
import {launch} from '../run-v4.mjs';
import {DatabaseSync} from 'node:sqlite';

async function serve(t,store,controls={}) {
  let handler;
  const server=createServer((req,res)=>handler(req,res));
  await once(server.listen(0,'127.0.0.1'),'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;
  handler=createSidecarHandler(store,{html:sidecarHTML,origin,...controls});
  t.after(()=>{store.close();server.closeAllConnections();server.close();});
  return origin;
}
test('Host and Origin fail closed on reads and writes',async t=>{
  const origin=await serve(t,new Sidecar());
  for(const path of ['/','/api/overview','/api/stream','/api/history','/api/action']) {
    const status=await new Promise((resolve,reject)=>{
      const r=request(origin+path,{headers:{host:'attacker.example'}},res=>{res.resume();resolve(res.statusCode);});r.on('error',reject);r.end();
    });
    assert.equal(status,400);
    assert.equal((await fetch(origin+path,{headers:{origin:'https://attacker.example'}})).status,400);
  }
  assert.throws(()=>createSidecarHandler(new Sidecar(),{origin:'https://example.com'}),/Loopback/);
});
test('sanitize redacts nested configured keys and embedded vendor/Bearer secrets',t=>{
  const key='COMMAND_DECK_TEST_SECRET',before=process.env[key];process.env[key]='custom-provider-secret';
  t.after(()=>{if(before===undefined)delete process.env[key];else process.env[key]=before;});
  const output=JSON.stringify(sanitize({secret:'hidden',nested:{authorization:'opaque'},text:'Bearer opaque-value api_key=another-key sk-model-key ghp_testsecret custom-provider-secret'}));
  for(const value of ['hidden','opaque','another-key','sk-model-key','ghp_testsecret','custom-provider-secret'])assert.ok(!output.includes(value),value);
});
test('sanitize redacts quoted JSON and diagnostic credential assignments inside transcript strings',()=>{
  const log_tail = [
    '{"api_key": "opaque workspace value", "message": "safe"}',
    "{'token': 'opaque single-quoted value'}",
    'password="opaque spaced password" credential=opaque-credential secret:opaque-secret',
    '{"authorization":"opaque-auth", "nested":{"api-key":"escaped\\\"value"}}',
  ];
  const output=JSON.stringify(sanitize({log_tail}));
  for(const value of ['opaque','escaped'])assert.ok(!output.includes(value));
  assert.ok(output.includes('safe'));
});
test('sanitize fast path preserves plain text and redacts every marker after credential rotation',t=>{
  const key='COMMAND_DECK_TEST_KEY',before=process.env[key];
  t.after(()=>{if(before===undefined)delete process.env[key];else process.env[key]=before;});
  for(const secret of ['first-opaque-value','rotated-opaque-value']) {
    process.env[key]=secret;
    assert.equal(sanitize({text:`observation ${secret}`}).text,'observation [redacted]');
  }
  for(const text of ['sk-example','ghp_example','gho_example','github_pat_example','AIzaExample',
    'bEaReR example','API_KEY=example','api-key=example','apikey=example','TOKEN=example',
    'Password=example','Credential=example','Secret=example','Authorization=example']) {
    const redacted=sanitize({text}).text;
    assert.ok(redacted.includes('[redacted]'),text);assert.ok(!redacted.includes('example'),text);
  }
  const plain={text:'Build the wall with stone, leaving an entrance.',count:3,nested:[null,true,'minecraft:stone']};
  assert.deepEqual(sanitize(plain),plain);
});
test('GET / boot snapshot escapes </script> and hydrates exact text',async t=>{
  const store=new Sidecar();store.pinThread('craftmax-thread');
  const evil='</script><script>alert(1)</script> $& $` $\' $$';
  store.emit('chat.message',{id:'1',thread:'craftmax-thread',text:evil});
  const origin=await serve(t,store);
  const html=await fetch(origin).then(r=>r.text());
  const boot=html.match(/<script id="cm-boot-snapshot" type="application\/json">([\s\S]*?)<\/script>/)[1];
  assert.ok(!boot.includes('<'));assert.match(boot,/\\u003c/);
  assert.equal(JSON.parse(boot).chat[0].text,evil);
  assert.doesNotMatch(html,/<(?:script|link)[^>]+(?:src|href)=["']https?:/);
});
test('pinThread rejects foreign chat.message and chat.state with diagnostics',()=>{
  const store=new Sidecar(),observe=observeController(store);store.pinThread('one');
  observe({kind:'event',event:{id:'a',type:'chat.message',params:{thread:'one',message:{seq:1,text:'mine'}}}});
  observe({kind:'event',event:{id:'b',type:'chat.message',params:{thread:'other',message:{seq:2,text:'foreign'}}}});
  observe({kind:'event',event:{id:'c',type:'chat.state',params:{thread:'other',busy:true}}});
  assert.deepEqual(store.snapshot().chat.map(m=>m.text),['mine']);
  assert.equal(store.snapshot().status.busy,undefined);
  assert.equal(store.snapshot().errors.length,2);
  assert.match(store.snapshot().errors[0].data.message,/Rejected foreign/);
  assert.ok(!JSON.stringify(store.snapshot()).includes('"text":"foreign"'));
  assert.equal(store.snapshot().recent_events.filter(e=>e.type==='bus').length,1);
  assert.throws(()=>store.pinThread('other'),/Cannot replace/);
  store.notice({method:'chat.state',params:{thread:'one',busy:true}});assert.equal(store.snapshot().status.busy,true);
});
test('bounded buffers and lifecycle metrics preserve stopped state',()=>{
  const store=new Sidecar(3),observe=observeController(store);
  for(let i=0;i<20;i++)store.error({message:'diagnostic'});
  assert.equal(store.snapshot().errors.length,3);assert.equal(store.snapshot().recent_events.length,3);
  observe({kind:'coglet.status',name:'factory/builder/t1',health:'stopped'});
  observe({kind:'call.result',name:'factory/builder/t1',latency_ms:17,reply:{result:{}}});
  assert.equal(store.snapshot().coglets[0].health,'stopped');assert.equal(store.snapshot().coglets[0].p95_ms,17);
});
test('large healthy SSE frames drain; excessive backlog is disconnected',()=>{
  const store=new Sidecar(),res=new EventEmitter();let destroyed=false;
  res.writableLength=0;res.write=()=>false;res.destroy=()=>{destroyed=true;};
  store.write(res,'x'.repeat(100000));assert.equal(destroyed,false);assert.equal(store.draining.size,1);
  res.emit('drain');assert.equal(store.draining.size,0);
  res.writableLength=1048576;store.write(res,'overflow');assert.equal(destroyed,true);store.close();
});
test('120 synchronous refresh ticks keep real HTTP SSE snapshot small and chat live', {timeout:2000},async t=>{
  const store=new Sidecar();store.pinThread('deck-thread');
  const origin=await serve(t,store);
  const state={state:{body:'helper-a',seq:0,data:{hp:20,pos:{x:10,y:64,z:20},owner:{player:'David',online:true},
    nearby:Array.from({length:96},(_,i)=>({kind:'block',block:'minecraft:stone',pos:{x:i%16,y:64,z:Math.floor(i/16)},visible:true})),
    inventory:Array.from({length:36},(_,slot)=>({slot,item:'minecraft:written_book',count:1,
      components:{'minecraft:written_book_content':{title:'Shelter plans',author:'David',pages:[{raw:'Build the wall with stone, leave an entrance facing the path, then place a roof above the supported frame. '.repeat(9)}]}}}))}}};
  const tasks={tasks:Array.from({length:10},(_,i)=>({id:'task-'+i,title:'Build shelter wall',status:'working',
    log_tail:Array.from({length:16},(_,j)=>`Step ${j}: observed stone at target; awaiting authoritative placement receipt.`)})),goals:[{title:'Build a shelter',status:'active'}]};
  const bytes=value=>Buffer.byteLength(JSON.stringify(value));
  assert.ok(bytes(state)>40_000 && bytes(state)<50_000,`state fixture: ${bytes(state)} bytes`);
  assert.ok(bytes(tasks)>12_000 && bytes(tasks)<16_000,`task fixture: ${bytes(tasks)} bytes`);
  // Simulate two minutes of refreshes before a browser joins, without waiting
  // for wall-clock ticks. The real socket, not a fake res.write, must accept it.
  // Assert the no-subscriber fast path directly: wall time also charges other
  // concurrently running test files and is not a stable CI performance oracle.
  const stringify=JSON.stringify;let wireFrames=0;
  const serialization=t.mock.method(JSON,'stringify',function(value,...args) {
    if(value?.type==='state.update' || value?.type==='task.update')wireFrames++;
    return Reflect.apply(stringify,this,[value,...args]);
  });
  const started=performance.now();
  try {
    for(let tick=0;tick<120;tick++) {
      state.state.seq=tick;store.emit('state.update',state);store.emit('task.update',tasks);
    }
  } finally {serialization.mock.restore();}
  const elapsed=performance.now()-started;
  assert.equal(wireFrames,0,'refreshes without SSE subscribers must not serialize wire frames');
  const abort=new AbortController();t.after(()=>abort.abort());
  const response=await fetch(origin+'/api/stream',{signal:AbortSignal.any([abort.signal,AbortSignal.timeout(1500)])});
  assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/^text\/event-stream/);
  let disconnects=0;
  for(const res of store.clients)res.on('close',()=>disconnects++);
  const reader=response.body.getReader(),decoder=new TextDecoder();let pending='';
  async function next() {
    while(!pending.includes('\n\n')) {
      const {done,value}=await reader.read();assert.equal(done,false,'SSE disconnected before expected event');
      pending+=decoder.decode(value,{stream:true});
    }
    const end=pending.indexOf('\n\n'),frame=pending.slice(0,end);pending=pending.slice(end+2);
    const lines=frame.split('\n');
    return {type:lines.find(line=>line.startsWith('event: '))?.slice(7),
      data:JSON.parse(lines.find(line=>line.startsWith('data: ')).slice(6)),bytes:Buffer.byteLength(frame+'\n\n')};
  }
  const snapshot=await next();assert.equal(snapshot.type,'snapshot');
  assert.ok(snapshot.bytes<512*1024,`snapshot: ${snapshot.bytes} bytes`);
  assert.equal(snapshot.data.state.seq,119);assert.equal(snapshot.data.tasks.length,10);
  const event=store.emit('chat.message',{id:'live',thread:'deck-thread',role:'cogent',text:'The shelter is ready.'});
  const live=await next();assert.equal(live.type,'chat.message');assert.deepEqual(live.data,event);
  assert.equal(store.clients.size,1);assert.equal(disconnects,0);
  t.diagnostic(`burst ${elapsed.toFixed(1)}ms; snapshot ${snapshot.bytes} bytes; disconnects ${disconnects}`);
});
test('history advances every page, retains recent window and refuses foreign/nonadvancing pages',async()=>{
  const store=new Sidecar(2);store.pinThread('one');const cursors=[];
  const relay={request:async(method,p)=>{cursors.push(p.after_seq);return p.after_seq===0?
    {thread:'one',messages:[{seq:1,text:'old'},{seq:2,text:'middle'}],more:true}:
    {thread:'one',messages:[{seq:3,text:'recent'}],more:false};}};
  const controls=deckControls({sidecar:store,relay});
  assert.deepEqual((await controls.history()).messages.map(m=>m.seq),[2,3]);
  assert.deepEqual(cursors,[0,2]);assert.deepEqual(store.snapshot().chat.map(m=>m.text),['middle','recent']);
  relay.request=async()=>({thread:'other',messages:[],more:false});await assert.rejects(controls.history(),/Foreign/);
  relay.request=async()=>({thread:'one',messages:[],more:true});await assert.rejects(controls.history(),/did not advance/);
});
test('local chat refusal reaches HTTP without claiming admission; noninventory query cannot overwrite inventory',async t=>{
  const store=new Sidecar();store.pinThread('one');let finish;
  const old={body:'h',seq:1,data:{owner:{player:'p'},inventory:['dirt']}};
  const bridge={ready:true,bodies:new Map([['h',{owner:{player:'p'}}]]),states:new Map([['h',old]])};
  const connector={routes:new Map([['h',{}]]),act:(op,body,args)=>args.what==='owner'?Promise.resolve({source:'adapter',result:{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:null}}}):new Promise(r=>{finish=r;})};
  const relay={ready:true,request:()=>{throw Error('Chat request capacity reached');}};
  const controls=deckControls({sidecar:store,relay,connector,bridge,body:'h',owner:'p'});
  const origin=await serve(t,store,controls);
  const response=await fetch(origin+'/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:'keep draft'})});
  assert.equal(response.status,400);assert.equal((await response.json()).accepted,undefined);
  controls.action('mc.query',{what:'nearby'});finish({source:'adapter',result:{status:'done',evidence:{nearby:['stone']}}});
  await new Promise(r=>setImmediate(r));assert.deepEqual(controls.projectState().data.inventory,['dirt']);
});
test('FD-5 scoped Stop follows accepted Speaker ownership through pending and rejected chat',async()=>{
  const store=new Sidecar();store.pinThread('thread');
  const observe=observeController(store), chat=[],cancelled=[],settle=[];
  const bridge={
    ready:true,bodies:new Map(['a','b'].map(body=>[body,{body,name:body,owner:{player:'p'}}])),
    states:new Map(),cancelGrounding:body=>cancelled.push(body),
    commandTarget:body=>({...bridge,prepareCommand:()=>({commit:()=>{
      bridge.replyCustody={thread:'thread',body};return true;
    }})}),
  };
  const connector={routes:new Map(['a','b'].map(body=>[body,{}])),act:()=>Promise.resolve({source:'adapter',result:{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:null}}})};
  const relay={ready:true,thread:'thread',request:(method,params)=>{
    chat.push(method);
    if(method==='chat.cancel')return Promise.resolve({accepted:true});
    return new Promise((resolve,reject)=>settle.push(reply=>{
      observe({kind:'call.result',name:'speaker',latency_ms:1,event:{type:method,params},reply});
      if(reply.error)reject(Error(reply.error.message));else resolve(reply.result);
    }));
  }};
  const controls=deckControls({sidecar:store,relay,connector,bridge,body:'a',owner:'p'});
  assert.equal((await controls.chat('a, first')).accepted,true);
  settle[0]({result:{accepted:true}});
  assert.equal((await controls.chat('b, hello')).accepted,true);
  assert.equal(bridge.replyCustody.body,'b');
  assert.equal(controls.cancel({body:'b'}).pending,true);
  settle[1]({error:{message:'Speaker refused'}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(controls.cancel({body:'b'}).skipped,true);
  assert.equal(controls.cancel({body:'a'}).skipped,undefined);
  assert.deepEqual(chat,['chat.send','chat.send','chat.cancel']);
  assert.deepEqual(cancelled,['b','b','a']);
});
test('FD-5 Stop retires late accepted submissions without cancelling an admitted sibling on rejection',async()=>{
  const store=new Sidecar();store.pinThread('thread');
  const calls=[],settle=[];
  const bridge={ready:true,bodies:new Map(['a','b'].map(body=>[body,{body,name:body,owner:{player:'p'}}])),states:new Map()};
  const connector={routes:new Map(['a','b'].map(body=>[body,{}])),act:async()=>({source:'adapter',result:{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:null}}})};
  const relay={ready:true,thread:'thread',request:(method)=>{
    calls.push(method);return method==='chat.send' ? new Promise(resolve=>settle.push(resolve)) : Promise.resolve({accepted:true});
  }};
  const controls=deckControls({sidecar:store,relay,connector,bridge,body:'a',owner:'p'});
  await controls.chat('b, build');
  controls.cancel({body:'b'});
  assert.deepEqual(calls,['chat.send','chat.cancel']);
  settle[0]({accepted:true});await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,['chat.send','chat.cancel','chat.cancel']);
  store.lastCommand={thread:'thread',context:{body:'a'}};
  await controls.chat('b, again');
  assert.equal(controls.cancel({body:'b'}).pending,true);
  settle[1]({accepted:false});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.filter(x=>x==='chat.cancel').length,2,'rejected sibling does not cancel a');
  await controls.chat('b, accepted');controls.cancel({body:'b'});
  settle[2]({accepted:true});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.filter(x=>x==='chat.cancel').length,3,'late accepted b is cancelled');
});
test('FD-5 fleet Stop uses a live owner helper when the selected route disappears',async t=>{
  const store=new Sidecar(), cancelled=[],requests=[];
  const bodies=new Map([['a','p'],['foreign','q'],['b','p']].map(([body,player])=>[body,{body,owner:{player}}]));
  const bridge={ready:true,bodies,cancelGrounding:body=>cancelled.push(body)};
  const connector={routes:new Map([['foreign',{}],['b',{}]])};
  const relay={ready:true,thread:'thread',request:async method=>{requests.push(method);}};
  const controls=deckControls({sidecar:store,relay,connector,bridge,body:'a',owner:'p'});
  const origin=await serve(t,store,controls);
  const stop=()=>fetch(origin+'/api/cancel',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({fleet:true})});
  assert.equal((await stop()).status,200);
  assert.deepEqual(requests,['chat.cancel']);
  assert.deepEqual(cancelled,['b']);
  connector.routes.delete('b');
  assert.equal((await stop()).status,400);
  assert.deepEqual(requests,['chat.cancel']);
});
test('FD-5 observed threadless admission pins gaze, rejection does not overwrite it',()=>{
  const store=new Sidecar();store.pinThread('thread');const observe=observeController(store);
  const send=(accepted,x)=>observe({kind:'call.result',name:'speaker',latency_ms:x,event:{type:'chat.send',params:{context:{body:'a',owner_snapshot:{looking_at:{x}}}}},reply:{result:{accepted}}});
  send(true,1);send(false,99);
  assert.equal(store.lastCommand.thread,'thread');assert.equal(store.lastCommand.context.owner_snapshot.looking_at.x,1);
  assert.equal(store.view.status.bus_p95_ms,99);
});
test('FD-5 connector trace attempts keep the build active until their result',()=>{
  const store=new Sidecar(),d={id:'trace-fill',body:'a',op:'mc.fill_area',args:{x:0,y:64,z:0,x2:1,y2:64,z2:0,block:'minecraft:stone'}};
  store.emit('trace.action',{...d,phase:'dispatch'});
  let plan=store.buildSnapshot('a');assert.equal(plan.job_status,'running');assert.equal(plan.counts.inflight,2);
  store.emit('trace.action',{...d,phase:'result',receipt:{error:{code:'busy',message:'busy'}}});
  plan=store.buildSnapshot('a');assert.equal(plan.job_status,'done');assert.equal(plan.done,0);
});
test('FD-5 local failure ends anonymous build activity without forging world receipts',()=>{
  const store=new Sidecar(),d={id:'x',body:'a',op:'mc.place',args:{x:1,y:64,z:1,block:'minecraft:stone'}};
  store.emit('action.start',d);assert.equal(store.buildSnapshot('a').job_status,'running');
  store.emit('action.result',{...d,receipt:{error:{code:'busy',message:'busy'}}});
  const plan=store.buildSnapshot('a');assert.equal(plan.job_status,'done');assert.equal(plan.done,0);
  assert.equal(plan.voxels[0].receipt,undefined);
});
test('chat awaits fresh pose but not pending turns; direct action admission stays nonblocking',async t=>{
  const store=new Sidecar();store.pinThread('thread');
  const calls=[],chat=[];
  const bridge={ready:true,bodies:new Map([['h_body',{owner:{player:'p_owner'}}]]),states:new Map([['h_body',{data:{owner:{pos:{x:1,y:2,z:3}}}}]])};
  let finish;
  const connector={routes:new Map([['h_body',{}]]),act:(...args)=>{if(args[2].what==='owner')return Promise.resolve({source:'adapter',result:{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:null}}});calls.push(args);return new Promise(resolve=>{finish=resolve;});}};
  const relay={ready:true,thread:'thread',request:(...args)=>{chat.push(args);return new Promise(()=>{});}};
  const controls=deckControls({sidecar:store,relay,connector,bridge,body:'h_body',owner:'p_owner'});
  let start=performance.now();assert.equal((await controls.chat('first')).accepted,true);
  await controls.chat('steer now');controls.cancel();assert.deepEqual(chat.map(c=>c[0]),['chat.send','chat.send','chat.cancel']);
  const origin=await serve(t,store,controls);
  // Warm HTTP connection before timing the handler+loopback path.
  await fetch(origin+'/api/overview');
  start=performance.now();
  const response=await fetch(origin+'/api/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op:'mc.follow',args:{player:'p_owner',dist:3,seconds:60}})}).then(r=>r.json());
  assert.equal(response.accepted,true);assert.equal(response.wait_for,'started');assert.ok(performance.now()-start<50);
  assert.equal(calls[0][3].deadline_s,60);assert.equal(typeof calls[0][3].onStarted,'function');
  calls[0][3].onStarted({source:'observation',status:'started'});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(store.snapshot().recent_events.at(-1).data.receipt.source,'observation');
  finish({source:'adapter',result:{status:'done'}});await new Promise(resolve=>setImmediate(resolve));
  assert.equal(store.snapshot().recent_events.at(-1).data.phase,'terminal');
  assert.throws(()=>controls.action('mc.goto',{x:0,y:0,z:0}),/observed owner/);
  assert.throws(()=>controls.action('mc.follow',{player:'p_foreign'}),/pinned/);
});
test('query inventory survives unchanged refreshes, yields only to newer state/custody',async()=>{
  const store=new Sidecar(), old={body:'h',seq:10,data:{owner:{player:'p'},inventory:[{item:'dirt',count:1}]}};
  let finish;
  const bridge={ready:true,epoch:1,bodies:new Map([['h',{owner:{player:'p'}}]]),states:new Map([['h',old]])};
  const connector={routes:new Map([['h',{}]]),act:()=>new Promise(r=>{finish=r;})};
  const controls=deckControls({sidecar:store,relay:{},connector,bridge,body:'h',owner:'p'});
  const refresh=()=>store.emit('state.update',{state:controls.projectState()});
  refresh();controls.action('mc.query',{what:'inventory'});
  finish({source:'adapter',result:{status:'done',evidence:{inventory:[{item:'stone',count:3}]}}});
  await new Promise(r=>setImmediate(r));
  refresh();refresh();assert.deepEqual(store.snapshot().state.data.inventory,[{item:'stone',count:3}]);
  bridge.states.set('h',{...old,seq:11,data:{owner:{player:'p'},pos:{x:1,y:2,z:3}}});refresh();
  assert.deepEqual(store.snapshot().state.data.inventory,[{item:'stone',count:3}]);
  bridge.states.set('h',{...old,seq:12});refresh();assert.deepEqual(store.snapshot().state.data.inventory,old.data.inventory);
  controls.action('mc.query',{what:'inventory'});connector.routes.set('h',{});
  finish({source:'adapter',result:{status:'done',evidence:{inventory:['foreign']}}});await new Promise(r=>setImmediate(r));
  refresh();assert.deepEqual(store.snapshot().state.data.inventory,old.data.inventory);
});

test('admitted inventory queries cannot supersede a newer streamed inventory',async()=>{
  for(const newerInventory of [true,false]) {
    const store=new Sidecar(),old={body:'h',seq:10,data:{owner:{player:'p'},inventory:['dirt']}};
    let finish;
    const bridge={ready:true,epoch:1,bodies:new Map([['h',{owner:{player:'p'}}]]),states:new Map([['h',old]])};
    const connector={routes:new Map([['h',{}]]),act:()=>new Promise(resolve=>{finish=resolve;})};
    const controls=deckControls({sidecar:store,relay:{},connector,bridge,body:'h',owner:'p'});
    assert.equal(controls.action('mc.query',{what:'inventory'}).accepted,true);
    bridge.states.set('h',{...old,seq:11,data:{owner:{player:'p'},...(newerInventory?{inventory:['oak_log']}:{pos:{x:1,y:2,z:3}})}});
    store.emit('state.update',{state:controls.projectState()});
    finish({source:'adapter',result:{status:'done',evidence:{inventory:['stone']}}});
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(store.snapshot().state.data.inventory,newerInventory?['oak_log']:['stone']);
    assert.equal(store.snapshot().recent_events.filter(event=>event.type==='action.result').length,1);
  }
});

test('overlapping HTTP inventory admissions retain the newest query, not the last receipt',async t=>{
  const store=new Sidecar(),old={body:'h',seq:10,data:{owner:{player:'p'},inventory:['dirt']}},pending=[];
  const bridge={ready:true,epoch:1,bodies:new Map([['h',{owner:{player:'p'}}]]),states:new Map([['h',old]])};
  const connector={routes:new Map([['h',{}]]),act:()=>new Promise(resolve=>pending.push(resolve))};
  const controls=deckControls({sidecar:store,relay:{},connector,bridge,body:'h',owner:'p'}),origin=await serve(t,store,controls);
  const query=async()=>assert.equal((await fetch(origin+'/api/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({op:'mc.query',args:{what:'inventory'}})}).then(r=>r.json())).accepted,true);
  for(const advance of [false,true]) {
    bridge.states.set('h',old);await query();
    if(advance)bridge.states.set('h',{...old,seq:11,data:{...old.data,inventory:['oak_log']}});
    await query();
    pending.pop()({source:'adapter',result:{status:'done',evidence:{inventory:['diamond']}}});
    await new Promise(resolve=>setImmediate(resolve));
    pending.pop()({source:'adapter',result:{status:'done',evidence:{inventory:['stone']}}});
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(controls.projectState().data.inventory,['diamond']);
    assert.deepEqual(store.snapshot().state.data.inventory,['diamond']);
  }
  assert.equal(store.snapshot().recent_events.filter(event=>event.type==='action.result').length,4);
});

test('inventory notifications survive position-only updates before a pending receipt',async()=>{
  const store=new Sidecar(),old={body:'h',seq:10,data:{owner:{player:'p'},inventory:['dirt']}};
  let finish;
  const bridge={ready:true,epoch:1,bodies:new Map([['h',{owner:{player:'p'}}]]),states:new Map([['h',old]])};
  const connector=Object.assign(new EventEmitter(),{routes:new Map([['h',{}]]),act:()=>new Promise(resolve=>{finish=resolve;})});
  const controls=deckControls({sidecar:store,relay:{},connector,bridge,body:'h',owner:'p'});
  controls.action('mc.query',{what:'inventory'});
  for(const [seq,data] of [[11,{owner:{player:'p'},inventory:['oak_log']}],[12,{owner:{player:'p'},pos:{x:1,y:2,z:3}}]]) {
    bridge.states.set('h',{...old,seq,data});
    connector.emit('notification',{message:{method:'mc.state',params:{body:'h'}}});
  }
  finish({source:'adapter',result:{status:'done',evidence:{inventory:['stone']}}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(controls.projectState().data.inventory,['oak_log']);
});

test('controller action receipts override successful RPC acknowledgements',()=>{
  for (const status of ['done','rejected','failed','stuck','cancelled']) {
    for (const type of ['act','pull']) {
      const store=new Sidecar(),observe=observeController(store);
      observe({kind:'event',event:{id:'request',type,params:type==='act'?{actuator:'mc_follow'}:{sensor:'mc_query'}}});
      const receipt={source:'adapter',result:{status,code:status==='rejected'?'not_in_claim':'test_code',note:'only the owner may be followed',evidence:{}}};
      const result=type==='act'?{result:receipt}:{value:receipt};
      observe({kind:'event',event:{id:'answer',type:'answered',params:{request_id:'request',result}}});
      const action=store.snapshot().recent_events.find(e=>e.type==='action.result').data;
      assert.equal(action.status,status);assert.equal(action.code,receipt.result.code);assert.equal(action.note,receipt.result.note);
      assert.equal(store.snapshot().errors.length,status==='done'?0:1);
    }
  }
});
test('controller action publisher survives correlated results from another controller',()=>{
  for(const publisher of ['factory/builder/task-1','speaker','minecraft-fast-loop']) {
    const store=new Sidecar(),observe=observeController(store);
    observe({kind:'event',name:publisher,event:{id:'request',type:'act',params:{actuator:'mc_place',args:{x:1,y:64,z:2}}}});
    observe({kind:'event',name:'adapter-bridge',event:{id:'answer',type:'answered',params:{request_id:'request',result:{source:'adapter',result:{status:'done'}}}}});
    const actions=store.snapshot().recent_events.filter(e=>e.type.startsWith('action.'));
    assert.deepEqual(actions.map(e=>e.type),['action.start','action.result']);
    for(const {data} of actions) {
      assert.equal(data.publisher,publisher);
      assert.equal(data.op,'mc.place');assert.equal(data.id,'request');
    }
  }
});
test('direct actions admit first, then expose adapter rejection, failure and stuck receipts',async()=>{
  for(const status of ['done','rejected','failed','stuck']) {
    const store=new Sidecar();let finish;
    const bridge={ready:true,bodies:new Map([['h',{owner:{player:'p'}}]]),states:new Map()};
    const connector={routes:new Map([['h',{}]]),act:()=>new Promise(r=>{finish=r;})};
    const controls=deckControls({sidecar:store,relay:{},connector,bridge,body:'h',owner:'p'});
    assert.equal(controls.action('mc.stop',{}).accepted,true);
    assert.equal(store.snapshot().recent_events.at(-1).data.status,'admitted');
    finish({source:'adapter',result:{status,code:'test_code',note:'test note',evidence:{}}});
    await new Promise(r=>setImmediate(r));
    const action=store.snapshot().recent_events.find(e=>e.type==='action.result').data;
    assert.equal(action.status,status);assert.equal(action.code,'test_code');assert.equal(action.note,'test note');
  }
});
test('bounded builder transcript projection and terminal caching',t=>{
  const root=mkdtempSync(join(tmpdir(),'sidecar-factory-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const data=join(root,'data/factory/builder/task1');mkdirSync(join(data,'sessions/s1'),{recursive:true});
  writeFileSync(join(data,'state.json'),JSON.stringify({loop:{phase:'ended'}}));
  const path=join(data,'sessions/s1/turn.jsonl');
  writeFileSync(path,JSON.stringify({message:{content:[{type:'text',text:'worker output'}]}})+'\n');
  const task={id:'task1',status:'done'};
  assert.deepEqual(builderDetail(root,task).log_tail,['worker output']);
  const first=cachedBuilderDetail(root,task);rmSync(path);
  assert.deepEqual(cachedBuilderDetail(root,task),first);
  first.log_tail.push('mutation');assert.deepEqual(cachedBuilderDetail(root,task).log_tail,['worker output']);
  assert.deepEqual(builderDetail(root,{id:'../escape'}),{id:'../escape'});
});

test('reconnect trims all histories by UTF-8 bytes without mutating retained state',()=>{
  for(const type of ['chat.message','error','bus']) {
    const store=new Sidecar();store.pinThread('one');
    for(let i=0;i<300;i++)store.emit(type,{id:String(i),thread:'one',text:'😀'.repeat(1000)});
    store.emit('state.update',{state:{seq:42}});
    const before=store.snapshot(),res=new EventEmitter();let frame;
    res.writableLength=0;res.writeHead=()=>{};res.write=value=>{frame=value;return true;};
    res.destroy=()=>assert.fail('healthy reconnect must not be destroyed');res.end=()=>res.emit('close');
    try {
      store.stream({},res);
      assert.ok(Buffer.byteLength(frame)<524400);
      const snap=JSON.parse(frame.split('data: ')[1]);
      const key=type==='chat.message'?'chat':type==='error'?'errors':'recent_events';
      assert.ok(snap[key].length>0);assert.ok(snap[key].length<300);
      assert.deepEqual(snap[key].at(-1),before[key].at(-1));
      assert.deepEqual(snap.state,{seq:42});assert.deepEqual(store.snapshot(),before);
    } finally {store.close();}
  }
});
test('periodic state.update and task.update telemetry do not bloat recent_events or break SSE snapshots',()=>{
  const store=new Sidecar();
  const bigState={blocks:Array.from({length:2000},(_,i)=>`minecraft:stone_${i}`)};
  const bigTasks=[{id:'t1',title:'x'.repeat(12000),status:'running'}];
  for(let i=0;i<60;i++) {
    store.emit('state.update',{status:{connected:true},bodies:[],state:bigState});
    store.emit('task.update',{tasks:bigTasks,goals:[]});
  }
  const snap=store.snapshot();
  assert.equal(snap.recent_events.length,0);
  assert.ok(Buffer.byteLength(JSON.stringify(snap))<1048576,'SSE snapshot must stay under 1 MiB write cap');
});
test('FD-5 build snapshot and voxel.delta are receipt-backed and switch with target',async t=>{
  const store=new Sidecar();store.emit('state.update',{status:{body:'h_a'},bodies:[{body:'h_a'},{body:'h_b'}]});
  const frames=[];store.clients.add({writableLength:0,write:frame=>{frames.push(frame);return true;},end(){}});
  const start={id:'place-1',body:'h_a',op:'mc.place',args:{x:1,y:64,z:2,block:'minecraft:stone'}};
  store.emit('action.start',start);
  const origin=await serve(t,store);
  let response=await fetch(origin+'/api/build-plan');
  assert.equal(response.headers.get('cache-control'),'no-store');
  let plan=await response.json();assert.equal(plan.total,1);assert.equal(plan.done,0);assert.equal(plan.voxels[0].state,'inflight');
  store.emit('action.result',{...start,receipt:{source:'adapter',id:'wire-1',result:{status:'done',code:'placed',note:'',evidence:{held:null,changed:[{pos:{x:1,y:64,z:2},from:'minecraft:air',to:'minecraft:stone'}]}}}});
  plan=await fetch(origin+'/api/build-plan').then(r=>r.json());assert.equal(plan.done,1);
  assert.ok(frames.some(frame=>frame.includes('event: voxel.delta')));
  assert.equal(store.snapshot().build_plan.done,1);
  store.emit('state.update',{status:{body:'h_b'}});assert.equal(store.snapshot().build_plan.total,0);
});
test('FD-5 admitted design cells and bodyless bridge termination share a receipt-backed build stream',()=>{
  const store=new Sidecar(),observe=observeController(store),deltas=[];
  store.clients.add({writableLength:0,write(frame){
    if(frame.includes('event: voxel.delta'))deltas.push(JSON.parse(frame.split('data: ')[1]).data);
    return true;
  }});
  let next=0;
  const send=(type,params)=>observe({kind:'event',name:'speaker',event:{id:++next,type,params}});
  const origin={x:30,y:64,z:-5};
  const cells=[
    {x:0,y:0,z:0,block:'minecraft:stone',part:'wall'},
    {x:2,y:0,z:0,block:'minecraft:glass',part:'wall'},
    {x:1,y:2,z:0,block:'minecraft:oak_planks',part:'roof'},
  ];
  const design={revision:'design-1',origin,cells};
  const start=body=>send('act',{request_id:body,actuator:'mc_build',args:{body,design}});
  const answer=(request_id,job_id,status='running')=>send('answered',{request_id,result:{source:'controller',job_id,status,total:3,cells:[
    {...origin,block:cells[0].block,outcome:'placed',receipt:{id:'wire-1',op:'mc.place',status:'done'}},
    {x:32,y:64,z:-5,block:cells[1].block,outcome:'placed'},
  ]}});
  store.emit('state.update',{status:{body:'h_a'}});
  start('h_a');
  assert.equal(deltas.length,0);
  answer('h_a','build-a');
  assert.equal(deltas.length,1);
  const first=deltas[0];
  assert.equal(first.job_status,'running');
  assert.deepEqual(first.parts.map(p=>p.name),['wall','wall','roof']);
  assert.deepEqual(first.upserts.map(c=>[c.x,c.y,c.z,c.state]),[
    [30,64,-5,'confirmed'],[32,64,-5,'planned'],[31,66,-5,'planned'],
  ]);
  start('h_b');answer('h_b','build-b');
  store.emit('state.update',{status:{body:'h_b'}});
  store.emit('controller.job.ended',{body:'h_b',kind:'build',job_id:'build-a',status:'cancelled'});
  assert.equal(deltas.length,2);
  store.emit('controller.job.ended',{kind:'build',job_id:'build-a',status:'cancelled'});
  const terminal=deltas.at(-1);
  assert.deepEqual([terminal.body,terminal.job_status,terminal.base_revision,terminal.done,terminal.upserts],
    ['h_a','cancelled',first.revision,1,[]]);
  assert.equal(store.snapshot().build_plan.job_status,'running');
  assert.deepEqual(store.buildSnapshot('h_a').voxels,first.upserts);
  send('pull',{request_id:'poll',sensor:'mc_build_status',args:{body:'h_a',job_id:'build-a'}});
  answer('poll','build-a');
  assert.equal(store.buildSnapshot('h_a').job_status,'cancelled');
  assert.equal(deltas.length,3);
  start('h_c');
  store.emit('controller.job.ended',{kind:'build',job_id:'build-c',status:'cancelled'});
  answer('h_c','build-c');
  assert.equal(deltas.at(-1).job_status,'cancelled');
  assert.equal(deltas.at(-1).done,1);
  const direct={id:'after-cancel',body:'h_c',op:'mc.place',args:{x:1,y:64,z:1,block:'minecraft:stone'}};
  store.emit('action.start',direct);
  assert.equal(store.buildSnapshot('h_c').job_status,'running');
  assert.equal(store.buildSnapshot('h_c').job_id,null);
  store.emit('action.result',{...direct,receipt:{error:{code:'busy'}}});
  assert.equal(store.buildSnapshot('h_c').job_status,'cancelled');
});
for(const stale of ['seen','terminal before admission','unknown request']) {
  test(`FD-5 ${stale} build admission preserves the current design and pending placement`,()=>{
    const store=new Sidecar(),body='h_a';
    const build=(job,x)=>{
      const cell={x:0,y:0,z:0,block:'minecraft:stone',part:job};
      const origin={x,y:64,z:0};
      const action={id:job,body,op:'mc.build',args:{design:{origin,cells:[cell]}}};
      store.emit('action.start',action);
      const result={...action,receipt:{source:'controller',job_id:job,status:'running',total:1,
        cells:[{...origin,block:cell.block}]}};
      if(job==='new' || stale==='seen')store.emit('action.result',result);
      return result;
    };
    const old=build('old',1);
    if(stale==='terminal before admission')
      store.emit('controller.job.ended',{kind:'build',job_id:'old',status:'cancelled'});
    build('new',2);
    const place={id:'pending',op:'mc.place',body,args:{x:2,y:64,z:0,block:'minecraft:stone'}};
    store.emit('action.start',place);
    const before=store.buildSnapshot(body);
    const deltaCount=()=>store.snapshot().recent_events.filter(e=>e.type==='voxel.delta').length;
    const count=deltaCount();
    assert.equal(before.job_id,'new');
    assert.equal(before.voxels[0].state,'inflight');
    store.emit('action.result',stale==='unknown request' ? {...old,id:'uncorrelated'} : old);
    assert.deepEqual(store.buildSnapshot(body),before);
    assert.equal(deltaCount(),count);
    store.emit('controller.job.ended',{kind:'build',job_id:'new',status:'cancelled'});
    assert.equal(store.buildSnapshot(body).job_status,'running');
    store.emit('action.result',{...place,receipt:{source:'adapter',id:'wire-place',result:{status:'done',code:'placed',note:'',
      evidence:{held:null,changed:[{pos:{x:2,y:64,z:0},from:'minecraft:air',to:'minecraft:stone'}]}}}});
    assert.equal(store.buildSnapshot(body).job_status,'cancelled');
    assert.equal(store.buildSnapshot(body).voxels[0].state,'confirmed');
  });
}
test('FD-5 prompt route is guarded, no-store and sanitized on the final boundary',async t=>{
  const store=new Sidecar(),origin=await serve(t,store,{getSlowLoop:()=>({layers:[{id:'L1',text:'Bearer opaque-test-value'}]})});
  for(const path of ['/api/build-plan','/api/introspect/slow-loop']) {
    assert.equal((await fetch(origin+path,{headers:{origin:'https://foreign.example'}})).status,400);
    const status=await new Promise((resolve,reject)=>{const r=request(origin+path,{headers:{host:'foreign.example'}},res=>{res.resume();resolve(res.statusCode);});r.on('error',reject);r.end();});
    assert.equal(status,400);
  }
  const response=await fetch(origin+'/api/introspect/slow-loop');assert.equal(response.headers.get('cache-control'),'no-store');
  assert.ok(!(await response.text()).includes('opaque-test-value'));
  const fallback=await serve(t,new Sidecar());
  const xray=await fetch(fallback+'/api/introspect/slow-loop').then(r=>r.json());
  assert.deepEqual(xray.layers.map(l=>l.id),['L1','L2','L3','L4','L5']);
});
test('FD-5 background builder receipts never attach to the latest user turn',()=>{
  const store=new Sidecar();store.pinThread('thread');store.emit('chat.message',{id:'user-1',thread:'thread',role:'user',text:'hello'});
  const observe=observeController(store);
  observe({kind:'event',name:'factory/builder/t_wall',event:{id:'b',type:'act',params:{request_id:'r',actuator:'mc_place',args:{body:'h_a',args:{x:1,y:64,z:1,block:'minecraft:stone'}}}}});
  const row=store.snapshot().recent_events.find(e=>e.type==='action.start').data;
  assert.equal(row.message_id,undefined);assert.equal(row.origin,'builder');assert.equal(row.task_id,'t_wall');
});
test('FD-5 Stop dispatches siblings without changing target lock and revalidates ownership',async t=>{
  const store=new Sidecar();store.emit('state.update',{status:{body:'h_a'},bodies:[{body:'h_a'},{body:'h_b'},{body:'h_foreign'}]});
  const stopped=[],selections=[],skills=[],builds=[];
  const connector={routes:new Map(['h_a','h_b','h_foreign'].map(b=>[b,{}])),act:async(op,body)=>{stopped.push({op,body});return {};}};
  const bridge={ready:true,epoch:1,chatBody:'h_a',states:new Map(),bodies:new Map([
    ['h_a',{owner:{player:'p_owner'}}],['h_b',{owner:{player:'p_owner'}}],['h_foreign',{owner:{player:'p_other'}}]]),
    skillController:{active:()=>true,cancel:body=>skills.push(body)}};
  const controls=deckControls({sidecar:store,connector,bridge,owner:'p_owner',getBody:()=>bridge.chatBody});
  const origin=await serve(t,store,{...controls,selectHelper:body=>{selections.push(body);throw Error('Must not retarget');}});
  const send=body=>fetch(origin+'/api/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await send({op:'mc.stop',body:'h_b'})).status,200);
  assert.equal((await send({op:'mc.stop',body:'h_foreign'})).status,400);
  assert.equal((await send({op:'mc.goto',body:'h_b'})).status,400);
  assert.equal((await send({op:'mc.stop'})).status,200);
  assert.deepEqual(stopped,[{op:'mc.stop',body:'h_b'},{op:'mc.stop',body:'h_a'}]);
  assert.deepEqual(skills,['h_b','h_a']);
  bridge.builds={stop:async body=>{builds.push(body);return {};}};
  assert.equal((await send({op:'mc.stop',body:'h_b'})).status,200);
  assert.deepEqual(builds,['h_b']);
  connector.routes.delete('h_b');
  assert.equal((await send({op:'mc.stop',body:'h_b'})).status,400);
  assert.deepEqual(builds,['h_b'],'stale roster cannot dispatch disconnected sibling');
  assert.equal(store.view.status.body,'h_a');assert.equal(bridge.chatBody,'h_a');assert.deepEqual(selections,[]);
});
test('FD-5 prompt fallback never guesses the launch workspace from ambient env',t=>{
  const directory=mkdtempSync(join(tmpdir(),'deck-unbound-xray-'));
  const before=process.env.AIDE_WORKSPACE;
  t.after(()=>{if(before===undefined)delete process.env.AIDE_WORKSPACE;else process.env.AIDE_WORKSPACE=before;rmSync(directory,{recursive:true,force:true});});
  mkdirSync(join(directory,'instances/speaker'),{recursive:true});
  writeFileSync(join(directory,'instances/speaker/workspace.ts'),'export const prompt = `ambient workspace policy`;');
  process.env.AIDE_WORKSPACE=directory;
  const store=new Sidecar();
  const unbound=store.slowSnapshot();
  assert.equal(unbound.layers[0].policy.available,false);
  assert.ok(!JSON.stringify(unbound).includes('ambient workspace policy'));
  store.pinThread('thread');
  assert.equal(store.slowSnapshot({workspaceDir:directory}).layers[0].policy.text,'ambient workspace policy');
});
test('FD-5 prompt inbox is unavailable before pinning and scoped before any command',t=>{
  const directory=mkdtempSync(join(tmpdir(),'deck-scoped-inbox-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  mkdirSync(join(directory,'data/speaker'),{recursive:true});
  const db=new DatabaseSync(join(directory,'data/speaker/speaker.sqlite'));
  db.exec('CREATE TABLE inbox(id TEXT,conversation TEXT,run TEXT,stage TEXT,completed INTEGER,payload TEXT)');
  for(const thread of ['one','foreign'])db.prepare('INSERT INTO inbox VALUES(?,?,?,?,?,?)').run(thread,thread,'run-'+thread,'queued',0,JSON.stringify({metadata:{context:{body:'h_'+thread,owner_snapshot:{version:1,looking_at:{x:99}}}}}));
  db.close();
  const store=new Sidecar();
  assert.equal(store.slowSnapshot({workspaceDir:directory}).layers[4].available,false);
  store.pinThread('one');
  const xray=store.slowSnapshot({workspaceDir:directory});
  assert.equal(xray.layers[2].available,false);assert.equal(xray.layers[4].counts.queued,1);
  assert.deepEqual(xray.layers[4].recent.map(r=>r.conversation),['one']);
  assert.ok(!JSON.stringify(xray).includes('foreign'));
});
test('FD-5 launcher binds prompt reads to its env workspace and owner memory',async t=>{
  const root=mkdtempSync(join(tmpdir(),'deck-launch-xray-')),directory=join(root,'workspace'),harness=join(root,'harness');
  mkdirSync(join(directory,'instances/speaker'),{recursive:true});mkdirSync(join(harness,'controller'),{recursive:true});
  writeFileSync(join(directory,'registry.json'),'{}');writeFileSync(join(root,'token'),'fixture-token');
  writeFileSync(join(directory,'instances/speaker/workspace.ts'),'export const prompt = `launch-bound policy`;');
  // A stopped observation-only harness: no provider requests or fabricated world actions.
  writeFileSync(join(harness,'controller/controller.ts'),'export class Controller { stop() {} }');
  let runtime;
  t.after(async()=>{await runtime?.close();rmSync(root,{recursive:true,force:true});});
  runtime=await launch({AIDE2_HARNESS_V4:harness,AIDE_WORKSPACE:directory,CRAFTMAX_OWNER:'p_owner',
    ADAPTER_TOKEN_FILE:join(root,'token'),ADAPTER_URL:'ws://127.0.0.1:1',COMMAND_DECK_PORT:'0',CRAFTMAX_WORLD:'launch-world'});
  runtime.sidecar.pinThread('thread');
  runtime.sidecar.emit('state.update',{status:{body:'h_a'},bodies:[{body:'h_a',owner:{player:'p_owner'}}]});
  const response=await fetch(runtime.origin+'/api/introspect/slow-loop');
  assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  const xray=await response.json();assert.equal(xray.layers[0].policy.text,'launch-bound policy');
  assert.equal(xray.layers[3].blackboard.world,'launch-world');
});
test('FD-5 prompt uses acknowledged hello and admitted command-time gaze only',()=>{
  const store=new Sidecar();store.pinThread('thread');
  store.emit('state.update',{status:{body:'h_a'},bodies:[{body:'h_a',owner:{player:'p_a'}}]});
  const observe=observeController(store), hello={app:{id:'craftmax'},guide:'Observed guide',actuators:[{name:'mc_goto'}]};
  observe({kind:'call.result',name:'loop',latency_ms:1,event:{type:'hello',params:hello},reply:{result:{app:{id:'craftmax'}}}});
  const command={thread:'thread',context:{body:'h_a',owner_snapshot:{version:1,captured_at:123,looking_at:{x:2,y:64,z:3}}}};
  observe({kind:'call.result',name:'speaker',latency_ms:1,event:{type:'chat.send',params:command},reply:{result:{accepted:true}}});
  let xray=store.slowSnapshot();assert.equal(xray.layers[1].guides[0].text,'Observed guide');
  assert.equal(xray.layers[2].owner_snapshot.looking_at.x,2);
  observe({kind:'call.result',name:'speaker',latency_ms:1,event:{type:'chat.send',params:{thread:'foreign',context:{owner_snapshot:{version:1,looking_at:{x:99}}}}},reply:{result:{accepted:true}}});
  assert.equal(store.slowSnapshot().layers[2].owner_snapshot.looking_at.x,2);
});
