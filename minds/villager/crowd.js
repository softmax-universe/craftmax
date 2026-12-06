// Town-level pure handoff reducer. Routine labels are host-owned projections,
// not authority to move NPCs. The existing click mind remains the speech policy.
import {createVillagerMind} from './mind.js';

export function createCrowdMind(policy, {bindings, quietMs=5000, deadlineMs=2500,
  maxFocused=32, maxPending=128, maxCache=256}={}) {
  if (!bindings || typeof bindings!=='object' || Array.isArray(bindings)
    || !Number.isSafeInteger(quietMs) || quietMs<deadlineMs
    || !Number.isSafeInteger(maxFocused) || maxFocused<1) throw new TypeError('bounded trusted town context required');
  const map=structuredClone(bindings), bodies=Object.keys(map);
  if (!bodies.length || bodies.length>256 || bodies.some(b=>!/^h_[0-9A-Za-z_-]{1,70}$/.test(b)
    || !Object.hasOwn(policy.villagers,map[b]))) throw new TypeError('invalid town bindings');
  const individual=createVillagerMind(policy,{deadlineMs,maxPending,maxCache});
  const initialMemory=session=>{
    if(typeof session!=='string'||!session||session.length>64) throw new TypeError('unique bounded session required');
    return {session,now:0,closed:false,lastSeq:-1,generation:0,focused:[]};
  };
  function step(event,memory) {
    const m=structuredClone(memory), actions=[];
    const out=()=>({memory:m,actions});
    if(m.closed || !Number.isFinite(event.now) || event.now<m.now) return out();
    m.now=event.now;
    if(event.kind==='session.closed') {m.closed=true;m.focused=[];return out();}
    // Expire before routing replies: the exact handback/deadline boundary loses.
    m.focused=m.focused.filter(f=>f.until>m.now);
    for(const f of m.focused) f.memory=individual.step({kind:'clock',now:m.now},f.memory).memory;
    if(event.kind==='villager.clicked') {
      const p=event.payload;
      if(!Number.isSafeInteger(event.seq)||event.seq<=m.lastSeq) return out();
      m.lastSeq=event.seq;
      if(!p || !Object.hasOwn(map,p.body) || p.villager!==map[p.body]) return out();
      let f=m.focused.find(x=>x.body===p.body);
      if(!f && (m.focused.length>=maxFocused || m.generation>=Number.MAX_SAFE_INTEGER)) return out();
      const fresh=!f;
      if(fresh) f={body:p.body,until:0,memory:individual.initialMemory(`${m.session}:focus:${m.generation+1}`)};
      const result=individual.step(event,f.memory);
      // Invalid/overload clicks cannot acquire or extend focus. A valid click
      // always emits a model request or a policy-validated cached say.
      if(!result.actions.length) return out();
      f.memory=result.memory;f.until=m.now+quietMs;
      if(fresh) {m.generation++;m.focused.push(f);}
      actions.push(...result.actions);
    } else if(event.kind==='llm.reply') {
      // Correlation IDs carry town session + monotonic focus generation.
      // No caller-supplied body/player identity is used to select a recipient.
      const f=m.focused.find(x=>x.memory.pending.some(p=>p.id===event.correlation_id));
      if(f) {const r=individual.step(event,f.memory);f.memory=r.memory;actions.push(...r.actions);}
    }
    return out();
  }
  return {initialMemory,step,deadlineMs,quietMs,
    // Crowd routines remain under the server/host. Only an identity-free lease
    // projection is exposed; no player, class, quest state or reply crosses back.
    roster:memory=>bodies.map(body=>({body,mode:memory.closed?'closed':memory.focused.some(f=>f.body===body)?'individual':'crowd'}))};
}
