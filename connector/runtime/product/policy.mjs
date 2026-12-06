#!/usr/bin/env node
// Live-only recorded job policy, executed by the pinned backend in bubblewrap.
// Recovery is deliberately NOT imported. Every invocation is bounded to one job.
import {readFileSync,openSync,writeSync,fsyncSync,closeSync,renameSync,constants} from 'node:fs';
import {randomUUID,createHash} from 'node:crypto';
import {step,initialMemory} from '../../../minds/core/index.js';
import {recordedReply,dispatchDeadline} from './recorded.mjs';
// Static recorded-only port: no dynamically configured adapter or inference import.
const canonicalJSON=value=>value&&typeof value==='object'?(Array.isArray(value)?'['+value.map(canonicalJSON).join(',')+']':'{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonicalJSON(value[k])).join(',')+'}'):JSON.stringify(value);
const hash=x=>createHash('sha256').update(canonicalJSON(x)).digest('hex');
const input=JSON.parse(await (async()=>{let s='';for await(const b of process.stdin){s+=b;if(s.length>1048576)throw Error('input bound');}return s;})());
const data=input.params.data;
if(data.kind!=='coglet.event'||data.message.body.kind!=='body.appeared')process.exit(0);
const config=JSON.parse(readFileSync('product-config.json','utf8'));
let journal=JSON.parse(readFileSync('job.json','utf8'));
if(journal.status!=='admitted'||journal.actions.length||hash(journal.job)!==journal.goalHash)throw Error('new instruction required');
const event=data.message.body;
if(event.source!==config.surface||event.payload.owner.player!==config.binding.owner||event.payload.owner.online!==true)throw Error('owner authority unavailable');
function save(){
 const raw=Buffer.from(JSON.stringify(journal));if(raw.length>1048576)throw Error('journal bound');
 const fd=openSync('job.next',constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{let n=0;while(n<raw.length)n+=writeSync(fd,raw,n,raw.length-n);fsyncSync(fd);}finally{closeSync(fd);}
 renameSync('job.next','job.json');const dir=openSync('.',constants.O_RDONLY|constants.O_DIRECTORY);try{fsyncSync(dir);}finally{closeSync(dir);}
}
async function send(a){
 if(journal.actions.length>=256)throw Error('action bound');
 const id=randomUUID().replaceAll('-','');
 const wire={grant_epoch:journal.authorization.grantEpoch,action:{id,coglet:config.binding.coglet,capability:a.kind,args:a.payload,deadline:dispatchDeadline(Number(process.hrtime.bigint()/1000n),event.logical_time,config.limits),correlation_id:id}};
 const entry={logicalId:a.correlation_id,wire,status:'prepared',outcome:null};
 journal.actions.push(entry);journal.status='running';save(); // memory + mapping + full ORIGINAL envelope before dispatch
 let reply;
 try{
  const response=await fetch(process.env.AIDE_URL,{method:'POST',headers:{'content-type':'application/json','x-aide-token':process.env.AIDE_TOKEN},body:JSON.stringify({command:'act',action:wire}),signal:AbortSignal.timeout(15000)});
  reply=await response.json();if(!response.ok||reply.error||!reply.result)throw Error('action unavailable');
 }catch{entry.status='uncertain';journal.status='uncertain';save();throw Error('uncertain effect; new instruction required');}
 entry.outcome=reply.result;entry.status=reply.result.status==='succeeded'?'succeeded':'failed';save();
 if(entry.status!=='succeeded'){journal.status='failed';save();throw Error('adapter did not confirm success');}
 return reply.result.result.result;
}
// A real stop receipt is required before admitting the new live instruction.
journal.memory=initialMemory(config.binding.body);save();
await send({kind:'mc.stop',payload:{},correlation_id:'barrier:'+journal.job.id});
async function recordedAdmission(){
 const token=readFileSync(config.recordedModel.tokenFile,'utf8').trimEnd();
 const request={purpose:'product-job-admission',prompt:canonicalJSON(journal.job),schema:{const:journal.job}};
 const reply=await recordedReply(config.recordedModel.url,token,request);
 if(canonicalJSON(reply)!==canonicalJSON(journal.job))throw Error('recorded admission refused');
}
await recordedAdmission();
let next=step({kind:'job.start',body:config.binding.body,payload:journal.job},journal.memory);
for(let turn=0;turn<64;turn++){
 journal.memory=next.memory;save();
 if(!next.actions.length)break;
 let event;
 for(const a of next.actions){
  if(a.kind==='llm.complete')throw Error('replanning unavailable; new instruction required');
  else event={kind:'mc.result',body:config.binding.body,correlation_id:a.correlation_id,payload:await send(a)};
 }
 next=step({...event,body:config.binding.body},journal.memory);
}
journal.memory=next.memory;
journal.status=journal.memory.job?.status==='done'&&journal.actions.every(a=>a.status==='succeeded')?'done':'failed';save();
if(journal.status!=='done')throw Error('job not complete');
