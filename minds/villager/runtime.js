// Disposable/production-host seam: pass only validated Connector notifications.
// Never selects a backend. Host owns the session, endpoint, clock and quest map.
import {performance} from 'node:perf_hooks';
import {createVillagerMind} from './mind.js';

export function createVillagerRuntime({policy,port,send,session,bindings,questState,
  deadlineMs=2500,maxPending=128,maxCache=256,now=()=>performance.now(),
  schedule=(fn,ms)=>setTimeout(fn,ms),cancel=clearTimeout,observeStep}) {
  if(typeof session!=='string'||!session||typeof send!=='function'||typeof port?.dispatch!=='function'||typeof questState!=='function') throw new TypeError('explicit host context required');
  const map=structuredClone(bindings),mind=createVillagerMind(policy,{deadlineMs,maxPending,maxCache});
  let memory=mind.initialMemory(session),closed=false,inflight=0,failure;
  const timers=new Set();
  const advance=(e,at=now())=>{
    if(failure)throw failure;
    const event={...e,now:at},result=mind.step(event,memory);
    // Optional lossless host observer runs before any effect. Give it isolated
    // snapshots; exceptions fence this runtime rather than dispatch unrecorded work.
    try {observeStep?.(structuredClone(event),structuredClone(memory),structuredClone(result));}
    catch(error){failure=error;throw error;}
    memory=result.memory;return result.actions;
  };
  const effects=async actions=>{
    for(const a of actions) {
      if(failure)throw failure;
      if(closed) return;
      if(a.kind==='villager.say') {
        if(now()<a.until) await send(a);
      } else {
        const pending=memory.pending.find(p=>p.id===a.correlation_id);
        if(!pending||now()>=pending.until) {advance({kind:'clock'});continue;}
        inflight++;
        try {
          const reply=await port.dispatch(a);
          if(failure)throw failure;
          // close is a reducer boundary, not just a send fence. A model result
          // arriving later must not touch an observer whose tape may be sealed.
          if(!closed)await effects(advance(reply));
        }
        finally {inflight--;}
      }
    }
  };
  const close=()=>{
    if(closed){if(failure)throw failure;return;}
    try {advance({kind:'session.closed'});}
    finally {closed=true;for(const timer of timers)cancel(timer);timers.clear();}
  };
  return {
    receive(message) {
      if(failure)return Promise.reject(failure);
      if(closed||message?.method!=='villager.clicked') return Promise.resolve();
      const receivedAt=now();
      const {body,data,seq}=message.params??{};
      if(body!==data?.villager||!Object.hasOwn(map,body)||inflight>=maxPending) return Promise.resolve();
      const actions=advance({kind:'villager.clicked',seq,payload:{body,villager:map[body],player:data.player,
        click:data.click,data_class:data.data_class,quest_state:questState(data.quest_state)}},receivedAt);
      if(now()>=receivedAt+deadlineMs) {advance({kind:'clock'});return Promise.resolve();}
      let timer;
      if(actions.some(a=>a.kind==='llm.complete')) {
        const until=receivedAt+deadlineMs;
        const expire=()=>{
          timers.delete(timer);if(closed)return;
          const at=now();
          try {advance({kind:'clock'},at);}
          catch(error){failure=error;closed=true;for(const t of timers)cancel(t);timers.clear();return;}
          if(at<until) arm(); // Node timers can fire before fractional deadlines.
        };
        const arm=()=>{timer=schedule(expire,Math.max(1,Math.ceil(until-now())));timers.add(timer);};
        arm();
      }
      // Missing recordings reject to the caller (test failure), never silent fallback.
      // Async sends are owned by this promise; caller must observe rejection.
      return effects(actions).catch(error=>{close();throw error;})
        .finally(()=>{if(timer!==undefined){cancel(timer);timers.delete(timer);}});
    },
    close,
    snapshot:()=>{if(failure)throw failure;return structuredClone(memory);},
    // Useful to fence a host's shutdown without ever retaining a transcript.
    get inflight(){return inflight;}
  };
}
