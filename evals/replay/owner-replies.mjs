// Fixed product binding, not the limits runtime or legacy grounding policy.
import {step} from '../../minds/replies/index.js';
import {rules} from '../../minds/reply-filter/index.js';
import {isDeepStrictEqual} from 'node:util';
export function ownerRepliesStep(event,memory){
 const p=memory.policy;
 if(!['minor','adult'].includes(p?.data_class)||p.mode!=='strict-allowlist'
  ||p.grounding_text_mode!=='reviewed-product'||p.owner_online!==true||p.reply_allowed!==true
  ||!isDeepStrictEqual(p.reply_chars,{minor:120,adult:300})
  ||typeof p.helper_name!=='string'||!p.helper_name)throw Error('unsupported product owner-replies policy');
 if(event.kind==='reply.context')throw Error('product binding policy is fixed');
 if(event.kind==='host.retire-text'){
  if(!Object.hasOwn(memory.pending,event.correlation_id))throw Error('unknown retired intention');
  const next=structuredClone(memory);delete next.pending[event.correlation_id];
  return {actions:[],memory:next};
 }
 const out=step(event,memory),job=out.memory.grounding.core.job;
 // Product dispatch acknowledges a newly admitted job before physical actions.
 if(job?.id&&job.id!==memory.grounding.core.job?.id&&job.status==='running'){
  const i=out.actions.findIndex(a=>a.body===event.body&&a.kind==='mc.reply'&&a.payload.text===rules.templates.ack);
  if(i>0)out.actions.unshift(...out.actions.splice(i,1));
 }
 return out;
}
