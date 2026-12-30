import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {WebSocketServer} from 'ws';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startMcpHttp} from '../src/mcp-http.mjs';

test('HTTP CLI refuses invalid configuration and occupied listener before adapter custody',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'mcp-startup-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const tokenFile=join(directory,'token');await writeFile(tokenFile,'fixture_startup_bearer_token_123456789',{mode:0o600});
  const adapter=new WebSocketServer({host:'127.0.0.1',port:0});await once(adapter,'listening');
  let connections=0;adapter.on('connection',ws=>{connections++;ws.close();});
  t.after(()=>new Promise(r=>adapter.close(r)));
  const occupied=await startMcpHttp({}, {port:0,tokenFile,ready:()=>false});
  t.after(()=>occupied.close());
  const response=await fetch(`http://127.0.0.1:${occupied.address.port}/mcp`,{method:'POST',headers:{authorization:'Bearer fixture_startup_bearer_token_123456789','x-craftmax-generation':'1'}});
  assert.equal(response.status,503);assert.equal(occupied.fence.generation,0);
  for(const args of [
    ['--http','0.0.0.0:8787','--token-file',tokenFile],
    ['--http','127.0.0.1:0','--token-file',join(directory,'absent')],
    ['--http',`127.0.0.1:${occupied.address.port}`,'--token-file',tokenFile]
  ]) {
    const child=spawn(process.execPath,[new URL('../bin/craftmax-mcp.mjs',import.meta.url).pathname,...args],{env:{...process.env,MC_HOST:'127.0.0.1',ADAPTER_PORT:String(adapter.address().port),ADAPTER_TOKEN_FILE:tokenFile},stdio:'ignore'});
    const timer=setTimeout(()=>child.kill(),5000);
    const [code]=await once(child,'exit');clearTimeout(timer);
    assert.equal(code,1);assert.equal(connections,0);
  }
});

const bearer='fixture_startup_bearer_token_123456789';
const cli=new URL('../bin/craftmax-mcp.mjs',import.meta.url).pathname;
const bounded=(promise,label)=>Promise.race([promise,new Promise((_,reject)=>{
  const timer=setTimeout(()=>reject(Error(`${label} timed out`)),4000);timer.unref();
})]);
async function freePort() {
  const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=server.address().port;await new Promise(r=>server.close(r));return port;
}
async function released(port) {
  const server=createServer();server.listen(port,'127.0.0.1');
  await once(server,'listening');await new Promise(r=>server.close(r));
}
async function fixture(t,{http=true,gate,reply=false}={}) {
  const directory=await mkdtemp(join(tmpdir(),'mcp-lifecycle-'));
  const tokenFile=join(directory,'token');await writeFile(tokenFile,bearer,{mode:0o600});
  // A preload controls only async completion boundaries, not CLI decisions.
  // It lives outside the source tree and exposes no production test switches.
  const preload=join(directory,'gate.mjs');
  await writeFile(preload,`
    import fs from 'node:fs/promises';
    import http from 'node:http';
    import {syncBuiltinESMExports} from 'node:module';
    const wait=async phase=>{
      process.send({phase});
      await new Promise(resolve=>process.once('message',resolve));
    };
    for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>setImmediate(()=>process.send({phase:'cancelled'})));
    const read=fs.readFile;
    fs.readFile=async function(...args){
      const value=await read.apply(this,args);
      if(process.env.LIFECYCLE_GATE==='token'&&args[0]===process.env.ADAPTER_TOKEN_FILE)await wait('token');
      return value;
    };
    const listen=http.Server.prototype.listen,close=http.Server.prototype.close;
    http.Server.prototype.listen=function(...args){
      const callback=args.pop();
      return listen.call(this,...args,async()=>{
        if(process.env.LIFECYCLE_GATE==='listener')await wait('listener');
        callback();
      });
    };
    http.Server.prototype.close=function(...args){process.send({phase:'listener-close'});return close.apply(this,args);};
    syncBuiltinESMExports();
  `);
  const adapter=new WebSocketServer({host:'127.0.0.1',port:0});await once(adapter,'listening');
  const frames=[];let connections=0;
  const hello=JSON.parse(await readFile(new URL('../../spec/v0.1/examples/valid/hello.result.json',import.meta.url),'utf8')).message.result;
  adapter.on('connection',ws=>{
    connections++;ws.on('message',data=>{
      const message=JSON.parse(data);frames.push(message);
      if(reply&&message.method==='hello')ws.send(JSON.stringify({jsonrpc:'2.0',id:message.id,result:hello}));
    });
  });
  const port=await freePort();
  const child=spawn(process.execPath,['--import',preload,cli,...(http?['--http',`127.0.0.1:${port}`,'--token-file',tokenFile]:[])],{
    env:{...process.env,MC_HOST:'127.0.0.1',ADAPTER_PORT:String(adapter.address().port),ADAPTER_TOKEN_FILE:tokenFile,LIFECYCLE_GATE:gate??''},
    stdio:['pipe','pipe','pipe','ipc']
  });
  const phases=[];child.on('message',m=>phases.push(m.phase));
  let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
  // IPC is a test control channel, not a reason for the CLI to stay alive.
  child.channel.unref();
  const exit=once(child,'exit');
  t.after(async()=>{
    if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await exit;}
    for(const ws of adapter.clients)ws.terminate();
    await new Promise(r=>adapter.close(r));await rm(directory,{recursive:true,force:true});
  });
  const until=async predicate=>bounded((async()=>{while(!predicate())await new Promise(r=>setTimeout(r,5));})(),'condition');
  return {child,port,frames,phases,adapter,until,get connections(){return connections;},get stdout(){return stdout;},get stderr(){return stderr;},
    async exited(expectedCode=0){const [code,signal]=await bounded(exit,'CLI exit');assert.equal(signal,null);assert.equal(code,expectedCode,stderr);await released(port);assert.equal(adapter.clients.size,0);}
  };
}

