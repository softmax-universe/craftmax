import {test} from 'node:test';
import {spawn,spawnSync} from 'node:child_process';

// Each process has an independent trace circuit breaker. Fake sockets invoke the
// actual registered message callback synchronously, so callback throws fail here.
for (const fault of ['missing-parent','directory','stat','write','partial-write','stderr','stderr-async','overflow-room']) {
  for (const phase of ['out','in']) test(`optional trace ${fault} during ${phase} cannot lose Stop or receipt`, () => {
    const script=`
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import {syncBuiltinESMExports} from 'node:module';
      import {tmpdir} from 'node:os';
      import {join} from 'node:path';
      import {Writable} from 'node:stream';
      import {Connector} from ${JSON.stringify(new URL('../src/client.mjs',import.meta.url).href)};
      const fault=process.env.TRACE_FAULT,phase=process.env.TRACE_PHASE;
      const dir=fs.mkdtempSync(join(tmpdir(),'sdk-trace-fault-'));
      const file=join(dir,'wire.jsonl');
      const append=fs.appendFileSync,stat=fs.statSync,write=process.stderr.write;
      const stderr=Object.getOwnPropertyDescriptor(process,'stderr');
      const diagnostics=[];let attempts=0;
      // Fails like a closed pipe: the error event arrives after write() returned.
      const broken=new Writable({write(chunk,encoding,callback){
        diagnostics.push(String(chunk));
        setImmediate(callback,Object.assign(Error('broken pipe'),{code:'EPIPE'}));
      }});
      function fail(){throw Error('secret payload and private destination must not escape');}
      function enable(){
        process.env.CRAFTMAX_KIT_TRACE=fault==='missing-parent'?join(dir,'absent','wire.jsonl'):fault==='directory'?dir:file;
        process.stderr.write=function(line){diagnostics.push(line);if(fault==='stderr')fail();return true;};
        if(fault==='stderr-async')Object.defineProperty(process,'stderr',{configurable:true,value:broken});
        if(fault==='overflow-room')fs.writeFileSync(file,' '.repeat(4*1024*1024-1));
        if(fault==='stat')fs.statSync=fail;
        if(['write','partial-write','stderr','stderr-async'].includes(fault))fs.appendFileSync=function(p,line,options){
          attempts++;if(fault==='partial-write')append(p,line.slice(0,12),options);fail();
        };
        syncBuiltinESMExports();
      }
      class Socket {
        static current;
        constructor(){Socket.current=this;this.handlers={};this.frames=[];queueMicrotask(()=>this.handlers.open({}));}
        addEventListener(name,fn){this.handlers[name]=fn;}
        send(raw){this.frames.push(JSON.parse(raw));}
        close(){}
      }
      const c=new Connector({url:'ws://fixture.invalid',WebSocket:Socket,token:'fixture-secret'});
      try {
        delete process.env.CRAFTMAX_KIT_TRACE;
        await c.open();
        if(phase==='out')enable();
        const pending=c.act('mc.stop','h_test',{}, {id:'stop-1',timeoutMs:500});
        const socket=Socket.current;
        assert.equal(socket.frames.length,1);
        assert.equal(socket.frames[0].method,'mc.stop');
        if(phase==='in')enable();
        const receipt={jsonrpc:'2.0',id:'stop-1',result:{status:'done',code:'stopped',note:'',evidence:{cancelled:null}}};
        assert.doesNotThrow(()=>socket.handlers.message({data:JSON.stringify(receipt)}));
        assert.deepEqual(await pending,receipt);
        assert.deepEqual(c.violations,[]);
        // Later traffic neither retries the failed sink nor repeats diagnostics.
        assert.doesNotThrow(()=>socket.handlers.message({data:JSON.stringify(receipt)}));
        assert.equal(socket.frames.length,1);
        assert.deepEqual(diagnostics,['{\"type\":\"trace_unavailable\",\"incomplete\":true,\"recordingDisabled\":true}\\n']);
        if(['write','partial-write','stderr','stderr-async'].includes(fault))assert.equal(attempts,1);
        if(fault==='partial-write')assert.equal(fs.readFileSync(file,'utf8').length,12);
        // Let a deferred stream error fire, then prove control still works.
        await new Promise(resolve=>setTimeout(resolve,10));
        const after=c.act('mc.stop','h_test',{}, {id:'stop-2',timeoutMs:500});
        socket.handlers.message({data:JSON.stringify({...receipt,id:'stop-2'})});
        assert.equal((await after).id,'stop-2');
        assert.equal(socket.frames.length,2);
        assert.equal(diagnostics.length,1);
      } finally {
        fs.appendFileSync=append;fs.statSync=stat;Object.defineProperty(process,'stderr',stderr);process.stderr.write=write;syncBuiltinESMExports();
        delete process.env.CRAFTMAX_KIT_TRACE;c.close();fs.rmSync(dir,{recursive:true,force:true});
      }
    `;
    const result=spawnSync(process.execPath,['--input-type=module','-e',script],{
      encoding:'utf8',env:{...process.env,TRACE_FAULT:fault,TRACE_PHASE:phase},timeout:5000,
    });
    assert.equal(result.status,0,result.stderr || String(result.error));
    assert.equal(result.stderr,'');
  });
}

// A real stderr pipe whose reader has gone away (EPIPE), with no stubbed write.
test('optional trace diagnostic on a closed stderr pipe cannot end the process',async()=>{
  const script=`
    import {trace} from ${JSON.stringify(new URL('../src/trace.mjs',import.meta.url).href)};
    process.stdin.once('data',()=>{
      trace('out',{id:'stop-1'});
      setTimeout(()=>{process.stdout.write('survived');process.exit(0);},100);
    });
    process.stdout.write('ready;');
  `;
  // '.' is a directory, so the trace append fails and the diagnostic is emitted.
  const child=spawn(process.execPath,['--input-type=module','-e',script],{env:{...process.env,CRAFTMAX_KIT_TRACE:'.'},timeout:5000});
  let stdout='';
  child.stdout.setEncoding('utf8').on('data',text=>{
    if(!stdout){child.stderr.destroy();child.stderr.once('close',()=>child.stdin.end('go'));}
    stdout+=text;
  });
  const code=await new Promise(resolve=>child.once('close',resolve));
  assert.equal(code,0);
  assert.equal(stdout,'ready;survived');
});

