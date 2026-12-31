// behavior: sdk.receipt-size-limit
// Offline loopback WS/WSS: adapter messages are bounded at one MiB on every production socket.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import https from 'node:https';
import tls from 'node:tls';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {WebSocketServer} from 'ws';
import {Connector} from '../src/client.mjs';
import {networkSocket} from '../src/transport.mjs';

const LIMIT=1_048_576;
const fixture=name=>JSON.parse(readFileSync(new URL(`../spec/v0.1/examples/valid/${name}.json`,import.meta.url))).message;
/** A valid JSON message padded with insignificant whitespace to an exact byte size. */
function sized(message,bytes){
  const json=Buffer.from(JSON.stringify(message));
  return Buffer.concat([json,Buffer.alloc(bytes-json.length,' ')]);
}
function sendText(ws,data,fragments){
  if(!fragments)return ws.send(data,{binary:false});
  const half=Math.ceil(data.length/2);
  ws.send(data.subarray(0,half),{binary:false,fin:false});
  ws.send(data.subarray(half),{binary:false,fin:true});
}
// One throwaway self-signed loopback certificate for the whole file; nothing is committed.
let certificateCache;
function certificate(){
  if(certificateCache)return certificateCache;
  const dir=mkdtempSync(join(tmpdir(),'craftmax-receipt-'));
  try{
    const key=join(dir,'key.pem'),cert=join(dir,'cert.pem');
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
    return certificateCache={key:readFileSync(key),cert:readFileSync(cert)};
  }finally{rmSync(dir,{recursive:true,force:true});}
}
async function listen(t,scheme,onConnection){
  const credentials=scheme==='wss'?certificate():undefined;
  const web=credentials&&https.createServer(credentials);
  const server=new WebSocketServer(web?{server:web}:{host:'127.0.0.1',port:0});
  server.on('connection',onConnection);
  if(web)web.listen(0,'127.0.0.1');
  await once(web??server,'listening');
  t.after(async()=>{
    for(const ws of server.clients)ws.terminate();
    await new Promise(resolve=>server.close(resolve));
    if(web)await new Promise(resolve=>web.close(resolve));
  });
  const {port}=/** @type {import('node:net').AddressInfo} */((web??server).address());
  return {url:`${scheme}://127.0.0.1:${port}`,tls:credentials?{ca:credentials.cert}:{}};
}

// behavior: sdk.websocket-text-only
for(const scheme of ['ws','wss'])for(const phase of ['hello','query']){
  test(`${scheme}: binary ${phase} response fails strict reads before receipt delivery`,{timeout:5000},async t=>{
    const requests=[];
    const endpoint=await listen(t,scheme,ws=>{
      ws.on('message',data=>{
        const request=JSON.parse(data.toString());
        requests.push(request.method);
        const hello=request.method==='hello';
        const reply={...fixture(hello?'hello.result':'result.done.mc.query.inventory'),id:request.id};
        // Schema-valid JSON, with a credential-like payload that must not leak.
        const bytes=Buffer.from(JSON.stringify(reply)+' \tfixture-private-payload'.replace('fixture-private-payload',''));
        const binary=(phase==='hello')===hello;
        ws.send(bytes,{binary});
        // A subsequent valid text response must not revive the refused session.
        if(binary)ws.send(JSON.stringify(reply));
      });
    });
    const connector=new Connector({...endpoint,token:'fixture-private-credential'});
    t.after(()=>connector.close());
    if(phase==='query')await connector.connect();
    const read=connector.next(()=>false,{timeoutMs:3000});
    const started=performance.now();
    const pending=phase==='hello'?connector.connect():connector.act('mc.query','h_test',{what:'inventory'},{timeoutMs:3000});
    const expected='adapter sent an off-spec message: / binary WebSocket message forbidden\nnull';
    await Promise.all([assert.rejects(pending,{name:'Error',message:expected}),assert.rejects(read,{name:'Error',message:expected})]);
    assert.ok(performance.now()-started<1500,'refusal must not wait for request timeout');
    assert.deepEqual(connector.inbox,[]);
    assert.deepEqual(connector.violations,[{msg:null,errors:['/ binary WebSocket message forbidden']}]);
    assert.equal(connector.waiters.length,0);
    await connector.whenClosed({timeoutMs:1500});
    assert.deepEqual(requests,phase==='hello'?['hello']:['hello','mc.query']);
  });
}

for(const scheme of ['ws','wss'])for(const fragments of [false,true]){
  test(`${scheme}: ${fragments?'fragmented':'single'} text hello and query remain valid`,{timeout:5000},async t=>{
    const endpoint=await listen(t,scheme,ws=>ws.on('message',data=>{
      const request=JSON.parse(data.toString());
      const reply={...fixture(request.method==='hello'?'hello.result':'result.done.mc.query.inventory'),id:request.id};
      sendText(ws,Buffer.from(JSON.stringify(reply)),fragments);
    }));
    const connector=new Connector({...endpoint,token:'fixture'});
    t.after(()=>connector.close());
    await connector.connect();
    assert.equal((await connector.act('mc.query','h_test',{what:'inventory'})).result.status,'done');
    assert.deepEqual(connector.violations,[]);
  });
}

