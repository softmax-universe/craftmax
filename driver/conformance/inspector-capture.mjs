// Reference fixture producer, not an operator/production implementation.
// Observe the actual serialized socket boundary; never manufacture receipts.
import {writeFileSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {WireLog} from '../../connector/wire-log.mjs';
import {recordPlan} from '../../ops/inspector/plan.mjs';
import {readNDJSON} from '../../ops/timeline.mjs';
import {buildInspector,snapshot,main} from '../../ops/inspector.mjs';
import assert from 'node:assert/strict';
export async function inspectorCapture(t,f,directory) {
 if(!isAbsolute(directory))throw Error('absolute private capture directory required');
 const path=join(directory,'wire.jsonl'),plans=join(directory,'plans.jsonl');
 const log=new WireLog(path);log.addCredentials([f.c.token]);
 const ws=f.c.ws,send=ws.send;
 const pending=new Map();let trigger,plan,closed=false;
 const receive=data=>{
  const message=JSON.parse(String(data));
  const trace=log.wire({server:'reference',generation:1,direction:'to_runtime',message},pending.get(message.id));
  if(trace.body===f.body && (message.method==='mc.state'||message.result))trigger=trace;
 };
 ws.on('message',receive);
 ws.send=function(raw,...args){
  const message=JSON.parse(String(raw));
  const trace=log.wire({server:'reference',generation:1,direction:'to_adapter',message},plan?.trace);
  pending.set(message.id,trace);
  return send.call(this,raw,...args);
 };
 const close=()=>{if(closed)return;closed=true;ws.send=send;ws.off('message',receive);log.close();};
 t.after(close);
 // State events are change-driven, not a heartbeat. Request an ordinary actual
 // inventory observation; never reconstruct f.initialState as an inbound frame.
 await f.c.act('mc.query',f.body,{what:'inventory'});
 // Require a fresh real inbound observation, not f.initialState reconstruction.
 const deadline=Date.now()+10000;
 while(!trigger&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,50));
 if(!trigger)throw Error('fresh wire state absent');
 return {
  accept(job_id,cells){if(!trigger||plan)throw Error('capture plan state');plan=recordPlan(log,trigger,{job_id,cells});writeFileSync(plans,JSON.stringify(plan.record)+'\n',{flag:'wx',mode:0o600});},
  finish(){
   close();if(!plan)throw Error('no accepted plan');
   const view=buildInspector(readNDJSON(path),[plan.record],{body:f.body}),state=snapshot(view);
   assert.equal(state.cells.length,200);assert.equal(state.done,200);assert.equal(state.pending,0);assert.equal(state.failed,0);
   const result=main([path,'--body',f.body,'--plans',plans,'--out',join(directory,'inspector.html')]);
   return {result,body:f.body,planned:200,done:200,provenance:'reference-side producer / real Paper wire / no model'};
  }
 };
}