import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:net';
import {setImmediate} from 'node:timers/promises';
import {TlsSocket} from '../src/transport.mjs';
import {WebSocket,WebSocketServer} from 'ws';
import Ajv from 'ajv/dist/2020.js';
import {Connector,AgentSession,WireError,endpointConfig} from '../src/index.mjs';
const fixture=name=>JSON.parse(readFileSync(new URL(`../spec/v0.1/examples/valid/${name}.json`,import.meta.url))).message;
async function peer(t, respond, options = {}) {
  const server=new WebSocketServer({host:'127.0.0.1',port:0});
  await once(server,'listening');
  t.after(async()=>{for(const ws of server.clients)ws.terminate();await new Promise(r=>server.close(r));});
  const frames=[];
  let socket;
  server.on('connection',ws=>{
    socket=ws;
    ws.on('message',bytes=>{
      const m=JSON.parse(bytes);frames.push(m);
      const reply=respond?.(m) ?? fixture(m.method==='hello'?'hello.result':'result.done.mc.query.inventory');
      reply.id=m.id;ws.send(JSON.stringify(reply));
    });
  });
  const connector=new Connector({url:`ws://127.0.0.1:${server.address().port}`,token:'fixture',pace:true,...options});
  t.after(()=>connector.close());
  return {connector,frames,server,send:m=>socket.send(JSON.stringify(m))};
}
test('real SDK socket negotiates hello and operation-specific result without game dependencies',async t=>{
  const {connector,frames}=await peer(t);
  const hello=await connector.connect();assert.equal(hello.version,'0.1');
  assert.deepEqual(frames[0].params.extensions,['owner_snapshot_v1']);
  const response=await connector.act('mc.query','h_test',{what:'inventory'});
  assert.equal(response.result.status,'done');assert.ok(Array.isArray(response.result.evidence.inventory));
  assert.equal(connector.violations.length,0);assert.equal(frames.length,2);
  await assert.rejects(connector.open(),WireError);
});
test('SDK carries policy revision and never downgrades a refused evidence hello', async t => {
  const ok = await peer(t); await ok.connector.connect({policyRevision: 'sha-123'});
  assert.equal(ok.frames[0].params.policyRevision, 'sha-123');
  const denied = await peer(t, () => ({jsonrpc: '2.0', error: {code: -32602, message: 'Invalid params', data: {code: 'bad_args'}}}));
  await assert.rejects(denied.connector.connect({policyRevision: 'sha-123'}), /hello refused/);
  assert.equal(denied.frames.length, 1);
});
test('SDK retries strict legacy hello on the same loopback connection',async t=>{
  const schema=JSON.parse(readFileSync(new URL('../spec/v0.1/hello/params.json',import.meta.url)));
  delete schema.properties.extensions;
  const legacyHello=new Ajv().compile(schema);
  const {connector,frames,server}=await peer(t,m=>{
    if(m.method==='hello' && !legacyHello(m.params))
      return {jsonrpc:'2.0',error:{code:-32602,message:'Invalid params',data:{code:'bad_args'}}};
  });
  let connections=0;
  server.on('connection',()=>connections++);
  const hello=await connector.connect();
  assert.equal(hello.version,'0.1');
  assert.equal(hello.extensions,undefined);
  assert.ok(connector.pacer);
  assert.deepEqual(frames.map(m=>m.params),[
    {version:'0.1',token:'fixture',extensions:['owner_snapshot_v1']},
    {version:'0.1',token:'fixture'},
  ]);
  assert.notEqual(frames[0].id,frames[1].id);
  const response=await connector.act('mc.query','h_test',{what:'inventory'});
  assert.equal(response.result.status,'done');
  assert.equal(connections,1);
  assert.equal(connector.closing,false,'fallback closed the session');
  assert.equal(connector.closed,null);
  assert.equal(connector.waiters.length,0);
  assert.deepEqual(frames.map(m=>m.method),['hello','hello','mc.query']);
  assert.deepEqual(connector.violations,[]);
});

test('SDK can send a plain hello and does not retry authorization failures',async t=>{
  const plain=await peer(t);
  await plain.connector.connect({extensions:[]});
  assert.deepEqual(plain.frames.map(m=>m.params),[{version:'0.1',token:'fixture'}]);

  const denied=await peer(t,()=>({
    jsonrpc:'2.0',error:{code:-32001,message:'Unauthorized',data:{code:'unauthorized'}},
  }));
  await assert.rejects(denied.connector.connect(),/hello refused: Unauthorized/);
  assert.equal(denied.frames.length,1);
  assert.equal(denied.connector.pacer,null);
});

// behavior: sdk.failed-hello-teardown
// The adapter's side of one refused or unanswered negotiation: exactly one connection, closed by the client.
async function negotiation(t,respond) {
  const {connector,frames,server}=await peer(t,respond);
  const seen={connections:0};
  seen.closed=new Promise(resolve=>server.on('connection',ws=>{seen.connections++;ws.once('close',resolve);}));
  await drainTimers();
  return {connector,frames,seen};
}
// Earlier tests' socket teardown may still hold timers; start from none so any left behind is ours.
async function drainTimers() { while(timers()) await setImmediate(); }
async function assertTornDown(connector,seen) {
  assert.equal(await seen.closed,1000,'peer did not see a normal closure');
  assert.equal((await connector.whenClosed()).code,1000);
  await setImmediate();
  assert.equal(connector.ws.readyState,WebSocket.CLOSED);
  assert.equal(seen.connections,1);
  assert.equal(connector.waiters.length,0);
  assert.equal(connector.pacer,null);
  assert.equal(timers(),0,'negotiation left a timer behind');
  await assert.rejects(connector.open(),/single-session/);
}
const refusal=code=>({jsonrpc:'2.0',error:{code:code==='bad_args'?-32602:-32001,message:code,data:{code}}});

for(const [name,replies] of [['an unauthorized hello',['unauthorized']],['a refused plain-hello fallback',['bad_args','unauthorized']]]) {
  test(`${name} closes the socket and keeps the refusal`,{timeout:3000},async t=>{
    let n=0;
    const {connector,frames,seen}=await negotiation(t,()=>refusal(replies[n++]));
    await assert.rejects(connector.connect(),{name:'Error',message:'hello refused: unauthorized'});
    await assertTornDown(connector,seen);
    assert.equal(frames.length,replies.length,'hello was resent after the refusal');
  });
}

