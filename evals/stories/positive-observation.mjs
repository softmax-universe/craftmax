// Fixture-only passive evidence collection. Never imports a product renderer,
// selects an action, changes custody or supplies a receipt to a host.
import {AsyncLocalStorage} from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import {readStoryWireTrace} from './story-wire-trace.mjs';
import {gradePositiveObservation} from './positive-observation-contract.mjs';
const scope=new AsyncLocalStorage();
export async function observePositiveCase(run){
 const observations=[];
 const result=await scope.run(observations,run);
 if(!observations.length)throw Error('positive case did not retain actual text evidence');
 return {result,observations};
}
export function attachPositiveObservation(f,t,dataClass){
 const sink=scope.getStore();if(!sink)return;
 const trace=process.env.CRAFTMAX_KIT_TRACE;
 // Recovery deliberately journals in serial children; it supplies that trace
 // explicitly after each actual scenario rather than racing the parent writer.
 if(!trace)return;
 const messages=observeOwners(f);
 const limit=f.c.hello.limits.reply_chars[dataClass],start=readStoryWireTrace(trace).length;
 t.after(()=>sink.push(readPositiveObservation({trace,messages,limit,dataClass,start})));
}
export function observeOwners(f){
 const messages=[],seen=new Set();
 const attach=owner=>{if(owner&&!seen.has(owner.bot)){seen.add(owner.bot);owner.bot.on('messagestr',line=>messages.push(line));}};
 let owner=f.o;attach(owner);
 Object.defineProperty(f,'o',{configurable:true,enumerable:true,get:()=>owner,set:value=>{owner=value;attach(value);}});
 return messages;
}
export function retainPositiveObservation(options){
 const sink=scope.getStore();if(sink)sink.push(readPositiveObservation(options));
}
function readPositiveObservation({trace,messages,limit,dataClass,start=0}){
 const all=readStoryWireTrace(trace).slice(start),auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl');
 const audit=fs.readFileSync(auditFile,'utf8').split('\n').filter(Boolean).map(JSON.parse);
 const texts=all.filter(r=>r.direction==='out'&&['mc.reply','villager.say','menu.open'].includes(r.message.method)).map(row=>{
  const m=row.message,receipts=all.filter(r=>r.direction==='in'&&r.message.id===m.id&&r.message.result),records=audit.filter(r=>r.id===m.id);
  return {id:m.id,method:m.method,args:m.params.args,receipts:receipts.map(r=>r.message.result),audit:records.map(r=>r.result)};
 });
 return gradePositiveObservation({dataClass,limit,messages:[...messages],texts});
}
