// Opt-in authenticated host seam; no persistence, transcripts or model choice.
import {performance} from 'node:perf_hooks';
import {createCrowdMind} from './crowd.js';

export function createCrowdRuntime({policy,bindings,port,send,session,questState,
  quietMs=5000,deadlineMs=2500,maxFocused=32,maxPending=128,maxCache=256,
  now=()=>performance.now(),schedule=(fn,ms)=>setTimeout(fn,ms),cancel=clearTimeout}) {
  if(typeof port?.dispatch!=='function'||typeof send!=='function'||typeof questState!=='function')
    throw new TypeError('explicit host context required');
  const map=structuredClone(bindings), mind=createCrowdMind(policy,{bindings:map,quietMs,deadlineMs,maxFocused,maxPending,maxCache});
  let memory=mind.initialMemory(session),closed=false,inflight=0,timer;
  const arm=()=>{
    if(timer!==undefined) {cancel(timer);timer=undefined;}
    if(closed)return;
    const deadlines=memory.focused.flatMap(f=>[f.until,...f.memory.pending.map(p=>p.until)]);
    if(!deadlines.length)return;
    timer=schedule(()=>{timer=undefined;advance({kind:'clock'});},Math.max(1,Math.ceil(Math.min(...deadlines)-now())));
  };
  const advance=(event,at=now())=>{
    const result=mind.step({...event,now:at},memory);memory=result.memory;arm();return result.actions;
  };
  const close=()=>{if(closed)return;advance({kind:'session.closed'});closed=true;if(timer!==undefined)cancel(timer);timer=undefined;};
  // This function is deliberately synchronous: no async frame retains say/player
  // objects while an unrelated backend or transport promise is unresolved.
  const effects=actions=>Promise.all(actions.map(action=>{
    if(closed)return;
    if(action.kind==='villager.say') {
      if(now()>=action.until)return;
      try {return send(action);} catch(error) {return Promise.reject(error);}
    }
    if(inflight>=maxPending)return; // receive prevents this on new clicks too.
    inflight++;
    return Promise.resolve().then(()=>{
      advance({kind:'clock'});
      if(closed||!memory.focused.some(f=>f.memory.pending.some(p=>p.id===action.correlation_id)))return;
      return port.dispatch(action);
    }).then(reply=>reply&&!closed?effects(advance(reply)):undefined).finally(()=>{inflight--;});
  }));
  return {
    receive(message) {
      if(closed||message?.method!=='villager.clicked'||inflight>=maxPending)return Promise.resolve();
      const receivedAt=now();
      const {body,data,seq}=message.params??{};
      if(body!==data?.villager||!Object.hasOwn(map,body))return Promise.resolve();
      const actions=advance({kind:'villager.clicked',seq,payload:{body,villager:map[body],player:data.player,
        click:data.click,data_class:data.data_class,quest_state:questState(data.quest_state)}},receivedAt);
      if(now()>=receivedAt+deadlineMs) {advance({kind:'clock'});return Promise.resolve();}
      return effects(actions).catch(error=>{close();throw error;});
    },
    close,
    snapshot:()=>structuredClone(memory),
    roster:()=>mind.roster(memory),
    get inflight(){return inflight;}
  };
}
