// Test-only relay for the unmodified pinned AIDE backend. No model/provider.
import {createServer} from 'node:http';
import {spawn, execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {cpSync,mkdirSync,mkdtempSync,writeFileSync,readFileSync,existsSync,symlinkSync,chmodSync,openSync,closeSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as sleep} from 'node:timers/promises';
const harness=resolve(process.argv[2]),epoch=Number(process.argv[3]);
const observeKill=process.argv[5]==='kill-observe';
const policy = process.argv[4] ? readFileSync(resolve(process.argv[4]), 'utf8').replaceAll('__GRANT_EPOCH__', String(epoch)) : null;
if(execFileSync('git',['-C',harness,'rev-parse','HEAD'],{encoding:'utf8'}).trim()!=='c0e0b2830e883209122df6639c81f1424459fea2' || execFileSync('git',['-C',harness,'status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim())throw Error('clean pinned AIDE required');
if(!Number.isSafeInteger(epoch)||epoch<1)throw Error('fixture epoch required');
const {WebSocketServer}=createRequire(join(harness,'package.json'))('ws');
const root=mkdtempSync(join(process.env.TMPDIR,'aide-shim-'));
const runtime=join(root,'harness'),state=join(root,'state'),boot=join(root,'boot');
for(const p of [state,boot])mkdirSync(p,{recursive:true});
cpSync(harness,runtime,{recursive:true,filter:p=>!['node_modules','.git'].includes(p.split('/').at(-1))});
symlinkSync(join(harness,'node_modules'),join(runtime,'node_modules'));
writeFileSync(join(runtime,'idle.mjs'),'process.stdin.resume();\n');
writeFileSync(join(runtime,'agents.json'),JSON.stringify({agents:{bench:{about:'Shim fixture',sessions:['user'],tools:[],agents:[],wakes:[],program:join(runtime,'idle.mjs')}}}));
const pub=join(state,'public/general');mkdirSync(pub,{recursive:true});
writeFileSync(join(pub,'echo.mjs'),policy ?? `#!/usr/bin/env node
import {writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
let input='';for await(const c of process.stdin)input+=c;
const data=JSON.parse(input).params.data;
if(data.kind==='coglet.event'&&data.message.body.kind==='body.appeared'){
 const id=randomUUID().replaceAll('-','');
 const action={grant_epoch:${epoch},action:{id,coglet:'coglet:'+ '1'.repeat(64),capability:'mc.stop',args:{},deadline:data.message.body.logical_time+30000000,correlation_id:id}};
 const response=await fetch(process.env.AIDE_URL,{method:'POST',headers:{'content-type':'application/json','x-aide-token':process.env.AIDE_TOKEN},body:JSON.stringify({command:'act',action}),signal:AbortSignal.timeout(10000)});
 const result=await response.json();if(!response.ok||result.error)throw Error(JSON.stringify(result));
 writeFileSync('echo-result.json',JSON.stringify(result.result));
}
`);chmodSync(join(pub,'echo.mjs'),0o755);
for(const args of [['init','--quiet','--initial-branch','main',pub],['-C',pub,'add','.'],['-C',pub,'-c','user.name=shim-fixture','-c','user.email=shim@localhost','commit','--quiet','-m','Echo fixture']])execFileSync('git',args);
const db=new DatabaseSync(join(state,'aide.sqlite'));
db.exec('CREATE TABLE policies (area TEXT NOT NULL,name TEXT NOT NULL,agent TEXT NOT NULL,record TEXT NOT NULL,due INTEGER,PRIMARY KEY(area,name))');
db.prepare('INSERT INTO policies VALUES (?,?,?,?,NULL)').run('general','echo','bench',JSON.stringify({coworld:null,path:join(pub,'echo.mjs'),on:'surface.event'}));db.close();
let backend,child,closing=false,fatal;
const out=m=>process.stdout.write(JSON.stringify(m)+'\n');
const server=createServer((req,res)=>{
 if(req.url==='/v2/workspaces/shim-fixture/inference')return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({kind:'budget_exhausted',message:'recorded fixture: no inference',retry_at:new Date(Date.now()+3600000).toISOString()}));
 if(req.url==='/github/workspace-repository/git/info/refs?service=git-receive-pack')return res.writeHead(403,{'content-type':'text/plain'}).end('fixture: no GitHub publishing grant');
 fatal=Error(`unexpected platform HTTP ${req.method} ${req.url}`);res.writeHead(403).end();
});
const wss=new WebSocketServer({server});
wss.on('connection',(ws,req)=>{
 if(req.url.endsWith('/connection'))return;
 if(!req.url.endsWith('/aide/1.0.0/backend')){fatal=Error('unexpected backend socket');ws.close();return;}
 backend=ws;ws.send(JSON.stringify({binding:{backend_id:'shim-fixture',version:'1.0.0',max_message_bytes:1048576}}));
 ws.on('message',buf=>{const {message}=JSON.parse(buf);if(message.method==='surface.act')out(message);else if(message.id==='open'){if(message.error)fatal=Error(JSON.stringify(message.error));else out(observeKill?{fixture:'ready',backend_pid:child.pid}:{fixture:'ready'});}else if(!message.method&&message.error)fatal=Error(JSON.stringify(message.error));});
 ws.send(JSON.stringify({frontend_id:'shim-fixture',message:{jsonrpc:'2.0',id:'open',method:'session.open',params:{source:'surface',scope:{scope:'workspace',coworld:null,league:null}}}}));
});
const { unpackSelectedEvent } = await import('./event-numbers.mjs');
const lines=createInterface({input:process.stdin});
for(const name of ['SIGTERM','SIGINT'])process.on(name,()=>{closing=true;});
lines.on('line',line=>{if(fatal||closing)return;try{if(Buffer.byteLength(line)>1048576)throw Error('input limit');const message=unpackSelectedEvent(JSON.parse(line),['body.appeared','body.gone','mc.state','mc.heard']);const raw=JSON.stringify({frontend_id:'shim-fixture',message});if(Buffer.byteLength(raw)>1048576)throw Error('output limit');backend.send(raw);}catch(error){fatal=error;}});
lines.on('close',()=>{closing=true;});
let log;
try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 writeFileSync(join(boot,'bootstrap.json'),JSON.stringify({workspace_id:'shim-fixture',platform_url:`http://127.0.0.1:${server.address().port}`,credential:'fixture'}));
 log=openSync(join(root,'backend.log'),'w');
 const env=Object.fromEntries(['PATH','HOME','LANG','LC_ALL','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
 child=spawn(process.execPath,[join(runtime,'server.js')],{detached:true,env:{...env,AIDE_BOOTSTRAP:join(boot,'bootstrap.json'),AIDE_STATE_DIR:state},stdio:['ignore',log,log]});
 const end=Date.now()+30000;
 while(!closing){
  if(fatal)throw fatal;
  if(child.exitCode!==null||child.signalCode!==null)throw Error('backend exited');
  if(Date.now()>end)throw Error('fixture deadline');
  const result=join(state,'data/general/echo-result.json');
  if(existsSync(result)){
   const policyLog=join(state,'data/general/logs/echo.log');
   if(existsSync(policyLog)&&/--- ended [^\n]+: exit code 0/.test(readFileSync(policyLog,'utf8'))){out({fixture:'complete',result:JSON.parse(readFileSync(result,'utf8')),root});break;}
  }
  await sleep(20);
 }
 if(fatal)throw fatal;
}catch(e){console.error(String(e),root);process.exitCode=1;}
finally{
 closing=true;lines.close();process.stdin.destroy();
 if(child){try{process.kill(-child.pid,'SIGTERM');}catch{}await sleep(200);try{process.kill(-child.pid,'SIGKILL');}catch{}await new Promise(r=>child.exitCode!==null||child.signalCode!==null?r():child.once('exit',r));}
 for(const ws of wss.clients)ws.terminate();wss.close();await new Promise(r=>server.close(r));if(log!==undefined)closeSync(log);
}
