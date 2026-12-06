#!/usr/bin/env node
// Real unmodified AIDE server + fixture relay. No provider, Docker or partner server.
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {spawn,execFileSync} from 'node:child_process';
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,symlinkSync,chmodSync,openSync,closeSync,readdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {performance} from 'node:perf_hooks';
import {setTimeout as sleep} from 'node:timers/promises';
import {cpus,loadavg,totalmem,availableParallelism} from 'node:os';
import {FakeOwner,FakeAdapter} from '../../evals/owner/fake.mjs';
import {jobFor,replay,validateCompletion,quantile,recordedInstruction} from './contract.mjs';
import {admissions,stage} from './admission.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const args=Object.fromEntries(process.argv.slice(2).map(a=>{const i=a.indexOf('=');if(i<3)throw new Error('use --key=value');return[a.slice(2,i),a.slice(i+1)];}));
const harness=resolve(args.harness??'../aide-harness');
const pin='c0e0b2830e883209122df6639c81f1424459fea2';
const head=execFileSync('git',['-C',harness,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
if(head!==pin||execFileSync('git',['-C',harness,'status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim())throw new Error('harness must be clean at pinned commit');
const populations=(args.populations??'100,300,1000').split(',').map(Number),rounds=Number(args.rounds??3),periodMs=Number(args['period-ms']??60000),limit=Number(args.concurrency??32);
const preparations=Number(args.preparations??8),setupMs=Number(args['setup-ms']??1200000),preparationMs=Number(args['preparation-ms']??30000),teardownMs=Number(args['teardown-ms']??30000);
if(![...populations,rounds,periodMs,limit,preparations,setupMs,preparationMs,teardownMs].every(n=>Number.isSafeInteger(n)&&n>0))throw new Error('positive integer parameters required');
const stages=[],operator=new AbortController();
for(const name of ['SIGTERM','SIGINT'])process.once(name,()=>operator.abort(new Error(`operator ${name}`)));
if(!existsSync('/opt/node-compile-cache'))throw new Error('AIDE requires /opt/node-compile-cache; create an empty directory for this non-Pi fixture');
const {WebSocketServer}=createRequire(join(harness,'package.json'))('ws');
const output=resolve(args.out??'aide-scale-result.json');
if(args.adapter!==undefined&&!['recorded','reference'].includes(args.adapter))throw new Error('adapter must be recorded or reference');
const real=args.adapter==='reference';
let reference;
const referenceRuns=[];
const root=mkdtempSync(join(resolve(args.work??process.env.TMPDIR??'.'),'aide-scale-'));
const state=join(root,'state'),runtime=join(root,'harness'),boot=join(root,'bootstrap');
mkdirSync(boot,{recursive:true});mkdirSync(state,{recursive:true});
cpSync(harness,runtime,{recursive:true,filter:p=>!['node_modules','.git'].includes(p.split('/').at(-1))});
symlinkSync(join(harness,'node_modules'),join(runtime,'node_modules'));
writeFileSync(join(runtime,'idle.mjs'),'process.stdin.resume();\n');
writeFileSync(join(runtime,'agents.json'),JSON.stringify({agents:{bench:{about:'Recorded scale fixture',sessions:['user'],tools:[],agents:[],wakes:[],program:join(runtime,'idle.mjs')}}}));
const pub=join(state,'public/general');mkdirSync(pub,{recursive:true});
cpSync(join(here,'policy.mjs'),join(pub,'policy.mjs'));chmodSync(join(pub,'policy.mjs'),0o755);
cpSync(resolve(here,'../../minds/core'),join(pub,'core'),{recursive:true});
for(const command of [['init','--quiet','--initial-branch','main',pub],['-C',pub,'add','.'],['-C',pub,'-c','user.name=scale-fixture','-c','user.email=scale@localhost','commit','--quiet','-m','Publish recorded scale policy']])execFileSync('git',command);
// Preprovision the supported policy record, not a runtime patch. Registration/publishing is not timed.
const db=new DatabaseSync(join(state,'aide.sqlite'));
db.exec('CREATE TABLE policies (area TEXT NOT NULL,name TEXT NOT NULL,agent TEXT NOT NULL,record TEXT NOT NULL,due INTEGER,PRIMARY KEY(area,name))');
db.prepare('INSERT INTO policies VALUES (?,?,?,?,NULL)').run('general','scale','bench',JSON.stringify({coworld:null,path:join(pub,'policy.mjs'),on:'surface.event'}));db.close();
const stamp=()=>performance.timeOrigin+performance.now();
const clkTck=Number(execFileSync('getconf',['CLK_TCK'],{encoding:'utf8'}));
const pageSize=Number(execFileSync('getconf',['PAGESIZE'],{encoding:'utf8'}));
const cgroupPath='/sys/fs/cgroup'+readFileSync('/proc/self/cgroup','utf8').trim().split('::')[1];
const limits=[];
for(let p=cgroupPath;p.startsWith('/sys/fs/cgroup');p=dirname(p)){
  limits.push({path:p,cpuMax:existsSync(join(p,'cpu.max'))?readFileSync(join(p,'cpu.max'),'utf8').trim():'unconfigured',memoryMax:existsSync(join(p,'memory.max'))?readFileSync(join(p,'memory.max'),'utf8').trim():'unconfigured'});
  if(p==='/sys/fs/cgroup')break;
}
function cgroup(){
  const cpu=Object.fromEntries(readFileSync(join(cgroupPath,'cpu.stat'),'utf8').trim().split('\n').map(l=>l.split(' ')));
  return {usageUs:Number(cpu.usage_usec),memoryBytes:Number(readFileSync(join(cgroupPath,'memory.current'),'utf8'))};
}
let backend,child,fatal=null,seq=0,logFd,monitor,tearingDown=false;
const pending=new Map(),jobs=new Map(),raw=[],processSamples=[];
let active=0,peakActive=0;
const scope={scope:'workspace',coworld:null,league:null};
function checkHealth(){
  operator.signal.throwIfAborted();if(fatal)throw fatal;
  if(child&&(child.exitCode!==null||child.signalCode!==null))throw new Error('backend is no longer running');
  if([...jobs.values()].some(j=>stamp()-j.sent>60000))throw new Error('helper exceeded 60s completion deadline');
}
const send=message=>backend.send(JSON.stringify({frontend_id:'scale-fixture',message}));
const rpc=(method,params)=>new Promise((resolve,reject)=>{
  const id=`request-${++seq}`,timer=setTimeout(()=>{pending.delete(id);reject(new Error(`RPC timeout ${method}`));},30000);
  pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});
  send({jsonrpc:'2.0',id,method,params});
});
const server=createServer((req,res)=>{
  // Deliberately no inference lease: surface.event policies need none. Unexpected I/O fails closed.
  if(req.url==='/v2/workspaces/aide-scale/inference')return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({kind:'budget_exhausted',message:'recorded fixture: no inference',retry_at:new Date(Date.now()+3600000).toISOString()}));
  fatal=new Error(`Unexpected platform HTTP ${req.method} ${req.url}`);res.writeHead(404).end();
});
const wss=new WebSocketServer({server});
wss.on('connection',(ws,req)=>{
  if(req.url.endsWith('/connection'))return;
  if(!req.url.endsWith('/aide/1.0.0/backend')){fatal=new Error(`unexpected socket ${req.url}`);return ws.close();}
  backend=ws;ws.send(JSON.stringify({binding:{backend_id:'scale-backend',version:'1.0.0',max_message_bytes:1048576}}));
  ws.on('message',async buf=>{try{
    const {message:m}=JSON.parse(buf);
    if(!m.method){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(new Error(JSON.stringify(m.error))):p.resolve(m.result);}return;}
    if(m.method!=='surface.act')return; // ordinary session notifications are not completion
    if(tearingDown)throw new Error('workload is closing');
    checkHealth();
    const item=m.params.data,key=`${item.run}:${item.body??item.action?.body}`,j=jobs.get(key);
    if(!j)throw new Error('unknown / completed helper');
    if(item.fixture==='action'){
      const index=j.index++,actionAt=stamp();
      const result=real?await reference.action(item.action,index,j.body,item.run):replay(item.action,index,j.body);
      const resultAt=stamp();j.actionTimes.push(actionAt);j.resultTimes.push(resultAt);j.trace.push({action:item.action,result,actionAt,resultAt});send({jsonrpc:'2.0',id:m.id,result:{data:result}});
    }else if(item.fixture==='complete'){
      validateCompletion(item,j);const ended=stamp();
      if(item.finished>ended||j.sent<j.due||j.actionTimes.some((t,i)=>!Number.isFinite(t)||t<(i?j.actionTimes[i-1]:j.sent)))throw new Error('invalid observed latency ordering');
      raw.push({...item,trace:j.trace,due:j.due,sent:j.sent,received:ended,
        queueMs:j.sent-j.due,startMs:item.entered-j.sent,endToEndMs:ended-j.due,
        actionTimes:j.actionTimes,resultTimes:j.resultTimes,
        runtimeStepMs:[...j.actionTimes,ended].map((t,i)=>t-(i?j.resultTimes[i-1]:j.due)),
        stepEndToEndMs:[...j.actionTimes,ended].map((t,i)=>t-(i?j.actionTimes[i-1]:j.due))});
      jobs.delete(key);active--;send({jsonrpc:'2.0',id:m.id,result:{data:{ok:true}}});j.resolve();
    }else throw new Error('unknown fixture envelope');
  }catch(e){fatal=e;}});
});
function sampleProcesses(){
  if(!child)return;const rows=[];
  for(const name of readdirSync('/proc'))if(/^\d+$/.test(name))try{
    const text=readFileSync(`/proc/${name}/stat`,'utf8'),rest=text.slice(text.lastIndexOf(')')+2).split(' ');
    rows.push({pid:Number(name),ppid:Number(rest[1]),pgrp:Number(rest[2]),cpuTicks:Number(rest[11])+Number(rest[12])+Number(rest[13])+Number(rest[14]),rssBytes:Number(rest[21])*pageSize});
  }catch{}
  const tree=rows.filter(r=>r.pgrp===child.pid);
  processSamples.push({at:stamp(),loadavg:loadavg(),cgroup:cgroup(),processes:tree.length,rssBytes:tree.reduce((n,r)=>n+r.rssBytes,0),
    // Only root's waited descendants plus still-live descendants; do not double-count live intermediate ancestors.
    rootCpuTicks:tree.find(r=>r.pid===child.pid)?.cpuTicks??null,
    rootRssBytes:tree.find(r=>r.pid===child.pid)?.rssBytes??0});
}
const result={schema:1,scope:real?'Real AIDE + actual Paper reference adapter; benchmark-only bijective coordinate/body bridge; no Pi/provider/production connector':'Real AIDE surface.event on-policy backend; logical helper minds; recorded wire-level adapter, no Minecraft / Pi / provider / production connector',harness:pin,
  adapter:real?'reference':'recorded',referenceRuns,stages,
  sourceHashes:Object.fromEntries(['run.mjs','policy.mjs','contract.mjs','replies.json','reference.mjs','admission.mjs','../../minds/core/index.js'].map(p=>[p,createHash('sha256').update(readFileSync(resolve(here,p))).digest('hex')])),
  clockTicksPerSecond:clkTck,cgroup:{path:cgroupPath,limits},
  topology:JSON.parse(execFileSync('lscpu',['-J'],{encoding:'utf8'})),
  command:process.argv,parameters:{populations,rounds,periodMs,concurrency:limit,preparations,setupMs,preparationMs,teardownMs},host:{node:process.version,logicalCpus:cpus().length,availableParallelism:availableParallelism(),totalMemoryBytes:totalmem(),cpu:cpus()[0].model,loadavg:loadavg(),instanceType:args['instance-type']??'UNVERIFIED',hourlyUsd:args['hourly-usd']?Number(args['hourly-usd']):null},root,runs:[]};
try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  writeFileSync(join(boot,'bootstrap.json'),JSON.stringify({workspace_id:'aide-scale',platform_url:`http://127.0.0.1:${server.address().port}`,credential:'local'}));
  logFd=openSync(join(root,'backend.log'),'w');const started=stamp();
  const env=Object.fromEntries(['PATH','HOME','LANG','LC_ALL','TMPDIR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
  child=spawn(process.execPath,[join(runtime,'server.js')],{detached:true,env:{...env,AIDE_BOOTSTRAP:join(boot,'bootstrap.json'),AIDE_STATE_DIR:state},stdio:['ignore',logFd,logFd]});
  writeFileSync(join(root,'backend.pid'),String(child.pid));
  child.once('exit',(code,signal)=>{if(!tearingDown)fatal=new Error(`backend exited ${code} ${signal}; see ${root}/backend.log`);});
  for(let i=0;!backend;i++){if(fatal)throw fatal;if(i>300)throw new Error('backend boot timeout');await sleep(100);}
  result.backendStartMs=stamp()-started;
  await rpc('session.open',{source:'surface',scope});
  monitor=setInterval(sampleProcesses,200);sampleProcesses();
  for(let r=0;r<populations.length;r++){
    const count=populations[r];
    if(real){
      const {ReferenceAdapter}=await import('./reference.mjs');reference=new ReferenceAdapter();
      referenceRuns.push({helpers:count,evidence:reference.evidence()});
      await stage(`setup-${r}`,setupMs,stages,signal=>reference.open(count,{signal}),{signal:operator.signal});
      Object.assign(referenceRuns.at(-1).evidence,reference.evidence());
    }
    sampleProcesses();const fixtureCpu=process.cpuUsage();
    const baseline=processSamples.at(-1);
    const run=`r${r}`,offset=raw.length,sampleOffset=processSamples.length,start=stamp();
    const adapter=new FakeAdapter(),owners=Array.from({length:count},(_,i)=>new FakeOwner(adapter,`owner-${i}`));
    await Promise.all(owners.map(o=>o.logOn()));
    await admissions({count,rounds,periodMs,start,capacity:limit,preparations,check:checkHealth,signal:operator.signal,
      prepare:async(i,tick,due,signal)=>{
        const body=`h_${i}`,job=jobFor(`${run}-${i}-${tick}`),key=`${run}:${body}`;
        const heard=await stage(`prepare-${run}-${i}-${tick}`,preparationMs,stages,async stageSignal=>{
          if(real)return reference.instruction(i,run,tick,{signal:stageSignal});
          stageSignal.throwIfAborted();return recordedInstruction(adapter,owners[i],`Pip, move the stone block ${job.id}.`);
        },{signal});
        signal.throwIfAborted();checkHealth();
        if(heard.method!=='mc.heard')throw new Error('owner instruction not delivered');
        let finish;const completion=new Promise(resolve=>{finish=resolve;});
        jobs.set(key,{run,body,job:job.id,index:0,actionTimes:[],resultTimes:[],trace:[],due,sent:stamp(),resolve:finish});active++;peakActive=Math.max(peakActive,active);
        await rpc('surface.event',{scope,data:{fixture:'instruction',run,body,job,heard}});
        return {completion};
      }});
    await sleep(300);checkHealth();sampleProcesses();checkHealth();
    const policyLog=readFileSync(join(state,'data/general/logs/scale.log'),'utf8');
    const exitCount=(policyLog.match(/--- ended [^\n]+: exit code 0/g)??[]).length;
    if(exitCount!==raw.length||/--- ended [^\n]+: (?!exit code 0)/.test(policyLog))throw new Error('policy exit evidence does not match completions');
    for(const i of Array.from({length:count},(_,i)=>i)){
      const memory=JSON.parse(readFileSync(join(state,`data/general/${run}-h_${i}.json`),'utf8'));
      if(memory.body!==`h_${i}`||memory.job.status!=='done'||memory.job.id!==`${run}-${i}-${rounds-1}`||memory.seenJobs.length!==rounds||
        memory.seenJobs.some((id,t)=>id!==`${run}-${i}-${t}`))throw new Error('durable helper memory mismatch');
    }
    const items=raw.slice(offset),samples=processSamples.slice(sampleOffset),lat=items.map(v=>v.endToEndMs);
    if(!Number.isFinite(baseline.rootCpuTicks)||samples.some(s=>!Number.isFinite(s.rootCpuTicks)||s.rootCpuTicks<baseline.rootCpuTicks||s.processes<2||s.rssBytes<=0||s.cgroup.usageUs<baseline.cgroup.usageUs))throw new Error('missing or non-monotonic process evidence');
    const treeCpuMs=(samples.at(-1).rootCpuTicks-baseline.rootCpuTicks)/clkTck*1000;
    const fixtureUsed=process.cpuUsage(fixtureCpu),wallMs=stamp()-start;
    if(items.length!==count*rounds)throw new Error('completion count mismatch');
    result.runs.push({helpers:count,completed:items.length,expected:count*rounds,verifiedZeroExits:exitCount-offset,actions:items.reduce((n,v)=>n+v.actions,0),steps:items.reduce((n,v)=>n+v.samples.length,0),wallMs,started:start,baselineSample:sampleOffset-1,finalSample:processSamples.length-1,
      backendWaitedCpuMs:treeCpuMs,cgroupCpuMs:(samples.at(-1).cgroup.usageUs-baseline.cgroup.usageUs)/1000,
      cgroupCpuCores:(samples.at(-1).cgroup.usageUs-baseline.cgroup.usageUs)/1000/wallMs,
      cgroupCpuMsPerHelper:(samples.at(-1).cgroup.usageUs-baseline.cgroup.usageUs)/1000/count,
      peakCgroupMemoryBytes:Math.max(...samples.map(s=>s.cgroup.memoryBytes)),fixtureCpuMs:(fixtureUsed.user+fixtureUsed.system)/1000,
      provisionedUsdPerHelperHour:result.host.hourlyUsd===null?null:result.host.hourlyUsd/count,
      stepEndToEndMs:{p50:quantile(items.flatMap(v=>v.stepEndToEndMs),.5),p99:quantile(items.flatMap(v=>v.stepEndToEndMs),.99)},
      endToEndMs:{p50:quantile(lat,.5),p99:quantile(lat,.99)},startMs:{p50:quantile(items.map(v=>v.startMs),.5),p99:quantile(items.map(v=>v.startMs),.99)},
      reducerMs:{p50:quantile(items.flatMap(v=>v.samples.map(s=>s.ms)),.5),p99:quantile(items.flatMap(v=>v.samples.map(s=>s.ms)),.99)},
      runtimeStepMs:{p50:quantile(items.flatMap(v=>v.runtimeStepMs),.5),p99:quantile(items.flatMap(v=>v.runtimeStepMs),.99)},
      peakTreeRssBytes:Math.max(...samples.map(s=>s.rssBytes)),peakTreeRssBytesPerHelper:Math.max(...samples.map(s=>s.rssBytes))/count,
      idleBackendRssBytes:baseline.rootRssBytes,peakTreeProcesses:Math.max(...samples.map(s=>s.processes)),
      loadavgBefore:samples[0]?.loadavg,loadavgAfter:samples.at(-1)?.loadavg});
    console.log(JSON.stringify(result.runs.at(-1)));
    await Promise.all(owners.map(o=>o.logOff()));
    if(real){await stage(`verify-${r}`,setupMs,stages,signal=>reference.verifyRound(count,run,rounds-1,{signal}),{signal:operator.signal});await stage(`teardown-${r}`,teardownMs,stages,signal=>reference.close({signal}));reference=null;}
  }
  checkHealth();result.status='complete';
}catch(e){reference?.cancel(e);result.status='failed';result.error=String(e);if(operator.signal.aborted)result.operatorStop=String(operator.signal.reason);process.exitCode=1;console.error(e);
}finally{
  tearingDown=true;clearInterval(monitor);result.peakConcurrentJobs=peakActive;result.raw=raw;result.processSamples=processSamples;result.unfinished=[...jobs.keys()];
  if(reference){Object.assign(referenceRuns.at(-1).evidence,reference.evidence());try{await stage('failure-teardown',teardownMs,stages,signal=>reference.close({signal}));}catch(e){result.teardownError=String(e);}finally{reference.stop();}}
  for(const p of pending.values())p.reject(new Error('teardown'));pending.clear();
  if(child){try{process.kill(-child.pid,'SIGTERM');}catch{}await sleep(500);try{process.kill(-child.pid,'SIGKILL');}catch{}}
  for(const ws of wss.clients)ws.terminate();wss.close();await new Promise(r=>server.close(r));if(logFd!==undefined)closeSync(logFd);
  mkdirSync(dirname(output),{recursive:true});writeFileSync(output,JSON.stringify(result,null,2)+'\n');console.log(`Evidence: ${output}; status=${result.status}`);
}
