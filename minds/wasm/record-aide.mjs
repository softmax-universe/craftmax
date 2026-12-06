#!/usr/bin/env node
// Re-execute actual Paper receipts in the pinned, unmodified AIDE backend.
// No provider, inference lease, live helper dispatch or production shim.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn,execFileSync} from 'node:child_process';
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,symlinkSync,chmodSync,openSync,closeSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as sleep} from 'node:timers/promises';
import {createHash} from 'node:crypto';
const here=dirname(fileURLToPath(import.meta.url));
const pin='c0e0b2830e883209122df6639c81f1424459fea2';
export async function record({harness,tape,output,work}) {
  harness=resolve(harness);output=resolve(output);work=resolve(work);
  assert.equal(execFileSync('git',['-C',harness,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),pin);
  assert.equal(execFileSync('git',['-C',harness,'status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim(),'');
  assert.ok(existsSync('/opt/node-compile-cache'),'pinned AIDE requires its existing /opt/node-compile-cache mount');
  execFileSync('bwrap',['--ro-bind','/','/','--proc','/proc','--dev','/dev','/bin/true']);
  const original=readFileSync(tape),source=JSON.parse(original),rows=[];
  mkdirSync(work,{recursive:true});const root=mkdtempSync(join(work,'aide-replay-'));
  const runtime=join(root,'harness'),state=join(root,'state'),boot=join(root,'bootstrap'),pub=join(state,'public/general');
  mkdirSync(pub,{recursive:true});mkdirSync(boot);
  cpSync(harness,runtime,{recursive:true,filter:p=>!['node_modules','.git'].includes(p.split('/').at(-1))});
  symlinkSync(join(harness,'node_modules'),join(runtime,'node_modules'));
  writeFileSync(join(runtime,'idle.mjs'),'process.stdin.resume();\n');
  writeFileSync(join(runtime,'agents.json'),JSON.stringify({agents:{bench:{about:'Offline haul replay fixture',sessions:['user'],tools:[],agents:[],wakes:[],program:join(runtime,'idle.mjs')}}}));
  cpSync(join(here,'aide-policy.mjs'),join(pub,'policy.mjs'));chmodSync(join(pub,'policy.mjs'),0o755);
  cpSync(resolve(here,'../core'),join(pub,'core'),{recursive:true});
  for(const args of [['init','--quiet','--initial-branch','main',pub],['-C',pub,'add','.'],['-C',pub,'-c','user.name=wasm-fixture','-c','user.email=wasm@localhost','commit','--quiet','-m','Publish offline haul replay']])execFileSync('git',args);
  const db=new DatabaseSync(join(state,'aide.sqlite'));
  db.exec('CREATE TABLE policies (area TEXT NOT NULL,name TEXT NOT NULL,agent TEXT NOT NULL,record TEXT NOT NULL,due INTEGER,PRIMARY KEY(area,name))');
  db.prepare('INSERT INTO policies VALUES (?,?,?,?,NULL)').run('general','wasm','bench',JSON.stringify({coworld:null,path:join(pub,'policy.mjs'),on:'surface.event'}));db.close();
  const {WebSocketServer}=createRequire(join(harness,'package.json'))('ws');
  let backend,child,fatal,seq=0,closing=false,waiting;
  const pending=new Map(),scope={scope:'workspace',coworld:null,league:null};
  const send=message=>backend.send(JSON.stringify({frontend_id:'wasm-fixture',message}));
  const rpc=(method,params)=>new Promise((resolve,reject)=>{
    const id=`request-${++seq}`,timer=setTimeout(()=>{pending.delete(id);reject(Error('RPC timeout '+method));},30000);
    pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});
    send({jsonrpc:'2.0',id,method,params});
  });
  const server=createServer((req,res)=>{
    if(req.url==='/v2/workspaces/aide-scale/inference')return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({kind:'budget_exhausted',message:'offline replay has no inference',retry_at:new Date(Date.now()+3600000).toISOString()}));
    fatal=Error(`Unexpected platform HTTP ${req.method} ${req.url}`);res.writeHead(404).end();
  });
  const wss=new WebSocketServer({server});
  wss.on('connection',(ws,req)=>{
    if(req.url.endsWith('/connection'))return;
    if(!req.url.endsWith('/aide/1.0.0/backend')){fatal=Error('unexpected socket');return ws.close();}
    backend=ws;ws.send(JSON.stringify({binding:{backend_id:'wasm-backend',version:'1.0.0',max_message_bytes:1048576}}));
    ws.on('message',buf=>{try{
      const {message:m}=JSON.parse(buf);
      if(!m.method){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}return;}
      if(m.method!=='surface.act')return;
      const item=m.params.data;
      assert.equal(item.fixture,'wasm-replay');assert.equal(item.index,rows.length);
      assert.deepEqual(item.output,source.rows[item.index].output,'AIDE differs from real-Paper reducer tape');
      rows.push({event:source.rows[item.index].event,output:item.output});
      send({jsonrpc:'2.0',id:m.id,result:{data:{ok:true}}});waiting?.();
    }catch(e){fatal=e;waiting?.();}});
  });
  const log=openSync(join(root,'backend.log'),'w');
  async function until(fn) {for(let i=0;i<600;i++){if(fatal)throw fatal;if(fn())return;await sleep(50);}throw Error('AIDE replay timeout; '+root);}
  try {
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    writeFileSync(join(boot,'bootstrap.json'),JSON.stringify({workspace_id:'aide-scale',platform_url:`http://127.0.0.1:${server.address().port}`,credential:'local'}));
    const env=Object.fromEntries(['PATH','HOME','LANG','LC_ALL','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
    child=spawn(process.execPath,[join(runtime,'server.js')],{detached:true,env:{...env,AIDE_BOOTSTRAP:join(boot,'bootstrap.json'),AIDE_STATE_DIR:state},stdio:['ignore',log,log]});
    child.once('exit',(code,signal)=>{if(!closing)fatal=Error(`backend exit ${code} ${signal}; ${root}`);});
    await until(()=>backend);await rpc('session.open',{source:'surface',scope});
    const policyLog=join(state,'data/general/logs/wasm.log');
    for(let index=0;index<source.rows.length;index++) {
      await rpc('surface.event',{scope,data:{index,event:source.rows[index].event,...(index===0?{initial:source.initial}:{})}});
      await until(()=>rows.length===index+1);
      await until(()=>existsSync(policyLog)&&(readFileSync(policyLog,'utf8').match(/--- ended [^\n]+: exit code 0/g)??[]).length===index+1);
    }
    const text=readFileSync(policyLog,'utf8');assert.ok(!/--- ended [^\n]+: (?!exit code 0)/.test(text));
    assert.deepEqual(JSON.parse(readFileSync(join(state,'data/general/memory.json'),'utf8')),rows.at(-1).output.memory);
    const recorded={...source,rows,provenance:{kind:'real AIDE surface.event/bubblewrap replay of actual Paper receipts',harness:pin,
      inputSha256:createHash('sha256').update(original).digest('hex'),verifiedZeroExits:rows.length,liveModels:0}};
    writeFileSync(output,JSON.stringify(recorded,null,2)+'\n',{flag:'wx',mode:0o600});
    console.log(`PASS: AIDE ${rows.length}/${source.rows.length} steps, ${rows.length} exit-0 policies, exact actions/memory; ${output}`);
  } finally {
    closing=true;for(const p of pending.values())p.reject(Error('teardown'));pending.clear();
    if(child){try{process.kill(-child.pid,'SIGTERM');}catch{}await sleep(500);try{process.kill(-child.pid,'SIGKILL');}catch{}await new Promise(r=>{if(child.exitCode!==null||child.signalCode!==null)return r();child.once('exit',r);});}
    for(const ws of wss.clients)ws.terminate();wss.close();await new Promise(r=>server.close(r));closeSync(log);
  }
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const [harness,tape,output,work]=process.argv.slice(2);if(!work)throw Error('usage: record-aide.mjs HARNESS PAPER_TAPE OUTPUT WORK');
  await record({harness,tape,output,work});
}
