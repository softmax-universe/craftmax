// Best-effort display only: at most one HTTP write and one coalesced update.
export function createVoiceHud({send,now=Date.now,schedule=setTimeout,unschedule=clearTimeout,throttleMs=150,refreshMs=1000}) {
  let latest, pending, timer, flight=false, last=-Infinity;
  const arm = delay => {if(timer)unschedule(timer);timer=schedule(flush,delay);timer?.unref?.();};
  const flush = () => {
    timer=undefined;
    if(flight || !pending)return;
    const value=pending;pending=undefined;flight=true;last=now();
    // Catch synchronous throws and rejected/unsupported HTTP without touching admission.
    Promise.resolve().then(()=>send(value)).catch(()=>{}).finally(()=>{
      flight=false;
      if(!pending && latest!==value)pending=latest;
      if(pending)arm(pending.state==='clear'?0:Math.max(0,throttleMs-(now()-last)));
      else if(latest && latest.state!=='clear'){pending=latest;arm(refreshMs);}
    });
  };
  return {
    update(state,text) {
      latest={state,...(typeof text==='string'?{text:text.replace(/[\p{Cc}\p{Cf}§]/gu,' ').replace(/\s+/g,' ').trim().slice(0,64)}:{})};
      if(pending?.state!=='listening' || state==='clear' || state==='listening')pending=latest;
      if(timer)unschedule(timer);timer=undefined;
      if(state==='clear' || now()-last>=throttleMs)flush();
      else arm(throttleMs-(now()-last));
    },
  };
}
