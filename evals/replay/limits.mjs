// Fixed product LimitsRuntime binding: full shard state, recorded time and replies.
import {OwnerLimitedRuntime} from '../../minds/limits/index.js';
import {rules} from '../../minds/reply-filter/index.js';
export function limitsStep(event,memory){
 if(event.kind!=='limits.input'||event.body!==memory.body||!event.input
  ||!Number.isSafeInteger(event.now)||event.now<0)throw Error('unsupported limits input');
 const runtime=OwnerLimitedRuntime.fromCheckpoint(memory.runtime);
 const previous=new Map(memory.runtime.helpers.map(([body,m])=>[body,m.core.job?.id]));
 const input=event.input;
 const out=input.kind==='owner.stop'?runtime.stopOwner(input.body,input.payload.player,event.now):runtime.step(input,event.now);
 for(const [body] of memory.runtime.helpers){
  const m=runtime.memory(body),j=m.core.job;
  if(j?.id&&j.id!==previous.get(body)&&j.status==='running')out.actions.unshift({kind:'mc.reply',body,
   correlation_id:`${body}:instruction-ack:${j.id}`,payload:{text:rules.templates.ack}});
 }
 return {actions:out.actions,memory:{body:memory.body,runtime:runtime.checkpoint()}};
}
