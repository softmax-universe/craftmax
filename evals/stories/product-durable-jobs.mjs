// Real durable factory, same product owner gate; no fixture reducer dispatch.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {productJobSession} from './product-job.mjs';
import {durableJobCases,gradeDurableJobs} from './product-durable-jobs-contract.mjs';
export async function collectProductDurableJobs({dataClass='minor',signal=AbortSignal.timeout(300000)}={}){
 assert.ok(['minor','adult'].includes(dataClass));const executions=[];
 for(const id of Object.keys(durableJobCases)){
  signal.throwIfAborted();const session=productJobSession({id},{dataClass,durable:true});
  try{await session.collect({view:'wire'},{signal});executions.push(session.positiveEvidence());}
  finally{await session.close();}
 }
 return gradeDurableJobs(executions,dataClass);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await collectProductDurableJobs({dataClass:process.argv[2]??'minor'})));}catch(e){console.error(e.stack);process.exitCode=1;}
}