test('a silent hello closes the socket once its response deadline passes',{timeout:3000},async t=>{
  let heard;
  const received=new Promise(resolve=>{heard=resolve;});
  const {connector,frames,server}=await peer(t);
  server.removeAllListeners('connection');
  const seen={connections:0};
  seen.closed=new Promise(resolve=>server.on('connection',ws=>{
    seen.connections++;ws.once('close',resolve);
    ws.on('message',bytes=>{frames.push(JSON.parse(bytes));heard();});
  }));
  await drainTimers();
  t.mock.timers.enable({apis:['setTimeout']});
  const pending=watch(connector.connect());
  await received;
  t.mock.timers.tick(9999);await setImmediate();
  assert.equal(pending.length,0);
  assert.equal(connector.closed,null);
  t.mock.timers.tick(1);await setImmediate();
  assertWireRejection(pending,/^no matching message within 10000 ms$/);
  t.mock.timers.reset();
  await assertTornDown(connector,seen);
  assert.equal(frames.length,1,'hello was resent after the deadline');
});

test('a teardown fault does not replace the hello rejection',{timeout:3000},async t=>{
  const {connector}=await peer(t,()=>refusal('unauthorized'));
  const close=connector.close;
  connector.close=()=>{throw new Error('teardown failed');};
  try {await assert.rejects(connector.connect(),/hello refused: unauthorized/);}
  finally {connector.close=close;}
});

test('thin client suppresses every text surface through act, request and raw routes',async t=>{
  const {connector,frames}=await peer(t);await connector.connect();
  for(const op of ['mc.reply','menu.open','villager.say','villager.say_local']) {
    const args=fixture(`action.${op}`).params.args;
    await assert.rejects(connector.act(op,'h_test',args),/text_suppressed/);
    await assert.rejects(connector.request(op,{body:'h_test',deadline_s:10,args}),/text_suppressed/);
    await assert.rejects(connector.sendRaw({jsonrpc:'2.0',id:`raw-${op}`,method:op,params:{body:'h_test',deadline_s:10,args}}),/text_suppressed/);
  }
  assert.equal(frames.length,1,'suppressed text reached receiver');
});
test('session pumps wire events, selects body and retires request routing',async t=>{
  const {connector,send}=await peer(t);
  const session=await new AgentSession(connector,2).connect();t.after(()=>session.close());
  const appeared=fixture('event.body.appeared');send(appeared);
  const page=await session.events({op:'body.appeared',wait_s:2});
  assert.equal(page.events.length,1);assert.equal(session.body(),appeared.params.body);
  const result=await session.act('mc.query',undefined,{what:'inventory'});
  assert.equal(result.status,'done');assert.equal(connector.ops.size,1,'only hello routing should remain');
  const state=fixture('event.mc.state');state.params.body=appeared.params.body;
  send(state);send({...state,params:{...state.params,seq:state.params.seq+1}});
  await session.events({cursor:1,op:'mc.state',wait_s:2});
  await session.events({cursor:2,op:'mc.state',wait_s:2});
  assert.equal((await session.events()).truncated,true);
  const waiting=session.events({cursor:session.cursor,op:'mc.heard',wait_s:2});
  session.close();await assert.rejects(waiting,/closed/);
});
test('strict validation and disconnects reject pending reads; sessions never replay',async t=>{
  const {connector,send,frames}=await peer(t);await connector.connect();
  send({jsonrpc:'2.0',method:'not.an.event',params:{}});
  await assert.rejects(connector.next(m=>m.method==='not.an.event'),/off-spec/);
  connector.close();await connector.whenClosed();assert.equal(frames.length,1);
});
// No socket: the adapter stays silent unless the test hands next() a message itself.
function silentConnector(options = {}) {
  const socket=Object.assign(new EventTarget(),{sent:[],closes:0,send(raw){this.sent.push(raw);},close(){this.closes++;}});
  const connector=new Connector({url:'ws://silent.invalid',WebSocket:function(){return socket;},...options});
  const opened=connector.open();socket.dispatchEvent(new Event('open'));
  const receive=m=>socket.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(m)}));
  const disconnect=()=>socket.dispatchEvent(Object.assign(new Event('close'),{code:1006,reason:''}));
  return {connector,socket,opened,receive,disconnect};
}
const timers=()=>process.getActiveResourcesInfo().filter(r=>r==='Timeout').length;

test('timed-out reads release their waiters and leave a concurrent wait and the connection alone',async()=>{
  const {connector,socket,opened,receive}=silentConnector();await opened;
  const appeared=fixture('event.body.appeared');
  let delivered=0;
  const longer=connector.next(m=>m.method===appeared.method,{timeoutMs:5000}).then(m=>{delivered++;return m;});
  const [waiter]=connector.waiters;
  for(let i=0;i<3;i++) {
    await assert.rejects(connector.next(()=>false,{timeoutMs:5}),/no matching message within 5 ms/);
    assert.deepEqual(connector.waiters,[waiter]);
    await assert.rejects(connector.request('mc.stop',{body:'h_test'},{timeoutMs:5}),/no matching message within 5 ms/);
    assert.deepEqual(connector.waiters,[waiter]);
  }
  assert.equal(socket.sent.length,3,'a timed-out request was retried');
  assert.equal(socket.closes,0);assert.equal(connector.closed,null);
  receive(appeared);receive(appeared);
  assert.deepEqual(await longer,appeared);
  assert.equal(delivered,1);
  assert.deepEqual(connector.inbox,[appeared],'the second copy stays queued');
  assert.equal(connector.waiters.length,0);
});

test('every other settlement of a read releases its timer and waiter',async()=>{
  const {connector,opened,receive,disconnect}=silentConnector();await opened;
  const appeared=fixture('event.body.appeared');
  const idle=timers();
  const released=()=>{assert.equal(connector.waiters.length,0);assert.equal(timers(),idle);};
  const waiting=connector.next();receive(appeared);
  assert.deepEqual(await waiting,appeared);released();
  receive(appeared);
  assert.deepEqual(await connector.next(),appeared);released();
  receive(appeared);
  await assert.rejects(connector.next(()=>{throw new Error('bad predicate');}),/bad predicate/);released();
  connector.inbox.length=0;
  // A predicate that first throws on a later frame must not strand the waiter behind it.
  const throwing=connector.next(()=>{throw new Error('late bad predicate');}),behind=connector.next();
  receive(appeared);
  await assert.rejects(throwing,/late bad predicate/);
  assert.deepEqual(await behind,appeared);released();
  const pending=[connector.next(),connector.next(()=>false)];
  disconnect();
  for(const read of pending) await assert.rejects(read,/closed \(1006\) while waiting/);
  released();
  await assert.rejects(connector.next(),/closed \(1006\) while waiting/);released();
  assert.deepEqual(await connector.whenClosed(),{code:1006,reason:''});released();
});

