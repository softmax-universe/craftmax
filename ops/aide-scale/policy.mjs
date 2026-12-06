#!/usr/bin/env node
// A benchmark policy, not the production connector/shim. Published beside core/index.js.
import {readFileSync,writeFileSync,renameSync,existsSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {initialMemory,step} from './core/index.js';
const entered=performance.timeOrigin+performance.now();
let input=''; for await(const chunk of process.stdin)input+=chunk;
const {params:{data}}=JSON.parse(input);
const {body,job,run}=data;
if(!/^h_[0-9]+$/.test(body)||!/^r[0-9]+$/.test(run))throw new Error('invalid fixture identity');
const file=`${run}-${body}.json`;
let memory=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):initialMemory(body);
const call=async action=>{
  const response=await fetch(process.env.AIDE_URL,{method:'POST',headers:{'content-type':'application/json','x-aide-token':process.env.AIDE_TOKEN},
    body:JSON.stringify({command:'act',action}),signal:AbortSignal.timeout(30000)});
  const result=await response.json(); if(!response.ok||result.error)throw new Error(JSON.stringify(result));return result.result;
};
// Assert the actual canonical sandbox hides backend state and bootstrap, not just that bwrap exists.
if(existsSync(process.env.AIDE_BOOTSTRAP)||existsSync(`${process.env.AIDE_STATE_DIR}/aide.sqlite`))throw new Error('sandbox exposed backend state');
const samples=[];let event={kind:'job.start',body,payload:job};let actions=0;
for(let n=0;n<8;n++){
  const t=performance.now(),cpu=process.cpuUsage();const result=step(event,memory);
  const c=process.cpuUsage(cpu);samples.push({ms:performance.now()-t,cpuUs:c.user+c.system});memory=result.memory;
  writeFileSync(`${file}.next`,JSON.stringify(memory));renameSync(`${file}.next`,file);
  if(result.actions.length===0)break;
  if(result.actions.length!==1)throw new Error('fixture expects one normal-path action');
  const action=result.actions[0];if(!['mc.goto','mc.dig','mc.place','mc.reply'].includes(action.kind))throw new Error(`unexpected action ${action.kind}`);
  actions++;const outcome=await call({fixture:'action',run,action});
  event={kind:'mc.result',body,correlation_id:action.correlation_id,payload:outcome};
}
if(actions!==5||memory.job?.status!=='done'||memory.inFlight)throw new Error(`incomplete move-block: ${JSON.stringify(memory)}`);
await call({fixture:'complete',run,body,job:job.id,entered,finished:performance.timeOrigin+performance.now(),actions,samples,
  resources:process.resourceUsage(),sandbox:{bootstrapHidden:true,databaseHidden:true}});
