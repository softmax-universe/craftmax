// Benchmark admission only: never changes AIDE, world rules, or offered due times.
import {setTimeout as sleep} from 'node:timers/promises';
import {performance} from 'node:perf_hooks';
export const clock=()=>performance.timeOrigin+performance.now();
const positive=n=>Number.isSafeInteger(n)&&n>0;

// A timeout stops the caller, not the underlying I/O. Pass the signal through all
// mutation boundaries and close acquired transports in finally; never retry it.
export async function stage(name,ms,rows,operation,{signal}={}){
  if(!positive(ms))throw new Error('positive stage timeout required');
  const controller=new AbortController();
  const combined=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
  const row={stage:name,started:clock(),timeoutMs:ms,status:'running'};rows.push(row);
  let onAbort;
  const timer=setTimeout(()=>controller.abort(new Error(`${name} exceeded ${ms}ms fixture deadline`)),ms);
  try{
    combined.throwIfAborted();
    const cancelled=new Promise((_,reject)=>{onAbort=()=>reject(combined.reason);combined.addEventListener('abort',onAbort,{once:true});});
    const result=await Promise.race([Promise.resolve().then(()=>operation(combined)),cancelled]);
    if(clock()-row.started>ms)controller.abort(new Error(`${name} exceeded ${ms}ms fixture deadline`));
    combined.throwIfAborted();row.status='complete';return result;
  }catch(e){row.status='failed';row.error=String(e);throw e;}
  finally{clearTimeout(timer);combined.removeEventListener('abort',onAbort);row.ended=clock();row.wallMs=row.ended-row.started;}
}

export async function admissions({count,rounds,periodMs,start,capacity,preparations,prepare,check=()=>{},signal,now=clock,pause=ms=>sleep(ms,undefined,{signal})}){
  if(![count,rounds,periodMs,capacity,preparations].every(positive))throw new Error('positive admission parameters required');
  const controller=new AbortController(),combined=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
  const pending=new Set(),bodies=new Set();let preparing=0,error;
  const healthy=()=>{combined.throwIfAborted();check();};
  const wait=async predicate=>{while(!predicate()){healthy();await pause(5);}healthy();};
  try{
    for(let tick=0;tick<rounds;tick++)for(let i=0;i<count;i++){
      const due=start+(tick+i/count)*periodMs;
      await wait(()=>now()>=due);
      await wait(()=>pending.size<capacity&&preparing<preparations);
      if(bodies.has(i))throw new Error('overlapping helper jobs; period too short');
      bodies.add(i);preparing++;
      // Reserve before any reset/chat. A slot includes preparation through final
      // completion, but the preparation gate is released after backend admission.
      let task;
      task=(async()=>{
        let prepared=false;
        try{
          healthy();const {completion}=await prepare(i,tick,due,combined);
          preparing--;prepared=true;healthy();
          await completion;healthy();
        }catch(e){error??=e;controller.abort(e);}
        finally{if(!prepared)preparing--;bodies.delete(i);pending.delete(task);}
      })();
      pending.add(task);
    }
    await wait(()=>pending.size===0);
    if(error)throw error;
  }catch(e){const reason=error??(combined.aborted?combined.reason:e);controller.abort(reason);throw reason;}
  finally{
    // prepare/completion must honor the signal. Rejections are always observed;
    // on abort the caller's finally owns transport closure, not a hanging drain.
    if(!combined.aborted)await Promise.all(pending);
  }
}