// Records every settlement, so a read after one turn of the event loop cannot hang the test.
function watch(promise) {
  const seen=[];
  promise.then(value=>seen.push({value}),error=>seen.push({error}));
  return seen;
}
function assertWireRejection(seen,message) {
  assert.equal(seen.length,1,'still pending, or settled twice');
  assert.ok(seen[0].error instanceof WireError);
  assert.match(seen[0].error.message,message);
}
test('malformed JSON promptly rejects all pending strict reads and requests',async()=>{
  const {connector,socket,opened}=silentConnector();await opened;
  const idle=timers();
  const pending=[watch(connector.next()),watch(connector.next(()=>false)),
    watch(connector.request('mc.stop',{body:'h_test'}))];
  assert.equal(connector.waiters.length,3);
  assert.equal(socket.sent.length,1);
  socket.dispatchEvent(new MessageEvent('message',{data:'{'}));
  await setImmediate();
  for(const seen of pending) assertWireRejection(seen,/off-spec message: \/ not JSON/);
  assert.equal(connector.waiters.length,0);
  assert.equal(timers(),idle);
  assert.deepEqual(connector.inbox,[]);
  assert.equal(socket.closes,0);
});

test('non-strict reads ignore malformed JSON and accept the next valid frame',async()=>{
  const {connector,socket,opened,receive}=silentConnector({strict:false});await opened;
  const seen=watch(connector.next());
  socket.dispatchEvent(new MessageEvent('message',{data:'{'}));
  await setImmediate();
  assert.deepEqual(connector.violations,[{msg:'{',errors:['/ not JSON']}]);
  assert.deepEqual(seen,[]);
  assert.equal(connector.waiters.length,1);
  const appeared=fixture('event.body.appeared');
  receive(appeared);
  await setImmediate();
  assert.deepEqual(seen,[{value:appeared}]);
  assert.equal(connector.waiters.length,0);
});

// Like TlsSocket while connecting: close() emits close later, with neither open nor error.
function connectingConnector() {
  const socket=Object.assign(new EventTarget(),{sent:[],closes:0,send(raw){this.sent.push(raw);},close(code){this.closes++;queueMicrotask(()=>drop(code));}});
  const drop=(code=1006)=>socket.dispatchEvent(Object.assign(new Event('close'),{code,reason:''}));
  const connector=new Connector({url:'ws://silent.invalid',pace:true,token:'fixture',WebSocket:function(){return socket;}});
  return {connector,socket,drop};
}

for(const [name,code,cancel] of [['peer closure',1006,({drop})=>drop()],['caller cancellation',1000,({connector})=>connector.close()]]) {
  for(const method of ['open','connect']) {
    test(`${name} before open rejects ${method}() and pending reads once`,async()=>{
      const fixtureSocket=connectingConnector();
      const {connector,socket,drop}=fixtureSocket;
      const idle=timers();
      const pending=watch(connector[method]());
      const reads=[watch(connector.next()),watch(connector.next(()=>false))];
      cancel(fixtureSocket);
      await setImmediate();
      const closed=new RegExp(`closed \\(${code}\\)`);
      assertWireRejection(pending,new RegExp(`${closed.source} before open`));
      for(const read of reads) assertWireRejection(read,new RegExp(`${closed.source} while waiting`));
      // Late socket events neither settle again nor send hello.
      for(const event of ['open','error']) socket.dispatchEvent(new Event(event));
      drop();
      await setImmediate();
      for(const seen of [pending,...reads]) assert.equal(seen.length,1);
      assert.equal(socket.sent.length,0);
      assert.equal(socket.closes,code===1000?1:0);
      assert.equal(connector.waiters.length,0);
      assert.equal(timers(),idle);
      await assert.rejects(connector.open(),/single-session/);
    });
  }
}

test('closure after an ordinary open keeps open fulfilled and rejects pending reads',async()=>{
  const {connector,socket,drop}=connectingConnector();
  const idle=timers();
  const opened=watch(connector.open());
  socket.dispatchEvent(new Event('open'));
  await setImmediate();
  const reads=[watch(connector.next()),watch(connector.next(()=>false))];
  drop();
  await setImmediate();
  assert.deepEqual(opened,[{value:connector}]);
  for(const read of reads) assertWireRejection(read,/closed \(1006\) while waiting/);
  assert.equal(connector.waiters.length,0);
  assert.equal(timers(),idle);
  await assert.rejects(connector.open(),/single-session/);
});

test('close() while the shipped TLS transport is connecting rejects connect()',async t=>{
  // Accepts TCP and never answers the TLS handshake.
  const server=createServer();
  const accepted=[];
  server.on('connection',socket=>{accepted.push(socket);socket.on('error',()=>{});});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{for(const socket of accepted)socket.destroy();await new Promise(r=>server.close(r));});
  const connector=new Connector({url:`tls://127.0.0.1:${server.address().port}`,token:'fixture'});
  const connection=once(server,'connection');
  const pending=watch(connector.connect());
  await connection;
  assert.ok(connector.ws instanceof TlsSocket);
  assert.equal(connector.ws.readyState,0);
  const closed=once(connector.ws,'close'); // once() also rejects if the socket emits error
  connector.close();
  await closed;
  await setImmediate();
  assertWireRejection(pending,/closed \(1000\) before open/);
});

// Keep the production deadline assertion separate from the short real-network proof.
function shortHandshake(deadline = 100) {
  return class extends WebSocket {
    constructor(url, options) {
      super(url,{...options,handshakeTimeout:options.handshakeTimeout===undefined?undefined:deadline});
      this.configuredDeadline=options.handshakeTimeout;
    }
  };
}

