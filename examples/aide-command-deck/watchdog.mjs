// Goal-serving safety policy, independent of transport and wall-clock sleeps.
import { actionOutcome, unsuccessful } from './outcome.mjs';

// Unknown/observation receipts are never evidence of either mutation or stalling.
export function progressEvidence(receipt) {
  let value=receipt;
  for(let depth=0;depth<8 && value && typeof value==='object';depth++) {
    if(value.error)return 'zero';
    if(value.source) {
      if(value.source!=='adapter')return 'unknown';
      const r=value.result, changed=r?.evidence?.changed;
      if(Array.isArray(changed))return changed.length ? 'progress' : 'zero';
      if(typeof changed==='number' && Number.isFinite(changed) && changed>=0)return changed ? 'progress' : 'zero';
      return unsuccessful(actionOutcome(value).status)?'zero':'unknown';
    }
    if(value.result && typeof value.result==='object')value=value.result;
    else if(value.value && typeof value.value==='object')value=value.value;
    else return unsuccessful(actionOutcome(value).status)?'zero':'unknown';
  }
  return 'unknown';
}

export function startWatchdog({sidecar,pause,body,schedule=setInterval,unschedule=clearInterval}) {
  const histories=new Map(), pending=new Map();let closed=false,flight=false;
  const original=sidecar.emit;
  // Retain only completed, attributed actions; polling snapshots/replayed receipts
  // must not manufacture a streak. Each job gets an independent 30-receipt window.
  function observe(type,data) {
    if(type!=='action.result' || !data.task_id || data.body!==body)return;
    const outcome=actionOutcome(data.receipt);
    if(!['done','failed','rejected','stuck','cancelled'].includes(outcome.status))return;
    const task=sidecar.view.tasks.find(t=>t.id===data.task_id && t.status==='in_progress' && t.conversation_id===sidecar.thread);
    if(!task)return;
    let history=histories.get(task.id);
    if(!history)histories.set(task.id,history={seen:new Set(),receipts:[]});
    if(history.seen.has(data.id))return;
    history.seen.add(data.id);if(history.seen.size>500)history.seen.delete(history.seen.values().next().value);
    history.receipts.push(progressEvidence(data.receipt));history.receipts=history.receipts.slice(-30);
    while(histories.size>200)histories.delete(histories.keys().next().value);
  }
  sidecar.emit=function(type,data) {const result=original.call(this,type,data);observe(type,data);return result;};
  async function tick() {
    if(closed || flight)return;flight=true;
    try {
      const active=new Set(sidecar.view.tasks.filter(t=>t.status==='in_progress' && t.conversation_id===sidecar.thread).map(t=>t.id));
      for(const id of histories.keys())if(!active.has(id) && !pending.has(id))histories.delete(id);
      for(const [id,h] of histories) {
        if(!active.has(id) && !pending.has(id))continue;
        let streak=0;for(let i=h.receipts.length-1;i>=0 && h.receipts[i]==='zero';i--)streak++;
        if(streak<15 && !pending.has(id))continue;
        const target=pending.get(id) ?? {kind:'task',id};pending.set(id,target);
        let paused=false;
        try {const ack=await pause(target);if(ack?.paused!==true)throw Error('Watchdog retirement was not acknowledged');paused=true;}
        catch {sidecar.error({code:'watchdog.pause_failed',task_id:id,message:'Watchdog could not confirm producer retirement; retrying scoped pause.'});}
        if(closed)break;
        sidecar.emit('watchdog.stall',{task_id:id,body,consecutive:streak,window:h.receipts.length,paused,
          message:paused?'Paused: no net progress':'Stalled: pause not yet acknowledged'});
        if(paused){pending.delete(id);histories.delete(id);}
      }
    } finally {flight=false;}
  }
  const timer=schedule(()=>{void tick().catch(()=>sidecar.error({code:'watchdog.error',message:'Watchdog inspection failed'}));},20000);timer?.unref?.();
  return {tick,close(){closed=true;unschedule(timer);sidecar.emit=original;histories.clear();pending.clear();}};
}
