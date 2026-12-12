// Per-launch in-memory registration. Never rewrite a prepared registry or configs.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function prepareWatchdogControl(directory) {
  const name=`deck-watchdog-${randomUUID()}`, token=randomUUID();
  const store=join(directory,'coglets.git');
  const git=(args,input)=>execFileSync('git',['-c','core.hooksPath=/dev/null','-c','user.name=Command Deck','-c','user.email=deck@localhost',...args],
    {cwd:store,input,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim();
  const source=readFileSync(new URL('./watchdog-control-coglet.mjs',import.meta.url));
  const blob=git(['hash-object','-w','--stdin'],source);
  const tree=git(['mktree'],`100755 blob ${blob}\twatchdog-control-coglet.mjs\n`);
  const commit=git(['commit-tree',tree], 'Registered local Command Deck watchdog control\n');
  const registration={mode:'on-demand',commit,entrypoint:'watchdog-control-coglet.mjs',
    subscribes:['deck.watchdog.pause'],publishes:['goal.list','task.list','goal.update','task.update','watchdog.stall'],
    config:{token,orchestrator:'factory/orchestrator'}};
  return {name,token,registration};
}

/**
 * The current v4 constructor reads its registry via this ordinary runtime method.
 * Overlay its validated result, including on reload, rather than swapping files
 * even briefly. Fail closed if a future harness makes that extension unavailable.
 */
export function watchdogControllerClass(Controller,control) {
  if(typeof Controller.prototype.read!=='function')throw Error('Harness does not support the local registry overlay');
  return class DeckController extends Controller {
    read() {
      const entries=super.read();
      if(Object.hasOwn(entries,control.name) || Object.values(entries).some(entry=>entry.subscribes.includes('deck.watchdog.pause')))
        throw Error('Prepared registry already owns the watchdog control route');
      return {...entries,[control.name]:control.registration};
    }
  };
}

/** `getThread` must return the launcher's pinned relay conversation, never input from HTTP. */
export function watchdogPause(controller,{token,getThread,retireJobs=async()=>{throw Error('Typed watchdog retirement is unavailable');}}) {
  const prepared=new Set();
  return async ({kind,id,jobs=[],task_ids,resolveJobs,admissionsPending,producerRevisions}) => {
    const thread=getThread();
    if(!['goal','task'].includes(kind) || typeof id!=='string' || !id)throw Error('Expected a watchdog goal/task target');
    if(typeof thread!=='string' || !thread)throw Error('Watchdog cannot pause without a pinned conversation');
    const revisions=(task_ids ?? [id]).filter(task=>Object.hasOwn(producerRevisions ?? {},task))
      .sort().map(task=>[task,producerRevisions[task]]);
    const scope=JSON.stringify([thread,kind,id,[...(task_ids??[])].sort(),revisions]);
    const retry=prepared.has(scope);
    const ask=async confirm=>{
      const reply=await controller.request({type:'deck.watchdog.pause',id:randomUUID(),params:{kind,id,thread,token,...(retry || confirm===true?{retiring:true}:{}),...(Array.isArray(task_ids)?{task_ids}:{}),...(confirm===undefined?{}:{confirm}),...(confirm===true?{verify_only:true}:{}),...(revisions.length?{producer_revisions:Object.fromEntries(revisions)}:{})}});
      if(reply?.error) {
        const error=Error(reply.error.message);error.code=reply.error.data?.code ?? 'unavailable';throw error;
      }
      const result=reply?.result;
      if((confirm===undefined?result?.paused:result?.ready)!==true || result.kind!==kind || result.id!==id || typeof result.request_id!=='string')
        throw Error('Watchdog retirement was not acknowledged');
      return result;
    };
    if(!jobs.length && !resolveJobs)return ask();
    // Subscribers must not see paused:true until typed jobs are actually stopped:
    // block producers, Stop the receipt-correlated jobs, then publish the confirmation.
    // Retain intent before the awaited preparation: its reply can be lost after
    // Factory applies the block. Retries still revalidate thread/task correlation.
    prepared.add(scope);
    const {notification_failed}=await ask(false);
    const resolved=resolveJobs ?? (()=>jobs);
    const stopped=new Set();
    const key=({controller,id})=>JSON.stringify([controller,id]);
    const undrained=()=>resolved().filter(job=>!stopped.has(key(job)));
    const isCurrent=()=>{
      retireJobs.checkOwned?.();
      return !admissionsPending?.() && !undrained().length;
    };
    for(let attempt=0;attempt<8;attempt++){
      const batch=undrained();
      if(batch.length){
        await retireJobs(batch);
        for(const job of batch)stopped.add(key(job));
        if(undrained().length)continue;
      }
      const {ready,...result}=await ask(true);
      if(!isCurrent())continue;
      if(notification_failed)throw Object.assign(Error('Watchdog stall notification failed'),{code:'unavailable'});
      prepared.delete(scope);
      return Object.defineProperty({...result,paused:result.superseded!==true},'isCurrent',{value:()=>{
        // Close the final microtask gap at the detector's publication point.
        prepared.add(scope);
        if(!isCurrent())return false;
        prepared.delete(scope);
        return true;
      }});
    }
    throw Error('Watchdog could not drain correlated typed admissions');
  };
}

// An old terminal job cannot authorize Stop of a successor. Inspect and invoke
// stop synchronously, before any await, only for the receipt-correlated live job.
// Every non-terminal typed build/clear state still owns a live producer.
// 'settling' is post-job host cleanup: the job no longer owns the body, so a Stop there could
// only reach a successor. Active states block a successor, so Stop targets the retained job.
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
      get view(){return sidecar.view;},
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
