// Synthetic task notifications on real sockets, not Paper/story evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {WebSocketServer} from 'ws';
import {NativeTasks} from '../src/native-tasks.mjs';
const body='h_body',id='private-wire-1',logical='h_body:1',custody='session:1';
const message=()=>({method:'mc.stuck',params:{body,data:{task:id,pos:{x:1,y:64,z:1},reason:'blocked'}}});
const frame=(method='mc.goto',other={})=>JSON.stringify({jsonrpc:'2.0',id,method,params:{body,...other}});
async function fixture(t){
 const tasks=new NativeTasks(),server=new WebSocketServer({host:'127.0.0.1',port:0});
 await once(server,'listening');const Socket=tasks.socketClass();
 const socket=new Socket(`ws://127.0.0.1:${server.address().port}`);await once(socket,'open');
 t.after(async()=>{tasks.close();socket.terminate();for(const ws of server.clients)ws.terminate();await new Promise(r=>server.close(r));});
 const seen=[],entry={id,body,logical,custody,current:()=>true,stuck:e=>seen.push(e)};let seq=0;
 const receive=async m=>{
  if(m.params)m.params.seq=++seq;
  const arrived=once(socket,'message');[...server.clients][0].send(JSON.stringify(m));await arrived;return m;
 };
 return {tasks,socket,seen,entry,receive};
}
test('pre-commit notification cannot acquire authority after its task is sent',async t=>{
 const f=await fixture(t);f.tasks.register(f.entry);
 const early=await f.receive(message());f.socket.send(frame());
 f.tasks.observe(early,custody,f.socket);assert.deepEqual(f.seen,[]);
 const valid=await f.receive(message());f.tasks.observe(valid,custody,f.socket);
 assert.deepEqual(f.seen,[{kind:'mc.stuck',body,correlation_id:logical,payload:{task:id,pos:{x:1,y:64,z:1},reason:'blocked'}}]);
 f.tasks.observe(valid,custody,f.socket);assert.equal(f.seen.length,1);
});
test('terminal arrival retires a task before its async receipt continuation',async t=>{
 const f=await fixture(t);f.tasks.register(f.entry);f.socket.send(frame());
 const pending=await f.receive(message());await f.receive({id,result:{status:'done'}});
 f.tasks.observe(pending,custody,f.socket);f.tasks.observe(await f.receive(message()),custody,f.socket);assert.deepEqual(f.seen,[]);
});
test('identity-bound retirement cannot erase a later binding',async t=>{
 const f=await fixture(t),retire=f.tasks.register(f.entry);f.socket.send(frame());const old=await f.receive(message());retire();
 f.tasks.register(f.entry);retire();f.tasks.observe(old,custody,f.socket);assert.deepEqual(f.seen,[]);
 f.socket.send(frame());f.tasks.observe(await f.receive(message()),custody,f.socket);assert.equal(f.seen.length,1);
});
for(const kind of ['body','task','custody','socket','method'])test(`wrong ${kind} cannot consume a committed correlation`,async t=>{
 const f=await fixture(t);f.tasks.register(f.entry);f.socket.send(frame());const m=message();
 if(kind==='body')m.params.body='h_other';if(kind==='task')m.params.data.task='unknown';if(kind==='method')m.method='mc.result';
 await f.receive(m);f.tasks.observe(m,kind==='custody'?'session:2':custody,kind==='socket'?{}:f.socket);
 assert.equal(f.seen.length,0);f.tasks.observe(await f.receive(message()),custody,f.socket);assert.equal(f.seen.length,1);
});
for(const kind of ['close','superseded','reentrant'])test(`${kind} fences a correlated notification`,async t=>{
 const f=await fixture(t);let calls=0,m;
 f.entry.current=()=>{calls++;if(kind==='reentrant')f.tasks.observe(m,custody,f.socket);return kind==='reentrant';};
 f.tasks.register(f.entry);f.socket.send(frame());m=await f.receive(message());if(kind==='close')f.tasks.close();
 f.tasks.observe(m,custody,f.socket);f.tasks.observe(m,custody,f.socket);
 assert.equal(f.seen.length,kind==='reentrant'?1:0);assert.equal(calls,kind==='close'?0:1);
});
for(const kind of ['wrong method','wrong body','closed socket'])test(`${kind} is not a send commitment`,async t=>{
 const f=await fixture(t);f.tasks.register(f.entry);
 if(kind==='closed socket'){f.socket.on('error',()=>{});f.socket.terminate();await once(f.socket,'close');}
 f.socket.send(frame(kind==='wrong method'?'mc.dig':'mc.goto',kind==='wrong body'?{body:'h_other'}:{}));
 const m=kind==='closed socket'?message():await f.receive(message());f.tasks.observe(m,custody,f.socket);assert.equal(f.seen.length,0);
});
test('bindings have bounded capacity',()=>{
 const tasks=new NativeTasks(),e={id,body,logical,custody,current:()=>true,stuck:()=>{}};
 tasks.register(e);assert.throws(()=>tasks.register(e),/unavailable/);
 for(let n=1;n<128;n++)tasks.register({...e,id:`wire-${n}`});assert.throws(()=>tasks.register({...e,id:'overflow'}));tasks.close();assert.throws(()=>tasks.register({...e,id:'fresh'}));
});
