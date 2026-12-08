// Opt-in reference arbitration; no connection, model port or durable outbox here.
import {initialUpkeepMemory, upkeepStep} from '../core/upkeep.js';
const copy = v => JSON.parse(JSON.stringify(v));
const allowed = p => p.enabled && p.owner_away==='on' && !p.busy && !p.paused;
const validPolicy = p => p && Object.keys(p).length===4 && typeof p.enabled==='boolean'
  && ['on','off'].includes(p.owner_away) && typeof p.busy==='boolean' && typeof p.online==='boolean';

export function initialUpkeepScheduler(context) {
  return {version:1,core:initialUpkeepMemory(context),
    policy:{enabled:false,owner_away:'off',busy:false,online:false,paused:false}};
}

// Every input is authenticated and session/body-bound by the trusted host.
// Owner commands are NOT run here. Queue them separately, discard old upkeep
// outbox entries on discard=true, deliver Stop out-of-band, then await ownerReady.
export function upkeepSchedulerStep(event,memory) {
  const m=copy(memory);
  const result=(actions=[],discard=false)=>({memory:m,actions,discard,
    ownerReady:m.core.available && !m.core.routeLost && !m.core.inFlight && !m.core.stop});
  if(event?.body!==m.core.body || event.session!==m.core.session) return result();
  let input=event;
  if(event.kind==='upkeep.policy') {
    if(validPolicy(event.payload))m.policy={...event.payload,paused:m.policy.paused};
    else m.policy={enabled:false,owner_away:'off',busy:true,online:false,paused:true};
    if(allowed(m.policy))return result();
    input={...event,kind:'upkeep.preempt'};
  } else if(['owner.command','owner.pause','owner.stop','job.start'].includes(event.kind)) {
    m.policy.busy=true;m.policy.paused=true;
    input={...event,kind:'upkeep.preempt'};
  } else if(event.kind==='upkeep.resume') {
    if(!m.policy.enabled || m.policy.owner_away!=='on' || m.policy.busy || m.core.stop)return result();
    m.policy.paused=false;
  } else if(event.kind==='upkeep.cycle' && !allowed(m.policy))return result();
  const out=upkeepStep(input,m.core);m.core=out.memory;
  return result(out.actions,out.discard);
}
