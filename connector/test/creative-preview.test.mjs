import {test} from 'node:test';
import assert from 'node:assert/strict';
import {previewApproval} from '../creative-preview.mjs';
import {CreativeBuilds} from '../creative-build.mjs';
import {buildRequest,BUILD_OPS} from '../../driver/src/creative-build-job.mjs';
const body='h_12345678',request=buildRequest({source:{x:-6,y:78,z:7},design:{revision:'v1',origin:{x:0,y:78,z:0},cells:[{x:0,y:0,z:0,block:'minecraft:stone'}]},approval:'owner-token'});
const context={moves:'fly',inventory_stacks:1,reach:4,claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},pos:{x:0,y:78,z:0},reserved:[{x:0,y:78,z:0}]};
function fixture(){
 const route={server:'s',capabilities:{ops:[...BUILD_OPS,'mc.preview']}};
 const calls=[],c={routes:new Map([[body,route]]),servers:new Map([['s',{lastSend:0,connectionGap:0,bodyNext:new Map()}]]),options:{now:()=>1000},act:async(op,b,args,options)=>{
  calls.push({op,body:b,args,options});return {source:'adapter',result:{status:'done',evidence:{preview:args.op==='cancel'?{state:'cancelled'}:{state:'leased',lease:'12345678-1234-1234-1234-123456789012',digest:request.digest,revision:'v1',context}}}};
 }};return {c,route,calls};
}
test('adapter approval consumes exact digest/token then rechecks original lease; no caller context',async()=>{
 const {c,route,calls}=fixture(),port=previewApproval(c),lease=await port({body,request,route});
 assert.deepEqual(calls[0].args,{op:'consume',approval:request.approval,digest:request.digest});assert.deepEqual(lease.context,context);assert.equal(lease.valid(),true);
 assert.equal(await lease.refresh(),true);assert.equal(calls[1].args.lease,lease.previewLease);
 c.act=async()=>({source:'adapter',result:{status:'rejected',code:'authority_revoked'}});
 assert.equal(await lease.refresh(),false);assert.equal(lease.valid(),false);
});
test('no advertised preview and mismatched/uncertain consume never grants authority',async()=>{
 const {c,route,calls}=fixture();route.capabilities.ops=BUILD_OPS;
 await assert.rejects(previewApproval(c)({body,request,route}),/preview_unavailable/);assert.equal(calls.length,0);
 route.capabilities.ops=[...BUILD_OPS,'mc.preview'];c.act=async()=>({source:'local',result:{status:'done'}});
 assert.equal(await previewApproval(c)({body,request,route}),null);
 c.act=async()=>({source:'adapter',result:{status:'done',evidence:{preview:{state:'leased',lease:'x',digest:'wrong',revision:'v1'}}}});
 assert.equal(await previewApproval(c)({body,request,route}),null);
});
test('route replacement fences lease even before a stale successful check',async()=>{
 const {c,route}=fixture(),lease=await previewApproval(c)({body,request,route});
 c.routes.set(body,{...route});assert.equal(lease.valid(),false);assert.equal(await lease.refresh(),false);
});
test('asynchronous approval reserves body and cancellation fences late approval before controller effects',async()=>{
 const {c,calls}=fixture();let release;const waiting=new Promise(r=>release=r);
 const jobs=new CreativeBuilds(c,()=>waiting),envelope={body,source:request.source,design:{revision:'v1',origin:{x:0,y:0,z:0},cells:request.placements},approval:request.approval};
 const start=jobs.start(envelope);assert.equal(jobs.active(body),true);await assert.rejects(jobs.start(envelope),/busy/);
 await jobs.stop(body);release({context,valid:()=>true});await assert.rejects(start,/cancelled/);assert.deepEqual(calls.map(c=>c.op),['mc.stop']);assert.equal(jobs.active(body),false);jobs.close();
});
test('Stop while default consume is paced prevents consume and revokes only its approval',async()=>{
 const {c,calls}=fixture();c.options.now=()=>Date.now();c.servers.get('s').lastSend=Date.now();c.servers.get('s').connectionGap=40;
 const jobs=new CreativeBuilds(c,previewApproval(c));
 const start=jobs.start({body,source:request.source,design:{revision:'v1',origin:{x:0,y:0,z:0},cells:request.placements},approval:request.approval});
 const rejected=assert.rejects(start,/cancelled/);await jobs.stop(body);await rejected;
 assert.deepEqual(calls.filter(c=>c.op==='mc.preview').map(c=>c.args),[{op:'cancel',approval:request.approval}]);assert.ok(calls.some(c=>c.op==='mc.stop'&&c.options.safetyStop));jobs.close();
});
test('pending Stop clears native draft before scoped cleanup and preserves stopped receipt',async()=>{
 const {c,calls}=fixture();let grant=request.approval,finish,cleaned;
 const cleanup=new Promise(r=>cleaned=r);
 c.options.now=()=>Date.now();c.servers.get('s').lastSend=Date.now();c.servers.get('s').connectionGap=40;
 const original=c.act;c.act=async(...a)=>{
  if(a[0]==='mc.stop'){calls.push({op:a[0],args:a[2],options:a[3]});grant=null;return {source:'adapter',result:{status:'done',code:'stopped'}};}
  if(a[2].op==='cancel'){assert.equal(grant,null,'Stop really revoked the native draft');const out=await original(...a);cleaned();return out;}
  return new Promise(r=>finish=r);
 };
 const jobs=new CreativeBuilds(c,previewApproval(c));
 const start=jobs.start({body,source:request.source,design:{revision:'v1',origin:{x:0,y:0,z:0},cells:request.placements},approval:request.approval});
 const rejected=assert.rejects(start,/cancelled/);const out=await jobs.stop(body);await rejected;
 assert.equal(out.result.code,'stopped');assert.equal(jobs.active(body),false);assert.equal(finish,undefined);
 await cleanup;
 assert.deepEqual(calls.filter(c=>c.op==='mc.preview').map(c=>c.args),[{op:'cancel',approval:request.approval}]);jobs.close();
});
test('late consumed grant is released after Stop',async()=>{
 const {c,calls}=fixture(),port=previewApproval(c);let finish;
 const original=c.act;c.act=(...a)=>a[2].op==='consume'?new Promise(r=>finish=()=>original(...a).then(r)):original(...a);
 const jobs=new CreativeBuilds(c,port);
 const start=jobs.start({body,source:request.source,design:{revision:'v1',origin:{x:0,y:0,z:0},cells:request.placements},approval:request.approval});
 const rejected=assert.rejects(start,/cancelled/);await jobs.stop(body);finish();await rejected;
 assert.ok(calls.some(c=>c.args.op==='cancel'&&c.args.lease));assert.equal(jobs.active(body),false);jobs.close();
});
test('old pending Stop never cancels a successor admitted during scoped cleanup',async()=>{
 const {c}=fixture();let unblock,oldGrant,queryDone;let attempts=0;
 const port=()=>++attempts===1?new Promise(r=>oldGrant=r):{context,valid:()=>true};
 port.cancel=()=>new Promise(r=>unblock=r);
 c.act=async(op)=>op==='mc.query'?new Promise(r=>queryDone=()=>r({source:'local'})):{source:'local'};
 const jobs=new CreativeBuilds(c,port),args={body,source:request.source,design:{revision:'v1',origin:{x:0,y:0,z:0},cells:request.placements},approval:request.approval};
 const first=jobs.start(args),rejected=assert.rejects(first,/cancelled/),stopped=jobs.stop(body);
 const next=await jobs.start(args);assert.equal(jobs.active(body),true);unblock();await stopped;assert.equal(jobs.active(body),true);
 oldGrant({context,valid:()=>true});await rejected;queryDone();jobs.close();assert.ok(next.job_id);
});
test('cleanup retries only known-unsent paced dispositions, never uncertain sends',async()=>{
 const {c,route}=fixture(),port=previewApproval(c),lease=await port({body,request,route});let tries=0;
 c.act=async()=>++tries===1?{source:'local',result:{code:'paced'}}:{source:'adapter',result:{status:'done',evidence:{preview:{state:'cancelled'}}}};
 await lease.release();assert.equal(tries,2);await lease.release();assert.equal(tries,2);
 const {c:d,route:r}=fixture(),other=await previewApproval(d)({body,request,route:r});let sent=0;
 d.act=async()=>{sent++;return {source:'uncertain'};};await assert.rejects(other.release(),/preview_cleanup_uncertain/);await assert.rejects(other.release(),/preview_cleanup_uncertain/);assert.equal(sent,1);
});
test('cleanup cannot sleep or dispatch beyond its budget after a paced refusal',async()=>{
 const {c,route}=fixture(),lease=await previewApproval(c)({body,request,route});let sent=0;
 c.act=async()=>{sent++;c.servers.get('s').bodyNext.set(body,c.options.now()+20000);return {source:'local',result:{code:'paced'}};};
 await assert.rejects(lease.release(),/preview_cleanup_unsent/);assert.equal(sent,1);
 c.servers.get('s').bodyNext.clear();c.act=async()=>{sent++;return {source:'adapter',result:{status:'done',evidence:{preview:{state:'cancelled'}}}};};
 await lease.release();assert.equal(sent,2,'known-unsent cleanup can be attempted again, never uncertainty');
});
test('concurrent release shares exact pending completion and positive receipt',async()=>{
 const {c,route}=fixture(),lease=await previewApproval(c)({body,request,route});let finish,sent=0;
 c.act=()=>{sent++;return new Promise(r=>finish=r);};
 const a=lease.release(),b=lease.release();assert.equal(a,b);assert.equal(lease.valid(),false);
 let settled=false;b.then(()=>settled=true);await new Promise(r=>setImmediate(r));assert.equal(settled,false);assert.equal(sent,1);
 finish({source:'adapter',result:{status:'done',evidence:{preview:{state:'cancelled'}}}});
 await Promise.all([a,b]);assert.equal(settled,true);assert.equal(lease.release(),a);assert.equal(sent,1);
});
for(const result of [{source:'local',result:{status:'failed',code:'timeout'}},{source:'adapter',result:{status:'done',evidence:{preview:{state:'leased'}}}},null]){
 test(`missing positive cancel receipt fails closed: ${JSON.stringify(result)}`,async()=>{
  const {c,route}=fixture(),lease=await previewApproval(c)({body,request,route});let sent=0;
  c.act=async()=>{sent++;return result;};const a=lease.release();await assert.rejects(a,/preview_cleanup_uncertain/);
  assert.equal(lease.release(),a);await assert.rejects(lease.release(),/preview_cleanup_uncertain/);assert.equal(sent,1);
 });
}
test('late successful check can never resurrect a released lease',async()=>{
 const {c,route}=fixture(),lease=await previewApproval(c)({body,request,route}),original=c.act;let finish;
 c.act=(...a)=>a[2].op==='check'?new Promise(r=>finish=()=>original(...a).then(r)):original(...a);
 const check=lease.refresh();await lease.release();assert.equal(lease.valid(),false);finish();
 assert.equal(await check,false);assert.equal(lease.valid(),false);
});
test('revoked delayed check scopes automatic Stop and cleanup to old lease, preserving successor',async()=>{
 const {c,calls}=fixture();let finishCheck,preview='old',activeLease='12345678-1234-1234-1234-123456789012';
 const original=c.act;c.act=async(op,b,args,options)=>{
  if(op==='mc.preview'&&args.op==='check')return new Promise(r=>finishCheck=r);
  if(op==='mc.stop'){
   calls.push({op,args,options});
   if(options.previewLease&&options.previewLease!==activeLease)return {source:'adapter',result:{status:'rejected',code:'authority_revoked'}};
   if(!options.previewLease){preview=null;activeLease=null;}
   return {source:'adapter',result:{status:'done',code:'stopped'}};
  }
  if(args.op==='cancel'){
   calls.push({op,args,options});if(args.lease===activeLease){preview=null;activeLease=null;}
   return {source:'adapter',result:{status:'done',evidence:{preview:{state:'cancelled'}}}};
  }
  return original(op,b,args,options);
 };
 const jobs=new CreativeBuilds(c,previewApproval(c));
 const job=await jobs.start({body,source:request.source,design:{revision:'v1',origin:{x:0,y:0,z:0},cells:request.placements},approval:request.approval});
 while(!finishCheck)await new Promise(r=>setImmediate(r));
 preview='successor';activeLease=null;
 finishCheck({source:'adapter',result:{status:'rejected',code:'authority_revoked'}});
 while(!calls.some(c=>c.args.op==='cancel'))await new Promise(r=>setImmediate(r));
 const barriers=calls.filter(c=>c.op==='mc.stop');assert.equal(barriers.length,1);
 assert.equal(barriers[0].options.previewLease,'12345678-1234-1234-1234-123456789012');
 assert.equal(preview,'successor');assert.equal(calls.filter(c=>c.args.op==='cancel').at(-1).args.lease,barriers[0].options.previewLease);
 assert.equal(jobs.status({body,job_id:job.job_id}).done,false);
 assert.equal(jobs.status({body,job_id:job.job_id}).stop_unconfirmed,true,'refused scoped Stop is not forged success');
 await jobs.stop(body);assert.equal(preview,null,'explicit emergency Stop is still bare');jobs.close();
});
test('pending approval cleanup failure never swallows native Stop',async()=>{
 const {c,calls}=fixture();let grant;const port=()=>new Promise(r=>grant=r);
 port.cancel=()=>{throw Error('preview_cleanup_uncertain');};const jobs=new CreativeBuilds(c,port);
 const start=jobs.start({body,source:request.source,design:{revision:'v1',origin:{x:0,y:0,z:0},cells:request.placements},approval:request.approval});
 const rejected=assert.rejects(start,/cancelled/);await assert.rejects(jobs.stop(body),/preview_cleanup_uncertain/);
 assert.deepEqual(calls.map(c=>c.op),['mc.stop']);assert.equal(calls[0].options.safetyStop,true);
 grant(null);await rejected;jobs.close();
});