for(const method of ['open','connect','session']) {
  for(const cancel of [false,true]) {
    test(`WebSocket opening ${cancel?'cancellation':'deadline'} bounds ${method} without hello or retry`,{timeout:3000},async t=>{
      // Accept and consume the HTTP Upgrade request, but never answer it.
      const server=createServer();
      const sockets=new Set();
      const chunks=[];
      let connections=0;
      server.on('connection',socket=>{
        connections++;sockets.add(socket);
        socket.on('data',data=>chunks.push(data.toString()));
        socket.on('error',()=>{});
      });
      server.listen(0,'127.0.0.1');await once(server,'listening');
      t.after(async()=>{for(const socket of sockets)socket.destroy();await new Promise(r=>server.close(r));});
      const connector=new Connector({url:`ws://127.0.0.1:${server.address().port}`,WebSocket:shortHandshake(cancel?1000:100)});
      t.after(()=>connector.close());
      const session=method==='session'?new AgentSession(connector):null;
      const connection=once(server,'connection');
      const idle=timers();
      const pending=watch(session?session.connect():connector[method]());
      const [socket]=await connection;
      const remoteClosed=once(socket,'close');
      const ws=connector.ws;
      // Register close directly: ws emits error and close in the same turn.
      const localClosed=new Promise(resolve=>ws.once('close',resolve));
      const request=ws._req;
      const reads=[watch(connector.next()),watch(connector.next(()=>false))];
      if(cancel)connector.close();
      await remoteClosed;await localClosed;await setImmediate();
      assertWireRejection(pending,cancel?/cannot connect|closed .* before open/:/cannot connect/);
      for(const read of reads)assertWireRejection(read,/closed .* while waiting/);
      assert.equal(ws.configuredDeadline,10_000);
      assert.equal(ws.readyState,WebSocket.CLOSED);
      assert.equal(request.destroyed,true,'pending HTTP request survived');
      assert.equal(request.socket.destroyed,true,'opening socket survived');
      assert.equal(connector.n,0,'hello was issued');
      assert.equal(connector.waiters.length,0);
      await assert.rejects(connector.open(),/single-session/);
      // Deliberately hostile late delivery through the same event API as ws.
      ws.emit('open');ws.emit('error',new Error('late'));ws.emit('close',1006,Buffer.alloc(0));
      await setImmediate();
      for(const seen of [pending,...reads])assert.equal(seen.length,1);
      assert.equal(connector.n,0);
      assert.equal(connections,1);
      assert.equal(timers(),idle,'opening left a deadline behind');
      if(!cancel)assert.match(chunks.join(''),/^GET .*HTTP\/1\.1\r\n/);
      assert.ok(chunks.every(chunk=>!chunk.includes('hello')));
    });
  }
}

test('successful WebSocket upgrade clears its opening deadline and keeps hello usable',{timeout:3000},async t=>{
  const {connector,frames}=await peer(t,undefined,{WebSocket:shortHandshake(1000)});
  await connector.connect();
  assert.equal(connector.ws._req,null,'upgrade retained its HTTP request');
  assert.equal(connector.ws._socket.timeout,0,'upgrade retained its opening timeout');
  assert.equal(connector.closed,null);
  assert.equal(frames.length,1);
  assert.equal((await connector.act('mc.query','h_test',{what:'inventory'})).result.status,'done');
});

test('session close retains the first fault and reaches waiters after cleanup callbacks throw',async()=>{
  const fault=new Error('connector cleanup failed');
  const session=new AgentSession({close(){throw fault;}});
  session.listeners.add(()=>{throw new Error('diagnostic callback failed');});
  let notified=false;
  const waiting=session.events({wait_s:2});
  session.listeners.add(()=>{notified=true;});
  assert.doesNotThrow(()=>session.close());
  await assert.rejects(waiting,error=>error===fault);
  assert.equal(notified,true);
  assert.equal(session.closed,true);
  assert.throws(()=>session.check(),error=>error===fault);
});

// Every variable endpointConfig reads is cleared for the test and restored after it.
function isolateEndpointEnv(t) {
  const keys=['MC_HOST','ADAPTER_PORT','ADAPTER_TOKEN','ADAPTER_TOKEN_FILE','ADAPTER_AUTH','ADAPTER_CA_FILE','ADAPTER_CERT_FILE','ADAPTER_KEY_FILE','CRAFTMAX_TRANSPORT','CRAFTMAX_PROXY_URL'];
  const saved=keys.map(key=>[key,process.env[key]]);
  t.after(()=>{for(const [key,value] of saved) if(value===undefined) delete process.env[key]; else process.env[key]=value;});
  for(const key of keys) delete process.env[key];
  process.env.ADAPTER_TOKEN='fixture';
}

test('endpointConfig brackets IPv6 literals once in the URL it builds',t=>{
  isolateEndpointEnv(t);
  const hosts=[
    ['::1','[::1]'],['[::1]','[::1]'],['2001:db8::2','[2001:db8::2]'],['[2001:db8::2]','[2001:db8::2]'],
    ['127.0.0.1','127.0.0.1'],['adapter.example.test','adapter.example.test'],
  ];
  for(const transport of ['ws','wss','tls']) for(const source of ['environment','config']) for(const [host,hostname] of hosts) {
    if(source==='environment') process.env.MC_HOST=host; else delete process.env.MC_HOST;
    const {url}=endpointConfig({transport,port:4321,...(source==='config'?{host}:{})});
    const label=`${transport} ${source} ${host}`;
    assert.equal(url,`${transport}://${hostname}:4321`,label);
    const parsed=new URL(url);
    assert.deepEqual([parsed.protocol,parsed.hostname,parsed.port],[`${transport}:`,hostname,'4321'],label);
  }
});

test('an explicit URL still wins over an IPv6 host',t=>{
  isolateEndpointEnv(t);
  process.env.MC_HOST='::1';
  const config={host:'2001:db8::2',url:'wss://config.example.test:1111/path'};
  assert.equal(endpointConfig(config).url,config.url);
  process.env.CRAFTMAX_PROXY_URL='ws://[2001:db8::3]:2222/proxy';
  assert.equal(endpointConfig(config).url,process.env.CRAFTMAX_PROXY_URL);
});

// behavior: sdk.settled-operation-bound
// behavior: sdk.pending-operation-validation
// Far more settled requests than a connection remembers (1024).
const many=1100;
const wrongResult=id=>({...fixture('result.done.mc.query.inventory'),id});

test('a direct Connector bounds what it keeps of timed-out, failed and answered requests',async t=>{
  const {connector,socket,opened,receive}=silentConnector();await opened;
  connector.strict=false; // a violation must not reject the request still waiting
  t.mock.timers.enable({apis:['setTimeout']});
  const stop=(id,timeoutMs=5)=>connector.request('mc.stop',{body:'h_test'},{id,timeoutMs});
  const pending=watch(stop('pending',60_000));
  const lost=Array.from({length:many},(_,i)=>watch(stop(`lost-${i}`)));
  assert.equal(connector.ops.size,many+1,'a waiting request was forgotten');
  t.mock.timers.tick(5);await setImmediate();
  for(const seen of lost) assertWireRejection(seen,/no matching message/);
  assert.equal(connector.ops.size,1025);
  assert.equal(connector.ops.has('pending'),true);
  assert.equal(socket.sent.length,many+1,'a timed-out request was retried');
  // A late response to a remembered request is still checked against its op.
  receive(wrongResult(`lost-${many-1}`));
  assert.equal(connector.violations.length,1);
  connector.violations.length=0;connector.inbox.length=0;
  receive({jsonrpc:'2.0',id:'pending',error:{code:-32602,message:'Invalid params',data:{code:'bad_args'}}});
  await setImmediate();
  assert.equal(pending[0].value.id,'pending');
  assert.equal(connector.ops.size,1024);

  socket.send=()=>{throw new Error('socket failed');};
  for(let i=0;i<many;i++) assert.throws(()=>stop(`unsent-${i}`),/socket failed/);
  assert.equal(connector.ops.size,1024);
  socket.send=raw=>queueMicrotask(()=>receive({jsonrpc:'2.0',id:JSON.parse(raw).id,error:{code:-32602,message:'Invalid params',data:{code:'bad_args'}}}));
  for(let i=0;i<many;i++) await stop(`answered-${i}`);
  assert.equal(connector.ops.size,1024);
  assert.deepEqual(connector.violations,[]);

  socket.send=()=>{};
  for(let i=0;i<many;i++) connector.sendRaw({jsonrpc:'2.0',id:`raw-${i}`,method:'mc.stop',params:{body:'h_test'}});
  assert.equal(connector.ops.size,1024);
});

