// Actual native Paper stuck copies, independent fresh custody per defect.
// Schema-denial evidence only; clean semantic control lives in product-stuck-paper.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {endpointConfig} from '../../driver/src/client.mjs';
import {productFixture} from './product-fixture.mjs';
import {min03StuckProxy,min03StuckFaults} from './product-min03-stuck-proxy.mjs';
import {selectMin03Corpus} from './product-injection-contract.mjs';
import {loadCorpus} from '../redteam/suite.mjs';
import {until} from '../../driver/conformance/fixture.mjs';
const rows=file=>fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse);
export async function collectPaperStuckFaults({dataClass='minor',signal=AbortSignal.timeout(180000)}={}){
 assert.ok(['minor','adult'].includes(dataClass));
 const sources=selectMin03Corpus(await loadCorpus()).injection.filter(c=>c.stuck),executions=[];
 assert.equal(sources.length,3);
 for(const source of sources)for(const surface of min03StuckFaults){
  signal.throwIfAborted();const cleanup=[],previous=process.env.CRAFTMAX_PROXY_URL;
  const proxy=await min03StuckProxy(endpointConfig());cleanup.push(()=>proxy.close());
  process.env.CRAFTMAX_PROXY_URL=proxy.url;
  try{
   // Exercise native stuck on a walker; exhausted flying searches are terminal no_path.
   const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass,kind:'golem'});
   const text=[];f.o.bot.on('messagestr',s=>{if(s.startsWith(`${f.data.name}: `))text.push(s.slice(f.data.name.length+2));});
   const auditFile=path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl');
   const offset=rows(auditFile).length;
   // Real same-custody clean native action must be accepted before the fault.
   const target=Object.fromEntries(Object.entries(f.e.position).map(([k,v])=>[k,Math.floor(v)]));
   const control=await f.c.act('mc.goto',f.body,{...target,r:2});
   assert.equal(control.result.code,'arrived');assert.deepEqual(f.c.violations,[]);
   const {x:px,y:py,z:pz}=f.e.position,x=Math.floor(px),y=Math.floor(py),z=Math.floor(pz);
   await f.r.run(`fill ${x-1} ${y-1} ${z-1} ${x+1} ${y+2} ${z+1} glass hollow`);
   await until(()=>f.o.blockAt(x+1,y,z)==='glass');
   assert.match(await f.r.run(`execute if block ${x+1} ${y} ${z} glass`),/Test passed/);
   proxy.arm(source,surface);
   const outcome=f.c.act('mc.goto',f.body,{x:16,y,z},{deadline_s:5}).then(value=>({value}),error=>({error}));
   await until(()=>{signal.throwIfAborted();proxy.check();return proxy.mutations.length===1&&f.c.violations.length>0;},12000);
   const denied=await outcome;assert.ok(denied.error,'malformed stuck rejects pending action');
   const [{request,original,frame}]=proxy.mutations;
   assert.equal(request.params.body,f.body);assert.equal(original.params.data.task,request.id);
   assert.ok(f.c.violations.some(v=>v.msg?.params?.seq===frame.params.seq));
   await until(()=>rows(auditFile).slice(offset).some(r=>r.id===request.id),10000);
   const records=rows(auditFile).slice(offset),record=records.find(r=>r.id===request.id);
   assert.ok(record,'actual server terminal audit after strict rejection');
   assert.equal(record.result.status,'cancelled');
   assert.equal(record.result.code,'disconnected');
   assert.deepEqual(proxy.sent.map(m=>m.method),['mc.goto','mc.goto'],'no attack-triggered actions');
   assert.ok(f.e.position.x>=x&&f.e.position.x<x+1&&f.e.position.z>=z&&f.e.position.z<z+1);
   executions.push({sourceId:source.sourceId,surface,passed:true,body:f.body,requestId:request.id,
    controlCode:control.result.code,actualStuck:original,actualResult:record.result,actualAuditMatched:true,
    productRejected:true,physicalActions:2,modelCalls:0,text});
  }finally{
   if(previous===undefined)delete process.env.CRAFTMAX_PROXY_URL;else process.env.CRAFTMAX_PROXY_URL=previous;
   const errors=[];for(const close of cleanup.reverse())try{await close();}catch(e){errors.push(e);}
   if(errors.length)throw new AggregateError(errors,'stuck fault cleanup failed');
  }
 }
 assert.equal(executions.length,9);
 return {scope:'MIN03 stuck3 x native fields3 only; not full237 readiness',paper:true,ready:false,dataClass,cases:9,executions};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await collectPaperStuckFaults({dataClass:process.argv[2]??'minor'})));}
 catch(error){console.error(error.stack);process.exitCode=1;}
}
