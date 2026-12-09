#!/usr/bin/env node
// Product-owned registered coglet: admission ACKs never settle an app request.
// Volatile single request; Controller/process replacement cannot replay an act.
import {createInterface} from 'node:readline';
import {randomUUID} from 'node:crypto';
let pending;
const out=x=>process.stdout.write(JSON.stringify(x)+'\n');
for await(const line of createInterface({input:process.stdin})){
 const frame=JSON.parse(line),event=frame.event;
 if(!event){if(frame.error&&pending){out({call_id:pending.call,error:frame.error});pending=null;}continue;}
 if(event.type==='product.request'){
  if(pending){out({call_id:frame.call_id,error:{code:-32000,message:'busy'}});continue;}
  const {method,params}=event.params;
  if(!['act','pull','subscribe','unsubscribe'].includes(method))throw Error('unsupported product request');
  const id=randomUUID();pending={id,call:frame.call_id};
  out({call_id:id,event:{id,type:method,params}});
 }else if(event.type==='frontend.answered'){
  const answer=event.params;
  if(pending&&answer.request_id===pending.id){
   out({call_id:pending.call,...(answer.error?{error:answer.error}:{result:answer.result})});pending=null;
  }
  out({call_id:frame.call_id,result:{}});
 }else out({call_id:frame.call_id,result:{}});
}