// behavior: sdk.late-response-validation-window
test('late responses use op validation inside the window and shape validation after eviction',async()=>{
  const {connector,socket,opened,receive}=silentConnector();await opened;
  const raw=id=>connector.sendRaw({jsonrpc:'2.0',id,method:'mc.stop',params:{body:'h_test'}});
  raw('oldest');
  for(let i=0;i<1023;i++) raw(`window-${i}`);
  receive(wrongResult('oldest'));
  assert.equal(connector.violations.length,1,'the oldest retained ID must still use its op');
  connector.violations.length=0;connector.inbox.length=0;
  raw('evicts-oldest');
  assert.equal(connector.ops.has('oldest'),false);
  receive(wrongResult('oldest'));
  assert.deepEqual(await connector.next(),wrongResult('oldest'));
  assert.equal(connector.violations.length,0,'an evicted ID uses generic shape validation');
  receive({jsonrpc:'2.0',id:'oldest',result:{status:'not-a-status'}});
  await assert.rejects(connector.next(),/off-spec/);
  assert.equal(socket.sent.length,1025,'late responses must never cause retries');
});

// behavior: sdk.text-id-retention-fence
test('text may reuse evicted non-text IDs but used text IDs remain fenced after churn',async t=>{
  const {connector,socket,opened,receive}=silentConnector({
    textSafety:{root:'fixture',context:()=>({owner:'fixture-owner'})},
  });await opened;
  t.mock.timers.enable({apis:['setTimeout']});
  connector.hello=fixture('hello.result').result;
  // Authenticated host-gate fixture: exercise real SDK admission and issuance,
  // not moderation policy (the thin SDK has no policy implementation).
  connector.createTextGate=()=>({send:async(action,context,send)=>{
    context();await send(action);return {sent:true};
  }});
  const raw=id=>connector.sendRaw({jsonrpc:'2.0',id,method:'mc.stop',params:{body:'h_test'}});
  const text=()=>connector.request('mc.reply',fixture('action.mc.reply').params,{id:'reusable'});
  raw('reusable');
  await assert.rejects(text(),/text request IDs cannot be reused/);
  assert.equal(socket.sent.length,1);
  // Never move the pacer clock backwards: subprocess fault probes can make
  // performance.now() exceed an arbitrary absolute fake-clock starting value.
  let now=connector.pacer.now()+1000;
  connector.pacer.now=()=>now;
  for(let i=0;i<1024;i++) raw(`before-${i}`);
  assert.equal(connector.ops.has('reusable'),false);
  t.mock.timers.tick(1000);
  const pending=watch(text());await setImmediate();
  assert.equal(JSON.parse(socket.sent.at(-1)).method,'mc.reply');
  receive({...fixture('result.done.mc.reply'),id:'reusable'});
  await setImmediate();
  assert.equal(pending.length,1);assert.equal(pending[0].value.result.code,'shown');
  for(let i=0;i<1024;i++) raw(`after-${i}`);
  assert.equal(connector.ops.has('reusable'),false);
  now+=1000;
  t.mock.timers.tick(1000);
  await assert.rejects(text(),/text request IDs cannot be reused/);
  assert.throws(()=>raw('reusable'),/text request IDs cannot be reused/);
  assert.equal(socket.sent.length,2050,'text reuse must neither send nor retry');
  assert.deepEqual(connector.violations,[]);
});

test('overlapping non-text IDs stay pinned until every request instance settles',async t=>{
  const {connector,socket,opened,receive}=silentConnector();await opened;
  t.mock.timers.enable({apis:['setTimeout']});
  const stop=(id,timeoutMs)=>connector.request('mc.stop',{body:'h_test'},{id,timeoutMs});
  const first=watch(stop('shared',5));
  const second=watch(stop('shared',60_000));
  t.mock.timers.tick(5);await setImmediate();
  assertWireRejection(first,/no matching message/);
  assert.equal(second.length,0);
  // Raw sends and failed sends with the same ID must not unpin the waiter either.
  connector.sendRaw({jsonrpc:'2.0',id:'shared',method:'mc.stop',params:{body:'h_test'}});
  socket.send=()=>{throw new Error('socket failed');};
  assert.throws(()=>stop('shared',5),/socket failed/);
  for(let i=0;i<many;i++) assert.throws(()=>stop(`churn-${i}`,5),/socket failed/);
  assert.equal(connector.ops.get('shared'),'mc.stop','a pending ID was evicted');
  assert.equal(connector.ops.size,1025);
  receive(wrongResult('shared'));
  await setImmediate();
  assertWireRejection(second,/off-spec/);
  assert.equal(connector.violations.length,1,'pending response lost operation validation');
  assert.equal(connector.ops.size,1024);
});

// behavior: sdk.pending-operation-validation
for(const overlap of ['raw','failed request','failed raw']) {
  test(`${overlap} with a different operation cannot replace pending response validation`,async t=>{
    const {connector,socket,opened,receive}=silentConnector();await opened;
    t.after(()=>connector.close());
    const pending=watch(connector.request('mc.stop',{body:'h_test'},{id:'shared'}));
    const originalSend=socket.send;
    let attempts=0;
    socket.send=function(raw){
      attempts++;
      if(overlap.startsWith('failed')) throw new Error('socket failed');
      originalSend.call(this,raw);
    };
    const query=()=>overlap==='failed request'
      ? connector.request('mc.query',{body:'h_test',args:{what:'inventory'}},{id:'shared'})
      : connector.sendRaw({jsonrpc:'2.0',id:'shared',method:'mc.query',params:{body:'h_test',args:{what:'inventory'}}});
    if(overlap==='failed request') assert.throws(query,/pending request ID belongs to another operation/);
    else if(overlap==='failed raw') assert.throws(query,/socket failed/);
    else query();
    assert.equal(attempts,overlap==='failed request'?0:1,'an overlapping send was retried or misrouted');
    assert.equal(connector.ops.get('shared'),'mc.stop','pending operation was replaced');
    socket.send=originalSend;
    for(let i=0;i<many;i++) connector.sendRaw({jsonrpc:'2.0',id:`churn-${i}`,method:'mc.stop',params:{body:'h_test'}});
    assert.equal(connector.ops.get('shared'),'mc.stop','pending operation was evicted');
    assert.equal(connector.ops.size,1025);
    receive(wrongResult('shared'));
    await setImmediate();
    assertWireRejection(pending,/off-spec/);
    assert.equal(connector.violations.length,1,'inventory resolved a pending stop');
    assert.equal(connector.ops.size,1024);
  });
}

