import test from 'node:test';
import assert from 'node:assert/strict';
import {Server} from 'node:http';
import {connect,createServer} from 'node:net';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startMcpHttp} from '../src/mcp-http.mjs';

const token='fixture_shutdown_bearer_token_123456789';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
async function bounded(promise,label) {
  let timer;
  try {return await Promise.race([promise,new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error(`${label} timed out`)),1000);
  })]);} finally {clearTimeout(timer);}
}
async function fixture(t,stop=async()=>({body:'h_unit'})) {
  const directory=await mkdtemp(join(tmpdir(),'mcp-shutdown-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const tokenFile=join(directory,'token');await writeFile(tokenFile,token,{mode:0o600});
  const calls=[],running=deferred(),started=deferred();
  const session={helpers:new Map(),check(){},mcpFence(){return {
    current:()=>true,
    async act(op,args,deadline,admit){assert.ok(admit());calls.push(op);started.resolve();return running.promise;},
    async stop(){calls.push('mc.stop');return stop();}
  };}};
  const http=await startMcpHttp(session,{port:0,tokenFile});
  const peers=[];
  t.after(async()=>{for(const socket of peers)socket.destroy();await http.close().catch(()=>{});});
  const port=http.address.port;
  // Observe actual server acceptance, not merely the client's connect event.
  const accepted=[];
  const emit=Server.prototype.emit;
  t.mock.method(Server.prototype,'emit',function(event,...args){
    const result=emit.call(this,event,...args);
    if(event==='connection'&&this.address()?.port===port)accepted.shift()?.(args[0]);
    return result;
  });
  async function peer(bytes='') {
    const acceptance=new Promise(resolve=>accepted.push(resolve));
    const socket=connect({host:'127.0.0.1',port});
    t.after(()=>socket.destroy());
    const errors=[];socket.on('error',error=>errors.push(error.code));
    let eof=false;socket.on('end',()=>{eof=true;});socket.resume();
    const closed=new Promise(resolve=>socket.once('close',resolve));
    await bounded(new Promise(resolve=>socket.once('connect',resolve)),'connect');
    const owned=await bounded(acceptance,'accept');
    if(bytes) {
      const received=new Promise(resolve=>owned.once('data',resolve));
      socket.write(bytes);await bounded(received,'partial header delivery');
    }
    return {closed,assertClosed(){
      assert.ok(eof||errors.includes('ECONNRESET'),'peer receives EOF or reset');
      assert.ok(errors.every(code=>code==='ECONNRESET'));
    }};
  }
  async function reused() {
    const listener=createServer();
    t.after(()=>listener.close());
    await bounded(new Promise((resolve,reject)=>{
      listener.once('error',reject);listener.listen(port,'127.0.0.1',resolve);
    }),'port reuse');
    await new Promise(resolve=>listener.close(resolve));
  }
  const action=()=>fetch(`http://127.0.0.1:${port}/mcp`,{method:'POST',headers:{
    authorization:`Bearer ${token}`,'x-craftmax-generation':'1',
    accept:'application/json, text/event-stream','content-type':'application/json'
  },body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'mc_dig',arguments:{body:'h_unit',x:0,y:64,z:0}}})});
  return {http,calls,peer,reused,action,running,started};
}

// behavior: driver.mcp-http-pre-request-shutdown
for(const bytes of ['', 'POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer']) {
  test(`HTTP close drains accepted ${bytes?'incomplete headers':'zero-byte peer'} without helper actions`,async t=>{
    const f=await fixture(t),peer=await f.peer(bytes);
    await bounded(f.http.close(),'HTTP close');
    await bounded(peer.closed,'peer close');peer.assertClosed();
    await f.reused();assert.deepEqual(f.calls,[]);
  });
}

for(const confirmed of [true,false])test(`HTTP shutdown retains ${confirmed?'confirmed':'unconfirmed'} Stop barrier and rejects late TCP peers`,async t=>{
  const stop=deferred(),stopping=deferred();
  const f=await fixture(t,()=>{stopping.resolve();return stop.promise;});
  // Serving an authenticated action still works before shutdown.
  const response=f.action().then(async r=>({body:await r.json()}),()=>({disconnected:true}));
  await bounded(f.started.promise,'active action');
  const idle=await f.peer();
  let settled=false;
  const close=f.http.close();
  const outcome=close.then(()=>{settled=true;return null;},error=>{settled=true;return error;});
  await bounded(stopping.promise,'Stop');
  const late=await f.peer();
  await bounded(late.closed,'late peer close');late.assertClosed();
  assert.equal(settled,false,'shutdown must wait for Stop confirmation');
  assert.deepEqual(f.calls,['mc.dig','mc.stop']);
  assert.equal(f.http.fence.closed,true);
  stop.resolve(confirmed?{body:'h_unit'}:null);
  const error=await bounded(outcome,'shutdown after Stop');
  if(confirmed)assert.equal(error,null);else assert.match(error.message,/cancellation_unconfirmed/);
  await bounded(idle.closed,'idle peer close');idle.assertClosed();
  f.running.resolve({status:'done',code:'dug',evidence:{}});
  const result=await bounded(response,'active response');
  if(result.body)assert.match(JSON.stringify(result.body),/operation_outcome_unknown/);
  const record=[...f.http.fence.holder.records.values()][0];
  await assert.rejects(record.promise,/operation_outcome_unknown/);
  assert.equal(record.cancelled,true);assert.equal(record.unknown,true);
  await f.reused();assert.deepEqual(f.calls,['mc.dig','mc.stop']);
});
