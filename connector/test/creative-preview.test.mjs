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
  calls.push({op,body:b,args,options});return {source:'adapter',result:{status:'done',evidence:{preview:{state:'leased',lease:'12345678-1234-1234-1234-123456789012',digest:request.digest,revision:'v1',context}}}};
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
 assert.equal(await previewApproval(c)({body,request,route}),null);assert.equal(calls.length,0);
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
 await jobs.stop(body);release({context,valid:()=>true});await assert.rejects(start,/cancelled/);assert.equal(calls.length,0);assert.equal(jobs.active(body),false);jobs.close();
});