test('NDJSON/TLS Buffer hello and query remain valid',{timeout:5000},async t=>{
  const credentials=certificate(),sockets=new Set(),requests=[];
  const server=tls.createServer(credentials,socket=>{
    sockets.add(socket);
    socket.on('close',()=>sockets.delete(socket));
    let pending='';
    socket.on('data',data=>{
      pending+=data.toString();
      let end;
      while((end=pending.indexOf('\n'))>=0){
        const request=JSON.parse(pending.slice(0,end));
        pending=pending.slice(end+1);
        requests.push(request.method);
        const reply={...fixture(request.method==='hello'?'hello.result':'result.done.mc.query.inventory'),id:request.id};
        const bytes=Buffer.from(JSON.stringify(reply)+'\n');
        socket.write(bytes.subarray(0,8));
        socket.write(bytes.subarray(8));
      }
    });
  });
  t.after(async()=>{
    for(const socket of sockets)socket.destroy();
    await new Promise(resolve=>server.close(resolve));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const connector=new Connector({url:`tls://127.0.0.1:${server.address().port}`,tls:{ca:credentials.cert},token:'fixture'});
  t.after(()=>connector.close());
  await connector.connect();
  assert.equal((await connector.act('mc.query','h_test',{what:'inventory'})).result.status,'done');
  assert.deepEqual(connector.violations,[]);
  assert.deepEqual(requests,['hello','mc.query']);
});

const cases=[
  {name:'a message exactly at the limit',bytes:LIMIT,fragments:false,accepted:true},
  {name:'fragments that total the limit',bytes:LIMIT,fragments:true,accepted:true},
  {name:'a message one byte over the limit',bytes:LIMIT+1,fragments:false,accepted:false},
  {name:'fragments that only together exceed the limit',bytes:LIMIT+1,fragments:true,accepted:false},
];
for(const scheme of ['ws','wss'])for(const {name,bytes,fragments,accepted} of cases){
  test(`${scheme} Connector: ${name}`,{timeout:10_000},async t=>{
    let peerClosed;
    const endpoint=await listen(t,scheme,ws=>{
      peerClosed=once(ws,'close');
      ws.on('message',data=>{
        const request=JSON.parse(data.toString());
        const hello=request.method==='hello';
        const reply={...fixture(hello?'hello.result':'result.done.mc.query.inventory'),id:request.id};
        if(hello)ws.send(JSON.stringify(reply));
        else sendText(ws,sized(reply,bytes),fragments);
      });
    });
    const connector=new Connector({...endpoint,token:'fixture'});
    t.after(()=>connector.close());
    await connector.connect();
    let delivered=0;
    connector.ws.on('message',()=>delivered++);
    const request=connector.act('mc.query','h_test',{what:'inventory'});
    if(accepted){
      assert.equal((await request).result.status,'done');
      assert.equal(delivered,1);
      assert.equal(connector.closed,null);
    }else{
      await assert.rejects(request,/closed \(1006\) while waiting/);
      assert.equal((await peerClosed)[0],1009);
      assert.equal(delivered,0);
      assert.deepEqual(connector.inbox,[]);
    }
    assert.deepEqual(connector.violations,[]);
  });

  test(`${scheme} networkSocket: ${name}`,{timeout:10_000},async t=>{
    let peerClosed;
    const payload=sized({fixture:true},bytes);
    const endpoint=await listen(t,scheme,ws=>{
      peerClosed=once(ws,'close');
      sendText(ws,payload,fragments);
    });
    const socket=networkSocket(endpoint.url,endpoint.tls);
    t.after(()=>socket.terminate());
    const messages=[],errors=[];
    socket.on('message',data=>messages.push(data));
    socket.on('error',error=>errors.push(error.code));
    if(accepted){
      await once(socket,'message');
      assert.ok(messages[0].equals(payload));
      assert.deepEqual(errors,[]);
    }else{
      await new Promise(resolve=>socket.once('close',resolve));
      assert.equal((await peerClosed)[0],1009);
      assert.deepEqual(errors,['WS_ERR_UNSUPPORTED_MESSAGE_LENGTH']);
      assert.equal(messages.length,0);
    }
  });
}

for(const [option,bytes,accepted] of [[0,LIMIT+1,false],[2*LIMIT,LIMIT+1,false],[1024,1025,false],[1024,1024,true]]){
  test(`networkSocket maxPayload ${option} can only lower the limit (${bytes} bytes)`,{timeout:10_000},async t=>{
    const endpoint=await listen(t,'ws',ws=>sendText(ws,sized({fixture:true},bytes),false));
    const socket=networkSocket(endpoint.url,{maxPayload:option});
    t.after(()=>socket.terminate());
    socket.on('error',()=>{});
    const outcome=await new Promise(resolve=>{
      socket.once('message',()=>resolve(true));
      socket.once('close',()=>resolve(false));
    });
    assert.equal(outcome,accepted);
  });
}
