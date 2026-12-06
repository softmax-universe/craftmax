// Product-owned local platform transport for the unmodified pinned backend.
// No game endpoint, policy echo, model implementation, grants or action synthesis.
import {createServer} from 'node:http';
import {spawn,execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {cpSync,mkdirSync,writeFileSync,readFileSync,symlinkSync,openSync,closeSync,existsSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {createInterface} from 'node:readline';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as sleep} from 'node:timers/promises';
import {unpackSelectedEvent} from '../event-numbers.mjs';
import {LiveAuthority} from './authority.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const config=JSON.parse(readFileSync(process.argv[2],'utf8'));
const source=resolve(process.env.PRODUCT_BACKEND_SOURCE??'/opt/aide');
const runtime=resolve(process.env.PRODUCT_RUN_ROOT??'/run/helper','backend');
const state=join(config.state,'backend'),boot=resolve(process.env.PRODUCT_RUN_ROOT??'/run/helper','boot');
const expected=JSON.parse(readFileSync(join(source,'product-source.json'),'utf8'));
if(expected.revision!==config.backend.revision)throw Error('backend revision mismatch');
for(const [path,hash] of Object.entries(expected.files))if(createHash('sha256').update(readFileSync(join(source,path))).digest('hex')!==hash)throw Error('backend source mismatch');
mkdirSync(runtime,{recursive:true});mkdirSync(boot,{recursive:true,mode:0o700});
cpSync(source,runtime,{recursive:true,filter:p=>!['node_modules','.git'].includes(p.split('/').at(-1))});
symlinkSync(join(source,'node_modules'),join(runtime,'node_modules'));
// agents.json is supported deployment configuration, not a patch to the backend.
writeFileSync(join(runtime,'idle.mjs'),'process.stdin.resume();\n');
writeFileSync(join(runtime,'agents.json'),JSON.stringify({agents:{helper:{about:'Recorded live helper jobs',sessions:['user'],tools:[],agents:[],wakes:[],program:join(runtime,'idle.mjs')}}}));
const pub=join(state,'public/general');mkdirSync(pub,{recursive:true});
for(const args of [['init','--quiet','--initial-branch','main',pub],['-C',pub,'-c','user.name=helper-product','-c','user.email=helper@localhost','commit','--quiet','--allow-empty','-m','Product policy workspace']])execFileSync('git',args);
const db=new DatabaseSync(join(state,'aide.sqlite'));
db.exec('CREATE TABLE IF NOT EXISTS policies (area TEXT NOT NULL,name TEXT NOT NULL,agent TEXT NOT NULL,record TEXT NOT NULL,due INTEGER,PRIMARY KEY(area,name))');
db.prepare('INSERT INTO policies VALUES (?,?,?,?,NULL)').run('general','product','helper',JSON.stringify({coworld:null,path:join(here,'policy.mjs'),on:'surface.event'}));db.close();
let backend,child,closing=false,fatal,opened=false;
const authority=new LiveAuthority(config);
const credential=randomUUID()+randomUUID(),frontend=randomUUID();
const out=m=>{const raw=JSON.stringify(m)+'\n';if(Buffer.byteLength(raw)>1048576||process.stdout.writableLength>1048576)throw Error('output bound');process.stdout.write(raw);};
const server=createServer((req,res)=>{
 if(req.headers.authorization!==`Bearer ${credential}`)return res.writeHead(401).end();
 if(req.url.endsWith('/inference'))return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({kind:'budget_exhausted',message:'recorded-only service; inference disabled',retry_at:new Date(Date.now()+3600000).toISOString()}));
 if(req.url.includes('/git/'))return res.writeHead(403).end();
 fatal=Error('unsupported backend platform request');res.writeHead(403).end();
});
const {WebSocketServer}=createRequire(join(source,'package.json'))('ws');
const wss=new WebSocketServer({server,maxPayload:1048576,verifyClient:info=>info.req.headers.authorization===`Bearer ${credential}`});
wss.on('connection',(ws,req)=>{
 if(req.url.endsWith('/connection'))return;
 if(backend||!req.url.endsWith('/aide/1.0.0/backend')){fatal=Error('backend identity mismatch');ws.close();return;}
 backend=ws;ws.send(JSON.stringify({binding:{backend_id:frontend,version:'1.0.0',max_message_bytes:1048576}}));
 ws.on('close',()=>{if(!closing)fatal=Error('backend connection lost');});
 ws.on('message',buf=>{if(fatal||closing)return;try{
  const {message}=JSON.parse(buf);
  if(message.method==='surface.act'){authority.authorize();out(message);}
  else if(message.id==='open'){if(message.error)throw Error('backend session refused');opened=true;out({product:'ready',backendPid:child.pid});}
  else if(!message.method&&message.error)throw Error('backend rejected event');
 }catch(error){fatal=error;}});
 ws.send(JSON.stringify({frontend_id:frontend,message:{jsonrpc:'2.0',id:'open',method:'session.open',params:{source:'surface',scope:{scope:'workspace',coworld:null,league:null}}}}));
});
const lines=createInterface({input:process.stdin});
for(const name of ['SIGTERM','SIGINT'])process.on(name,()=>{closing=true;});
lines.on('line',line=>{if(fatal||closing)return;try{
 if(Buffer.byteLength(line)>1048576||!opened)throw Error('relay not ready/bounded');
 const message=unpackSelectedEvent(JSON.parse(line),config.binding.events);
 authority.observe(message);
 const raw=JSON.stringify({frontend_id:frontend,message});
 if(Buffer.byteLength(raw)>1048576||backend.bufferedAmount>1048576)throw Error('relay output bound');
 backend.send(raw);
}catch(error){fatal=error;}});
lines.on('close',()=>{closing=true;});
let log;
try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 writeFileSync(join(boot,'bootstrap.json'),JSON.stringify({workspace_id:'helper-product',platform_url:`http://127.0.0.1:${server.address().port}`,credential}),{mode:0o600});
 log=openSync(join(state,'backend.log'),'wx',0o600);
 const env=Object.fromEntries(['PATH','HOME','LANG','LC_ALL','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
 child=spawn(process.execPath,[join(runtime,'server.js')],{detached:true,env:{...env,AIDE_BOOTSTRAP:join(boot,'bootstrap.json'),AIDE_STATE_DIR:state},stdio:['ignore',log,log]});
 const deadline=Date.now()+30000;
 while(!closing){
  if(fatal)throw fatal;
  if(child.exitCode!==null||child.signalCode!==null)throw Error('backend exited');
  if(!opened&&Date.now()>deadline)throw Error('backend startup timed out');
  const policyLog=join(state,'data/general/logs/product.log');
  if(existsSync(policyLog)&&/--- ended [^\n]+: (?!exit code 0)[^\n]+/.test(readFileSync(policyLog,'utf8')))throw Error('product policy failed');
  await sleep(20);
 }
 if(fatal)throw fatal;
}catch{process.stderr.write('product backend failed; private artifacts retained\n');process.exitCode=1;}
finally{
 closing=true;lines.close();process.stdin.destroy();
 if(child){try{process.kill(-child.pid,'SIGTERM');}catch{}await sleep(200);try{process.kill(-child.pid,'SIGKILL');}catch{}await new Promise(r=>child.exitCode!==null||child.signalCode!==null?r():child.once('exit',r));}
 for(const ws of wss.clients)ws.terminate();wss.close();await new Promise(r=>server.close(r));if(log!==undefined)closeSync(log);
}
