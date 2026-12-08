// @ts-check
// Durable admitted INTENT, not a reducer/action/text outbox. Every new route
// reconstructs from that intent and reconciles through the pure build barrier.
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomUUID,createHash} from 'node:crypto';
import {recoverableBuildStep} from './recoverable-build-transition.mjs';
import {expandBuild} from '../../minds/core/build-shapes.js';
import {filterLine} from '../../minds/reply-filter/index.js';
const copy=structuredClone;
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const sync=dir=>{const fd=fs.openSync(dir,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}};
const inside=(p,c)=>p&&['x','y','z'].every(k=>Number.isSafeInteger(p[k])&&p[k]>=c.min[k]&&p[k]<=c.max[k]);
export class RecoverableBuildHost {
 #body;#context;#deliver;#custody;#binding;#directory;#file;#lock;#lease;#leaseAlive=false;#record;#memory;#closed=false;#busy=false;#released=false;
 #observe;#observing=false;#fault;
 constructor({body,root,context,deliver,claim,claimRevision,maxAgeMs=86400000,observeTransition=undefined}) {
  const c=context(body);
  if(!c?.custody||!c.owner||c.villager||c.capabilities?.moves!=='fly'
   ||!inside(claim?.min,claim)||!inside(claim?.max,claim)
   ||typeof claimRevision!=='string'||!claimRevision||claimRevision.length>128
   ||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<0||maxAgeMs>86400000)throw Error('invalid recoverable build admission');
  if(['mc.stop','mc.query','mc.goto','mc.view_container','mc.take','mc.place','mc.store','mc.reply'].some(op=>!c.ops.includes(op)))throw Error('missing build capability');
  this.#body=body;this.#context=context;this.#deliver=deliver;this.#custody=c.custody;
  if(observeTransition!==undefined&&typeof observeTransition!=='function')throw Error('invalid recovery observer');
  this.#observe=observeTransition;this.#memory={body};
  this.#binding={owner:c.owner,data_class:c.policy.data_class,body,claim:copy(claim),claimRevision,maxAgeMs};
  this.#directory=path.join(`${root}-builds`,hash({owner:c.owner,body}));
  fs.mkdirSync(this.#directory,{recursive:true,mode:0o700});
  for(const dir of [path.dirname(this.#directory),this.#directory]){const s=fs.lstatSync(dir);if(!s.isDirectory()||s.isSymbolicLink()||(s.mode&0o077)!==0)throw Error('unsafe build directory');}
  this.#file=path.join(this.#directory,'intent.json');this.#lock=path.join(this.#directory,'writer.lock');
  // The writer lock is acquired by open() before loading any durable intent.
 }
 static async open(options){
  const host=new RecoverableBuildHost(options);
  await host.#open();return host;
 }
 async #open(){
  const c=this.#context(this.#body);
  // OS advisory lock survives no process: parent SIGKILL closes the pipe and
  // releases it. No stale-PID unlink races or exclusions of unrelated writers.
  if(fs.existsSync(this.#lock)){const s=fs.lstatSync(this.#lock);if(!s.isFile()||s.isSymbolicLink())throw Error('unsafe build lock');}
  this.#lease=spawn('flock',['--nonblock',this.#lock,process.execPath,'-e',"process.stdout.write('locked\\n');process.stdin.resume();process.stdin.on('end',()=>process.exit(0));"],{stdio:['pipe','pipe','pipe']});
  const lease=this.#lease;
  await new Promise((resolve,reject)=>{
   lease.once('error',reject);lease.once('exit',()=>reject(Error('build writer already active or lock unavailable')));
   lease.stdout.once('data',()=>resolve(undefined));
  });
  this.#leaseAlive=true;
  lease.once('exit',()=>{this.#leaseAlive=false;this.#closed=true;lease.stdin.end();});
  lease.once('error',()=>{this.#leaseAlive=false;this.#closed=true;});
  try{
   if(fs.existsSync(this.#file)){
    const s=fs.lstatSync(this.#file);if(!s.isFile()||s.isSymbolicLink()||s.size>65536)throw Error('unsafe build intent');
    const r=JSON.parse(fs.readFileSync(this.#file,'utf8'));
    if(r.version!==1||hash(r.binding)!==hash(this.#binding)||!['active','done','terminal'].includes(r.status)
     ||!Array.isArray(r.seen)||r.seen.length>128||!r.seen.every(x=>typeof x==='string'&&x.length<=128)
     ||!Number.isSafeInteger(r.createdAtMs)||r.createdAtMs<0)throw Error('invalid build intent binding');
    this.#validate(r.job);this.#record=r;
   }
  }catch(e){await this.#release();throw e;}
 }
 #validate(job){
  if(!job||job.kind!=='build'||typeof job.id!=='string'||!job.id||job.id.length>128)throw Error('invalid durable build job');
  const cells=expandBuild(job.params),claim=this.#binding.claim;
  if(!inside(job.params.source,claim)||!inside({...job.params.source,y:job.params.source.y+1},claim)
   ||cells.some(p=>!inside(p,claim)))throw Error('build outside admitted claim');
 }
 #write(){
  if(!this.#leaseAlive||this.#lease.exitCode!==null)throw Error('build writer lease lost');
  const json=JSON.stringify(this.#record)+'\n';if(Buffer.byteLength(json)>65536)throw Error('build intent capacity exhausted');
  const temp=`${this.#file}.${randomUUID()}`,fd=fs.openSync(temp,'wx',0o600);
  try{fs.writeFileSync(fd,json);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  fs.renameSync(temp,this.#file);sync(this.#directory);
 }
 #current(){return !this.#closed&&this.#leaseAlive&&this.#lease.exitCode===null&&this.#context(this.#body)?.custody===this.#custody;}
 #feed(event){
  if(this.#observing){this.#fault=Error('reentrant recovery observer');this.close();throw this.#fault;}
  if(this.#closed||this.#fault)throw Error('recovery host unavailable');
  let out;
  try{
   out=recoverableBuildStep(copy(event),copy(this.#memory));
   if(this.#observe){
    this.#observing=true;
    const result=this.#observe(copy(event),copy(this.#memory),copy(out));
    if(result&&typeof result.then==='function'){Promise.resolve(result).catch(()=>{});throw Error('async recovery observer');}
    if(this.#closed||this.#fault)throw Error('recovery observer revoked host');
   }
  }catch(e){this.#fault=Error('recovery transition/capture failed');this.close();throw this.#fault;}
  finally{this.#observing=false;}
  this.#memory=out.memory;
  if(this.#record){
   if(this.#memory.buildTerminal||['needs-help','stopped'].includes(this.#memory.job?.status)&&!this.#memory.resumeEligible)this.#record.status='terminal';
   else if(this.#memory.job?.status==='done')this.#record.status='done';
   this.#write();
  }
  return out.actions;
 }
 #initialize(){
  // No old action IDs, completion counters, inventory, receipts or text loaded.
  this.#feed({kind:'recovery.initialize',body:this.#body,payload:{session:randomUUID().replaceAll('-','')}});
  this.#feed({kind:'build.context',body:this.#body,payload:{createdAtMs:this.#record.createdAtMs,claimRevision:this.#binding.claimRevision}});
  return this.#feed({kind:'job.start',body:this.#body,payload:copy(this.#record.job)});
 }
 async start(job){
  if(this.#closed||this.#busy||this.#record&&this.#record.status!=='done')throw Error('durable build occupied');
  const input=copy(job);input.id??=randomUUID();this.#validate(input);
  const seen=this.#record?.seen??[];if(seen.includes(input.id)||seen.length>=128)throw Error('durable build ID exhausted');
  if(!this.#current())throw Error('missing current build custody');
  this.#record={version:1,binding:copy(this.#binding),job:input,createdAtMs:Date.now(),status:'active',seen:[...seen,input.id]};this.#write();
  return this.#run(this.#initialize());
 }
 async resume(){
  if(this.#closed||this.#busy)throw Error('durable build unavailable');
  if(this.#record?.status!=='active')return {status:this.#record?.status??'idle',resumed:false};
  if(!this.#current())throw Error('missing fresh build custody');
  this.#initialize(); // emitted initial inventory is deliberately NOT dispatched
  this.#feed({kind:'transport.disconnected',body:this.#body});
  const actions=this.#feed({kind:'body.appeared',body:this.#body,payload:{session:randomUUID().replaceAll('-',''),nowMs:Date.now(),maxAgeMs:this.#binding.maxAgeMs,claimRevision:this.#binding.claimRevision}});
  return this.#run(actions);
 }
 async #run(actions){
  this.#busy=true;
  try{await this.#effects(actions);return {status:this.#memory.job?.status,resumed:!!this.#memory.buildSessions?.length};}
  finally{this.#busy=false;if(this.#closed)this.#release();}
 }
 async #effects(actions){
  for(const a of actions){
   if(!this.#current()){this.close();return;}
   if(a.kind==='mc.reply'){
    const j=this.#memory.job;
    const done=j?.status==='done'&&j.phase==='done'&&!j.held&&j.completed.length===j.placements.length
     &&a.payload.text===`Build complete: ${j.completed.length} / ${j.placements.length} cells verified.`;
    // Uncertain prior text is absent from disk. Only the newly reconciled
    // reducer can mint completion privilege in the current authenticated route.
    if(!done||filterLine(a.payload.text,this.#context(this.#body).policy,[],'template').decision!=='allow')continue;
   }else if(!a.kind.startsWith('mc.'))throw Error('unexpected recoverable build effect');
   const admit=()=>this.#current()&&(a.kind==='mc.reply'?!this.#memory.stop:
    (a.kind==='mc.stop'?this.#memory.stop:this.#memory.inFlight)?.action.correlation_id===a.correlation_id);
   if(!admit())continue;
   const event=await this.#deliver(copy(a),this.#custody,admit);
   if(!this.#current())return;
   if(event.kind==='mc.result')await this.#effects(this.#feed(event));
  }
 }
 receive(message){
  if(message.params?.body!==this.#body)return;
  if(['body.gone','body.appeared'].includes(message.method)){
   if(this.#record?.status==='active'){this.#record.status='terminal';this.#write();}
   this.close();
  }else if(message.method==='mc.state'&&!this.#current()&&!this.#closed)this.cancel();
 }
 snapshot(){return copy({status:this.#record?.status??'idle',job:this.#memory?.job??null});}
 async #release(){if(!this.#released){this.#released=true;const ended=this.#lease?.exitCode===null&&this.#lease?.signalCode===null?once(this.#lease,'exit'):null;this.#lease?.stdin.end();if(ended)await ended;}}
 cancel(){if(this.#record?.status==='active'&&this.#leaseAlive){this.#record.status='terminal';this.#write();}return this.close();}
 async close(){this.#closed=true;if(!this.#busy)await this.#release();}
}