for(const gate of ['token','listener'])for(const signal of ['SIGINT','SIGTERM']) {
  test(`${signal} before HTTP ${gate} publication disposes late listener once`,async t=>{
    const f=await fixture(t,{gate});
    await f.until(()=>f.phases.includes(gate));
    f.child.kill(signal);await f.until(()=>f.phases.includes('cancelled'));
    f.child.send('release');await f.exited();
    assert.equal(f.connections,0);assert.deepEqual(f.frames,[]);
    assert.equal(f.phases.filter(p=>p==='listener-close').length,1);
    assert.equal(f.stdout,'');assert.equal(f.stderr,'');
  });
}
for(const signal of ['SIGINT','SIGTERM'])test(`${signal} during HTTP hello releases listener and adapter`,async t=>{
  const f=await fixture(t);
  await f.until(()=>f.frames.length===1);assert.equal(f.frames[0].method,'hello');
  f.child.kill(signal);await f.exited();
  assert.deepEqual(f.frames.map(m=>m.method),['hello']);
  assert.equal(f.phases.filter(p=>p==='listener-close').length,1);
  assert.equal(f.stdout,'');assert.equal(f.stderr,'');
});
for(const signal of ['SIGINT','SIGTERM'])test(`${signal} during stdio hello exits with client stdin still open`,async t=>{
  const f=await fixture(t,{http:false});
  await f.until(()=>f.frames.length===1);assert.equal(f.frames[0].method,'hello');
  f.child.kill(signal);await f.exited();
  assert.equal(f.child.stdin.writableEnded,false);
  assert.deepEqual(f.frames.map(m=>m.method),['hello']);assert.equal(f.stdout,'');assert.equal(f.stderr,'');
});
test('failed stdio negotiation exits with client stdin still open and redacted diagnostic',async t=>{
  const f=await fixture(t,{http:false});
  await f.until(()=>f.frames.length===1);
  for(const ws of f.adapter.clients)ws.terminate();
  await f.exited(1);assert.equal(f.child.stdin.writableEnded,false);
  assert.deepEqual(f.frames.map(m=>m.method),['hello']);assert.equal(f.stdout,'');
  assert.equal(f.stderr,'craftmax-mcp: startup failed; check endpoint, token file, and adapter availability\n');
});
test('stdin EOF during stdio hello cancels initialization without MCP output',async t=>{
  const f=await fixture(t,{http:false});
  await f.until(()=>f.frames.length===1);f.child.stdin.end();await f.exited();
  assert.deepEqual(f.frames.map(m=>m.method),['hello']);assert.equal(f.stdout,'');assert.equal(f.stderr,'');
});
for(const http of [true,false])test(`normal ${http?'HTTP':'stdio'} startup still serves MCP`,async t=>{
  const f=await fixture(t,{http,reply:true});
  if(http) {
    await f.until(()=>f.frames.length===1);
    const response=await fetch(`http://127.0.0.1:${f.port}/mcp`,{method:'POST',headers:{authorization:`Bearer ${bearer}`,'x-craftmax-generation':'1',accept:'application/json, text/event-stream','content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'fixture',version:'1'}}})});
    assert.equal(response.status,200);assert.ok((await response.json()).result.serverInfo);
    f.child.kill('SIGTERM');
  } else {
    f.child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'fixture',version:'1'}}})+'\n');
    await f.until(()=>f.stdout.includes('serverInfo'));f.child.stdin.end();
  }
  await f.exited();assert.deepEqual(f.frames.map(m=>m.method),['hello']);assert.equal(f.stderr,'');
});
