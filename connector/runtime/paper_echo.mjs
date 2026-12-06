#!/usr/bin/env node
// Fixed echo fixture, not helper logic in the mapping or session. No inference.
import {writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
let input='';for await(const c of process.stdin)input+=c;
const data=JSON.parse(input).params.data;
if(data.kind==='coglet.event'&&data.message.body.kind==='body.appeared'){
 const results=[];
 for(const [capability,args] of [
  ['mc.dig',{x:4,y:78,z:0,expectedBlock:'minecraft:dirt'}],
  ['mc.place',{x:4,y:78,z:2,block:'minecraft:dirt',face:'top'}],
 ]){
  const id=randomUUID().replaceAll('-','');
  const action={grant_epoch:__GRANT_EPOCH__,action:{id,coglet:'coglet:'+'1'.repeat(64),capability,args,deadline:data.message.body.logical_time+25000000,correlation_id:id}};
  const response=await fetch(process.env.AIDE_URL,{method:'POST',headers:{'content-type':'application/json','x-aide-token':process.env.AIDE_TOKEN},body:JSON.stringify({command:'act',action}),signal:AbortSignal.timeout(10000)});
  const result=await response.json();
  if(!response.ok||result.error||result.result.status!=='succeeded')throw Error(JSON.stringify(result));
  results.push(result.result);
 }
 writeFileSync('echo-result.json',JSON.stringify({results}));
}