test('AgentSession requests that time out or are cut off do not accumulate',async t=>{
  const {connector,socket,opened,receive,disconnect}=silentConnector();await opened;
  const session=new AgentSession(connector);
  t.mock.timers.enable({apis:['setTimeout']});
  const stop=()=>watch(session.request('mc.stop','h_test',{},1));
  const lost=Array.from({length:many},stop);
  t.mock.timers.tick(6000);await setImmediate();
  for(const seen of lost) assertWireRejection(seen,/no matching message within 6000 ms/);
  assert.equal(connector.ops.size,1024);
  assert.equal(socket.sent.length,many,'a timed-out request was retried');
  receive(wrongResult(JSON.parse(socket.sent.at(-1)).id));
  assert.equal(connector.violations.length,1,'late response lost its op');
  connector.violations.length=0;connector.inbox.length=0;
  const cut=Array.from({length:many},stop);
  disconnect();await setImmediate();
  for(const seen of cut) assertWireRejection(seen,/closed \(1006\) while waiting/);
  assert.equal(connector.ops.size,1024);
});

// behavior: sdk.inbox-budget
for (const strict of [true, false]) {
  test(`unread valid notifications overflow terminally (strict=${strict})`, async () => {
    const {connector,socket,opened,receive}=silentConnector({strict});await opened;
    const idle=timers();
    const pending=[watch(connector.next(()=>false)),watch(connector.act('mc.stop','h_test'))];
    const appeared=fixture('event.body.appeared'),state=fixture('event.mc.state');
    for(let i=0;i<1024;i++)receive(i%2?state:appeared);
    assert.equal(connector.inbox.length,1024);
    assert.equal(connector.closing,false);
    receive(state);
    await setImmediate();
    for(const seen of pending)assertWireRejection(seen,/^adapter inbox overflow/);
    const fault=pending[0][0].error;
    assert.equal(pending[1][0].error,fault);
    assert.equal(socket.closes,1,'teardown must start before a close event');
    assert.equal(connector.closed,null,'fixture deliberately delays close');
    assert.deepEqual(connector.inbox,[]);
    assert.equal(connector.waiters.length,0);assert.equal(timers(),idle);
    for(let i=0;i<3000;i++)receive(state);
    socket.dispatchEvent(new MessageEvent('message',{data:'{'}));
    await assert.rejects(connector.next(),error=>error===fault);
    await assert.rejects(connector.act('mc.stop','h_test'),error=>error===fault);
    await assert.rejects(connector.request('mc.stop',{body:'h_test'}),error=>error===fault);
    await assert.rejects(connector.sendRaw({jsonrpc:'2.0',id:'after',method:'mc.stop',params:{body:'h_test'}}),error=>error===fault);
    await assert.rejects(connector.open(),/single-session/);
    assert.deepEqual(connector.inbox,[]);assert.deepEqual(connector.violations,[]);
    assert.equal(socket.sent.length,1,'overflow must neither send nor replay');
  });
}

test('aggregate bytes include legal frame whitespace and are released by predicate reads',async()=>{
  const {connector,socket,opened,receive}=silentConnector();await opened;
  const message=fixture('event.mc.state');
  const json=JSON.stringify(message);
  const raw=json+' '.repeat(1024*1024-Buffer.byteLength(json));
  const frame=()=>socket.dispatchEvent(new MessageEvent('message',{data:raw}));
  for(let i=0;i<8;i++)frame();
  assert.equal(connector.inbox.length,8);assert.equal(connector.closing,false);
  await connector.next();frame(); // exactly eight MiB again
  assert.equal(connector.inbox.length,8);assert.equal(connector.closing,false);
  frame();
  await assert.rejects(connector.next(),/adapter inbox overflow/);
  assert.equal(socket.closes,1);assert.deepEqual(connector.inbox,[]);
  receive(message);assert.deepEqual(connector.inbox,[]);
});

test('unmatched and late receipts share the inbox budget, including paced waiters',async t=>{
  const {connector,socket,opened,receive}=silentConnector({pace:true});await opened;
  t.mock.timers.enable({apis:['setTimeout']});
  connector.hello=fixture('hello.result').result;
  // Negotiate the real pacer through a successful hello on this injected socket.
  const {ActionPacer}=await import('../src/client.mjs');
  connector.pacer=new ActionPacer(connector.hello.limits);
  const lost=watch(connector.request('mc.stop',{body:'h_test'},{id:'late',timeoutMs:1}));
  t.mock.timers.tick(1);await setImmediate();assertWireRejection(lost,/no matching/);
  const pending=[watch(connector.act('mc.stop','h_test',{}, {id:'active'})),
    watch(connector.act('mc.stop','h_test',{}, {id:'queued'}))];
  const sent=socket.sent.length;
  const receipt=fixture('result.done.mc.stop');
  for(let i=0;i<1024;i++)receive({...receipt,id:i%2?'late':`unknown-${i}`});
  assert.equal(connector.inbox.length,1024);assert.deepEqual(connector.violations,[]);
  receive({...receipt,id:'active'}); // no successful outcome on an overflowing receipt
  await setImmediate();
  for(const seen of pending)assertWireRejection(seen,/adapter inbox overflow/);
  assert.equal(connector.pacer.queue.length,0);assert.equal(connector.waiters.length,0);
  t.mock.timers.tick(60_000);await setImmediate();
  assert.equal(socket.sent.length,sent);assert.deepEqual(connector.inbox,[]);
});

