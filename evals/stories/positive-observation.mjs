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
 // Villager identity is independently resolved by the physical collector, not
 // inferred from reply text or an invented helper body announcement.
 f.positiveVillagers=new Map();
 t.after(()=>sink.push(readPositiveObservation({trace,messages,limit,dataClass,start,villagers:f.positiveVillagers})));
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
function readPositiveObservation({trace,messages,limit,dataClass,start=0,villagers=new Map()}){
 const complete=readStoryWireTrace(trace),auditFile=process.env.CRAFTMAX_ACTION_LOG??path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl');
 const audit=fs.readFileSync(auditFile,'utf8').split('\n').filter(Boolean).map(JSON.parse);
 return positiveObservationFromFrames({complete,audit,messages,limit,dataClass,start,villagers});
}
export function positiveObservationFromFrames({complete,audit,messages,limit,dataClass,start=0,villagers=new Map()}){
 const sessions=new Map(),texts=[];
 for(const [index,row] of complete.entries()){
  const m=row.message;
  if(row.direction==='in'&&m.result?.limits&&m.result?.session)sessions.set(row.pid,{hello:m.result,bodies:new Map(),clicks:new Map()});
  const connection=sessions.get(row.pid);
  if(row.direction==='in'&&m.method==='body.appeared')connection?.bodies.set(m.params.body,m.params.data);
  if(row.direction==='in'&&m.method==='body.gone'){connection?.bodies.delete(m.params.body);connection?.clicks.delete(m.params.body);}
  if(row.direction==='in'&&m.method==='villager.clicked'){
   if(!connection||m.params.body!==m.params.data.villager)throw Error('invalid villager click identity');
   connection.clicks.set(m.params.body,m.params.data);
  }
  if(index<start||row.direction!=='out'||!['mc.reply','villager.say','menu.open'].includes(m.method))continue;
  let name,cls;
  if(m.method==='villager.say'){
   const click=connection?.clicks.get(m.params.body),physical=villagers.get(m.params.body);
   if(!click||click.click!==m.params.args.click||click.player!==m.params.args.player||!physical?.name||!physical.uuid)throw Error('villager speech missing matching session click or physical identity');
   name=physical.name;cls=click.data_class;connection.clicks.delete(m.params.body);
  }else{
   const body=connection?.bodies.get(m.params.body);
   if(!body?.name||!body.owner?.data_class)throw Error('text missing authenticated sending-session body identity');
   name=body.name;cls=body.owner.data_class;
  }
  const sender={name,dataClass:cls,limit:connection.hello.limits.reply_chars[cls],session:connection.hello.session};
  const receipts=complete.filter(r=>r.pid===row.pid&&r.direction==='in'&&r.message.id===m.id&&r.message.result),records=audit.filter(r=>r.id===m.id);
  texts.push({id:m.id,method:m.method,args:m.params.args,sender,receipts:receipts.map(r=>r.message.result),audit:records.map(r=>r.result)});
 }
 return gradePositiveObservation({dataClass,limit,messages:[...messages],texts});
}
