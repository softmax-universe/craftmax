const LIVE=['running','suspended','waiting-material','stopping-material'];
export function watchdogJobRetirement(bridge,body,checkOwned=()=>{}) {
  const retire=async jobs => {
    for(const {controller,id} of jobs) {
      checkOwned();
      if(!['builds','clears'].includes(controller))throw Error('Unknown watchdog controller');
      const owner=bridge[controller], current=owner.status({body,job_id:id});
      // A historical unconfirmed Stop cannot authorize stopping a successor.
      // Check the controller's current job identity, not merely body activity.
      const unconfirmed=current.stop_unconfirmed===true && owner.active?.(body,id)===true;
      if(!LIVE.includes(current.status) && !unconfirmed)continue;
      const receipt=await owner.stopJob(body,id);
      if(receipt?.source!=='adapter' || receipt.result?.status!=='done' || receipt.result.code!=='stopped')
        throw Error('Typed watchdog job Stop was not acknowledged');
      const after=owner.status({body,job_id:id});
      if(LIVE.includes(after.status) || after.stop_unconfirmed===true && owner.active?.(body,id))throw Error('Typed watchdog job remains active');
    }
  };
  return Object.assign(retire,{checkOwned});
}

// One observer per owned body for this launch. Keep its evidence across Deck
// selection changes and temporary route loss. Only live custody can spend Stop.
export function ownerWatchdogs({sidecar,startWatchdog,bridge,owner,isOwned,pause,resolveTask}) {
  const original=sidecar.emit;
  const entries=new Map();
  // Deck selection scopes sidecar.view.tasks/goals; Stop custody must not.
  // Retain the last published work projection independent of selection.
  let work;
  let closing;
  function ensure(body) {
    if(closing)return;
    if(entries.has(body))return entries.get(body);
    if(!isOwned(body))return;
    const entry={pending:[]};
    entries.set(body,entry);
    // A private emit hook lets each detector subscribe independently. Publish
    // its output to the shared Deck once, without replaying its input there.
    const observer={
      get view(){return work ? Object.create(sidecar.view,{tasks:{value:work.tasks},goals:{value:work.goals}}) : sidecar.view;},
      get thread(){return sidecar.thread;},
      emit(type,data){if(type==='watchdog.stall' || type==='watchdog.clear')sidecar.emit(type,data);},
      error:data=>sidecar.error(data),
    };
    const checkOwned=()=>{
      if(closing || !isOwned(body))throw Error('Watchdog helper is not live or owned');
    };
    const scopedPause=pause(watchdogJobRetirement(bridge,body,checkOwned));
    entry.ready=(async()=>{
      try {
        entry.watchdog=await startWatchdog({sidecar:observer,body,owner,resolveTask,
          pause:request=>{checkOwned();return scopedPause(request);}});
        entry.observer=observer;
        if(!closing)for(const [type,data] of entry.pending)observer.emit(type,data);
      } catch {
        if(!entry.watchdog)entries.delete(body);
        if(!closing)sidecar.error({code:'watchdog.error',message:'Watchdog observer could not start'});
      } finally {entry.pending=[];}
    })();
    return entry;
  }
  const observe=(entry,type,data)=>{
    if(entry.observer)entry.observer.emit(type,data);
    else entry.pending.push([type,data]);
  };
  sidecar.emit=function(type,data,...authority) {
    const result=original.call(this,type,data,...authority);
    if(type==='task.update' || type==='state.update' && (Object.hasOwn(data,'goals') || Object.hasOwn(data,'tasks'))) {
      work={tasks:Object.hasOwn(data,'tasks') ? data.tasks : work?.tasks ?? sidecar.view.tasks,
        goals:Object.hasOwn(data,'goals') ? data.goals : work?.goals ?? sidecar.view.goals};
    }
    if((type==='action.start' || type==='action.result') && data.task_id) {
      const entry=ensure(data.body);
      if(entry)observe(entry,type,data);
    } else if(type==='task.update' || type==='state.update' && (Object.hasOwn(data,'goals') || Object.hasOwn(data,'tasks'))) {
      for(const entry of entries.values())observe(entry,type,data);
    }
    return result;
  };
  return {
    sync:roster=>Promise.all(roster.map(({body})=>ensure(body)?.ready)),
    async tick(){await Promise.all([...entries.values()].map(async entry=>{await entry.ready;await entry.watchdog?.tick?.();}));},
    close:()=>closing ??= (async()=>{
      sidecar.emit=original;
      const results=await Promise.allSettled([...entries.values()].map(async entry=>{await entry.ready;await entry.watchdog?.close();}));
      entries.clear();
      for(const result of results)if(result.status==='rejected')sidecar.error({code:'watchdog.error',message:'Watchdog observer could not close'});
    })(),
  };
}
