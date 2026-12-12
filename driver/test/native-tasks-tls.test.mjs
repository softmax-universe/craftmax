// Real verified TLS transport; synthetic wire frames, not Paper evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import tls from 'node:tls';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {TlsSocket} from '../src/transport.mjs';
import {NativeTasks} from '../src/native-tasks.mjs';
import {AgentSession} from '../src/agent-session.mjs';
const example=n=>JSON.parse(readFileSync(new URL(`../../spec/v0.1/examples/valid/${n}.json`,import.meta.url))).message;
async function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'native-tls-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 assert.equal(spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(dir,'key'),'-out',join(dir,'cert'),'-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'}).status,0);
 const cert=readFileSync(join(dir,'cert')),peers=new Set(),frames=[];
 let frameWaiter;
 const waitForFrames=count=>frames.length>=count?Promise.resolve():new Promise(resolve=>{frameWaiter={count,resolve};});
 const server=tls.createServer({cert,key:readFileSync(join(dir,'key'))},peer=>{
  let buffer='';peer.on('data',bytes=>{buffer+=bytes;let end;
   while((end=buffer.indexOf('\n'))>=0){const m=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);frames.push(m);
    if(frameWaiter&&frames.length>=frameWaiter.count){frameWaiter.resolve();frameWaiter=undefined;}
    if(m.method==='hello')peer.write(JSON.stringify({jsonrpc:'2.0',id:m.id,result:example('hello.result').result})+'\n');
   }
  });
 });
 server.on('connection',p=>{peers.add(p);p.on('error',()=>{});p.on('close',()=>peers.delete(p));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{for(const p of peers)p.destroy();await new Promise(r=>server.close(r));});
 return {url:`tls://127.0.0.1:${server.address().port}`,cert,frames,server,waitForFrames};
}
test('TLS exact payload commits once; authenticated stuck is consumed and terminal retires correlation',async t=>{
 const f=await fixture(t),tasks=new NativeTasks(),socket=tasks.tlsSocket(f.url,{ca:f.cert});
 t.after(()=>{tasks.close();socket.terminate();});socket.on('error',()=>{});await once(socket,'open');
 const peer=await new Promise(r=>{if(f.server._connections)f.server.once('secureConnection',r);});
 const commits=[],seen=[],entry={id:'task',body:'h_body',logical:'logical',custody:'c',current:()=>true,stuck:e=>seen.push(e),payload:{x:1},committed:()=>commits.push('sent')};
 tasks.register(entry);
 socket.send(JSON.stringify({id:'task',method:'mc.goto',params:{body:'h_body',args:{x:2}}}));assert.deepEqual(commits,[]);
 const frame=JSON.stringify({id:'task',method:'mc.goto',params:{body:'h_body',args:{x:1}}});socket.send(frame);socket.send(frame);await new Promise(r=>setImmediate(r));assert.deepEqual(commits,['sent']);
 const receive=async m=>{const arrived=once(socket,'message');peer.write(JSON.stringify(m)+'\n');await arrived;return m;};
 const stuck=seq=>({method:'mc.stuck',params:{body:'h_body',seq,data:{task:'task',pos:{x:1,y:64,z:1},reason:'blocked'}}});
 const m=await receive(stuck(1));tasks.observe(m,'c',socket);tasks.observe(m,'c',socket);assert.equal(seen.length,1);
 tasks.register(entry);socket.send(frame);await receive({id:'task',result:{status:'done'}});
 tasks.observe(await receive(stuck(2)),'c',socket);assert.equal(seen.length,1);
});
test('TLS destroyed write side cannot publish a local commitment before close event',async t=>{
 const f=await fixture(t),tasks=new NativeTasks(),socket=tasks.tlsSocket(f.url,{ca:f.cert});
 t.after(()=>{tasks.close();socket.terminate();});socket.on('error',()=>{});await once(socket,'open');
 const commits=[];tasks.register({id:'task',body:'h_body',logical:'logical',custody:'c',current:()=>true,payload:{x:1},committed:()=>commits.push('sent')});
 socket._socket.destroy();assert.equal(socket.readyState,1);
 assert.throws(()=>socket.send(JSON.stringify({id:'task',method:'mc.goto',params:{body:'h_body',args:{x:1}}})),/TLS socket not open/);
 assert.deepEqual(commits,[]);
});

test('TLS asynchronous write failure never commits and closes tracking',async t=>{
 const f=await fixture(t),tasks=new NativeTasks(),socket=tasks.tlsSocket(f.url,{ca:f.cert});
 t.after(()=>{tasks.close();socket.terminate();});socket.on('error',()=>{});await once(socket,'open');
 const commits=[];tasks.register({id:'task',body:'h_body',logical:'logical',custody:'c',current:()=>true,payload:{x:1},committed:()=>commits.push('sent')});
 const write=socket._socket.write;socket._socket.write=function(_data,callback){process.nextTick(()=>callback(new Error('fixture write failure')));return false;};
 socket.send(JSON.stringify({id:'task',method:'mc.goto',params:{body:'h_body',args:{x:1}}}));
 await new Promise(r=>setImmediate(r));socket._socket.write=write;
 assert.deepEqual(commits,[]);assert.equal(socket._socket.destroyed,true);
 assert.throws(()=>tasks.register({id:'later'}),/native task correlation unavailable/);
});

test('TLS framing accepts proxy ws binary options and optional completion callback',{timeout:5000},async t=>{
 const f=await fixture(t),socket=new TlsSocket(f.url,{ca:f.cert});
 t.after(()=>socket.terminate());socket.on('error',()=>{});await once(socket,'open');
 const frame=JSON.stringify({id:'proxy',method:'mc.stop',params:{body:'h_body',args:{}}});
 socket.send(frame,{binary:false});
 await new Promise((resolve,reject)=>socket.send(frame,{binary:false},error=>error?reject(error):resolve()));
 await f.waitForFrames(2);
 assert.equal(f.frames.filter(m=>m.id==='proxy').length,2);
});

for(const withOptions of [false,true])test(`tracked TLS preserves caller completion, options=${withOptions}`,async t=>{
 const f=await fixture(t),tasks=new NativeTasks(),socket=tasks.tlsSocket(f.url,{ca:f.cert});
 t.after(()=>{tasks.close();socket.terminate();});socket.on('error',()=>{});await once(socket,'open');
 let callbacks=0;
 const send=()=>new Promise((resolve,reject)=>{
  const callback=error=>{callbacks++;error?reject(error):resolve();};
  if(withOptions)socket.send('{}',{binary:false},callback);else socket.send('{}',callback);
 });
 await send();assert.equal(callbacks,1);
 const write=socket._socket.write;socket._socket.write=(_data,callback)=>{process.nextTick(()=>callback(new Error('fixture write failure')));return false;};
 await assert.rejects(send(),/fixture write failure/);socket._socket.write=write;
 assert.equal(callbacks,2);assert.equal(socket._socket.destroyed,true);
 assert.throws(()=>tasks.register({id:'later'}),/native task correlation unavailable/);
});

test('AgentSession selects tracked TLS factory rather than bypassing it',async t=>{
 const f=await fixture(t);let constructions=0;
 const original=NativeTasks.prototype.tlsSocket;
 NativeTasks.prototype.tlsSocket=function(...args){constructions++;return original.apply(this,args);};
 t.after(()=>{NativeTasks.prototype.tlsSocket=original;});
 const session=new AgentSession(undefined,1000,{endpoint:{url:f.url,tls:{ca:f.cert},token:'fixture-only'}});
 t.after(()=>session.close());await session.connect();assert.equal(constructions,1);assert.equal(f.frames[0].method,'hello');
});