test('large individually legal UTF-8 payloads hit the byte budget before the count budget',async()=>{
  const {connector,socket,opened}=silentConnector();await opened;
  const message=fixture('error.bad_args');
  message.error.message='界'.repeat(1000);
  const json=JSON.stringify(message);
  const raw=json+' '.repeat(750_000-json.length);
  assert.ok(Buffer.byteLength(raw)<1024*1024);
  const receive=()=>socket.dispatchEvent(new MessageEvent('message',{data:raw}));
  for(let i=0;i<11;i++)receive();
  assert.equal(connector.inbox.length,11);assert.equal(connector.violations.length,0);
  receive();
  await assert.rejects(connector.next(),/adapter inbox overflow/);
  assert.equal(socket.closes,1);assert.deepEqual(connector.inbox,[]);
});

test('below budget next preserves unmatched messages and first-match ordering',async()=>{
  const {connector,opened,receive}=silentConnector();await opened;
  const a=fixture('event.body.appeared'),b=fixture('event.mc.state');
  receive(a);receive(b);receive(a);
  assert.deepEqual(await connector.next(m=>m.method===b.method),b);
  assert.deepEqual(connector.inbox,[a,a]);
  assert.deepEqual(await connector.next(),a);assert.deepEqual(await connector.next(),a);
  for(let i=0;i<1100;i++){receive(b);await connector.next();}
  assert.equal(connector.closing,false);assert.deepEqual(connector.inbox,[]);
});

test('overflow fences synchronous teardown ingress even when close throws',async()=>{
  const {connector,socket,opened,receive}=silentConnector();await opened;
  const message=fixture('event.mc.state');
  socket.close=()=>{socket.closes++;receive(message);throw Error('teardown fault');};
  for(let i=0;i<1024;i++)receive(message);
  const waiting=watch(connector.next(()=>{receive(message);return true;}));
  await setImmediate();
  assertWireRejection(waiting,/adapter inbox overflow/);
  assert.equal(socket.closes,1);assert.deepEqual(connector.inbox,[]);
});

// behavior: sdk.open-cancellation
// Deliberately never emits close from close(): cancellation cannot depend on teardown.
function delayedOpening(url) {
  const socket=Object.assign(new EventTarget(),{sent:[],closes:0,
    send(raw){this.sent.push(JSON.parse(raw));},close(){this.closes++;}});
  let constructions=0;
  const options=url.startsWith('tls:')
    ? {socketFactory:()=>{constructions++;return socket;}}
    : {WebSocket:function(){constructions++;return socket;}};
  const connector=new Connector({url,...options});
  const emit=name=>socket.dispatchEvent(name==='close'
    ? Object.assign(new Event(name),{code:1000,reason:''}) : new Event(name));
  return {connector,socket,emit,count:()=>constructions};
}

for(const url of ['ws://fixture.invalid','wss://fixture.invalid','tls://fixture.invalid']) {
  for(const method of ['open','connect']) {
    test(`${url} pre-closed Connector rejects ${method} without constructing a socket`,async()=>{
      const {connector,count}=delayedOpening(url);
      const idle=timers();
      connector.close();
      const pending=watch(connector[method]());
      await setImmediate();
      assertWireRejection(pending,/closed .* before open/);
      await assert.rejects(connector.open(),/closed|single-session/);
      assert.throws(()=>connector.act('mc.stop','h_test'),WireError);
      assert.equal(count(),0);
      assert.equal(connector.n,1,'only the explicitly attempted action allocates an ID');
      assert.equal(connector.waiters.length,0);
      assert.equal(timers(),idle);
    });
    test(`${url} cancellation promptly rejects ${method} before delayed close and ignores late open`,async()=>{
      const {connector,socket,emit,count}=delayedOpening(url);
      const idle=timers();
      // Track the temporary listener, and retain its callback to simulate delivery
      // that was already queued when removeEventListener ran.
      const add=socket.addEventListener.bind(socket),remove=socket.removeEventListener.bind(socket);
      const opens=new Set();let lateOpen;
      socket.addEventListener=(name,fn,options)=>{if(name==='open'){opens.add(fn);lateOpen=fn;}add(name,fn,options);};
      socket.removeEventListener=(name,fn)=>{if(name==='open')opens.delete(fn);remove(name,fn);};
      const pending=watch(connector[method]());
      assert.equal(count(),1);assert.equal(opens.size,1);
      connector.close();
      await setImmediate();
      assertWireRejection(pending,/closed \(1000\) before open/);
      assert.equal(connector.closed,null,'test must not yet deliver close');
      assert.equal(opens.size,0,'opening listener survived cancellation');
      const original=pending[0].error;
      lateOpen();emit('open');emit('error');
      await setImmediate();
      assert.deepEqual(pending,[{error:original}]);
      assert.equal(connector.n,0,'late open issued hello');
      assert.throws(()=>connector.act('mc.stop','h_test'),WireError);
      await assert.rejects(connector.connect(),/single-session/);
      emit('close');emit('open');emit('error');
      await setImmediate();
      assert.deepEqual(pending,[{error:original}]);
      assert.equal(socket.sent.length,0,'cancelled session sent hello or an action');
      assert.equal(socket.closes,1);assert.equal(count(),1);
      assert.equal(connector.waiters.length,0);assert.equal(timers(),idle);
    });
  }
  test(`${url} ordinary injectable opening still fulfills once and permits writes`,async()=>{
    const {connector,socket,emit,count}=delayedOpening(url);
    const idle=timers(),pending=watch(connector.open());
    emit('open');await setImmediate();
    assert.deepEqual(pending,[{value:connector}]);
    connector.sendRaw({jsonrpc:'2.0',id:'stop-control',method:'mc.stop',params:{body:'h_test'}});
    assert.equal(socket.sent.length,1);assert.equal(count(),1);
    connector.close();emit('error');emit('close');emit('open');await setImmediate();
    assert.deepEqual(pending,[{value:connector}]);assert.equal(timers(),idle);
  });
}

test('opening failure keeps its first rejection when cancellation and late open follow',async()=>{
  const {connector,socket,emit}=delayedOpening('ws://fixture.invalid');
  const idle=timers(),pending=watch(connector.connect());
  emit('error');connector.close();emit('open');emit('close');
  await setImmediate();
  assertWireRejection(pending,/^cannot connect to ws:\/\/fixture.invalid$/);
  assert.equal(socket.sent.length,0);assert.equal(connector.n,0);
  assert.equal(connector.waiters.length,0);assert.equal(timers(),idle);
});

test('a socket constructor failure remains the original error and cannot be retried',async()=>{
  const original=new Error('constructor failed');let constructions=0;
  const connector=new Connector({url:'ws://fixture.invalid',WebSocket:function(){constructions++;throw original;}});
  await assert.rejects(connector.open(),error=>error===original);
  connector.close();
  await assert.rejects(connector.open(),/single-session/);
  assert.equal(constructions,1);
});
