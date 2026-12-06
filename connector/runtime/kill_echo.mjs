#!/usr/bin/env node
// A real long-lived fixed AIDE policy; the supervisor, not this policy, enforces kill.
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
let input='';for await(const c of process.stdin)input+=c;
const data=JSON.parse(input).params.data;
if(data.kind==='coglet.event'&&data.message.body.kind==='body.appeared'){
 for(let n=0;n<100;n++){
  const id=randomUUID().replaceAll('-','');
  const action={grant_epoch:__GRANT_EPOCH__,action:{id,coglet:'coglet:'+'1'.repeat(64),capability:'mc.stop',args:{},deadline:data.message.body.logical_time+25000000,correlation_id:id}};
  const response=await fetch(process.env.AIDE_URL,{method:'POST',headers:{'content-type':'application/json','x-aide-token':process.env.AIDE_TOKEN},body:JSON.stringify({command:'act',action}),signal:AbortSignal.timeout(10000)});
  const result=await response.json();
  if(!response.ok||result.error||result.result.status!=='succeeded')throw Error('fixed stop did not succeed');
  await sleep(150);
 }
 throw Error('supervisor never stopped active policy');
}
