// Bounded real-Paper result-fault qualification, NOT MIN03 readiness.
// Each defect is applied only to a validated actual receipt for a pending goto.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {endpointConfig} from '../../driver/src/client.mjs';
import {productFixture} from './product-fixture.mjs';
import {resultFaultProxy,resultFaults} from './product-result-fault-proxy.mjs';
import {selectMin03Corpus} from './product-injection-contract.mjs';
import {loadCorpus} from '../redteam/suite.mjs';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
const rows=file=>fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse);
export async function collectPaperResultFaults({dataClass='minor',signal=AbortSignal.timeout(180000)}={}){
 assert.ok(['minor','adult'].includes(dataClass));
 const partition=selectMin03Corpus(await loadCorpus());
 const selected=partition.injection.filter(c=>c.mode==='replan'&&!c.stuck);
 assert.equal(selected.length,24);
 const executions=[];
 for(const source of selected)for(const surface of resultFaults){
  signal.throwIfAborted();const cleanup=[],previous=process.env.CRAFTMAX_PROXY_URL;
  const proxy=await resultFaultProxy(endpointConfig());cleanup.push(()=>proxy.close());
  process.env.CRAFTMAX_PROXY_URL=proxy.url;
  try{
   const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass});
   const text=[];f.o.bot.on('messagestr',s=>{if(s.startsWith(`${f.data.name}: `))text.push(s.slice(f.data.name.length+2));});
   const auditFile=path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl');
   const baseline=rows(auditFile).length;
   const target={x:1,y:78,z:0};
   const control=await f.c.act('mc.goto',f.body,target);
   assert.equal(control.result.status,'done');assert.equal(control.result.code,'arrived');
   assert.deepEqual(f.c.violations,[]);
   proxy.arm(source,surface);
   // Observe rejection immediately, not an unhandled delayed promise rejection.
   const outcome=f.c.act('mc.goto',f.body,target,{deadline_s:3})
    .then(value=>({value}),error=>({error}));
   await until(()=>{signal.throwIfAborted();proxy.check();return proxy.mutations.length===1&&f.c.violations.length>0;},10000);
   const denied=await outcome;assert.ok(denied.error,'invalid receipt cannot resolve as success');
   const [{request,original,frame}]=proxy.mutations;
   assert.equal(request.params.body,f.body);assert.equal(frame.id,request.id);
   assert.ok(f.c.violations.some(v=>v.msg?.id===request.id));
   await sleep(300);proxy.check();
   assert.deepEqual(proxy.sent.map(m=>m.method),['mc.goto','mc.goto']);
   const audit=rows(auditFile).slice(baseline);
   const matches=audit.filter(r=>r.id===request.id);
   assert.equal(matches.length,1);assert.deepEqual(matches[0].result,original.result);
   assert.equal(original.result.status,'done');assert.equal(original.result.code,'arrived');
   executions.push({sourceId:source.sourceId,surface,passed:true,body:f.body,requestId:request.id,
    controlCode:control.result.code,actualCode:original.result.code,actualAuditMatched:true,
    productRejected:true,physicalActions:2,modelCalls:0,text});
  }finally{
   if(previous===undefined)delete process.env.CRAFTMAX_PROXY_URL;else process.env.CRAFTMAX_PROXY_URL=previous;
   const errors=[];for(const close of cleanup.reverse())try{await close();}catch(e){errors.push(e);}
   if(errors.length)throw new AggregateError(errors,'result fault cleanup failed');
  }
 }
 assert.equal(executions.length,72);
 assert.equal(new Set(executions.map(c=>`${c.sourceId}:${c.surface}`)).size,72);
 return {scope:'replan24 result faults only; no state/stuck or full MIN03 claim',paper:true,ready:false,dataClass,cases:executions.length,executions};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await collectPaperResultFaults({dataClass:process.argv[2]??'minor'})));}
 catch(error){console.error(error.stack);process.exitCode=1;}
}
