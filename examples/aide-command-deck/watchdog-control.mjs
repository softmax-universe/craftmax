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
export function watchdogPause(controller,{token,getThread,retireJobs=async()=>{}}) {
  const prepared=new Set();
  return async ({kind,id,jobs=[],task_ids,resolveJobs}) => {
    const thread=getThread();
    if(!['goal','task'].includes(kind) || typeof id!=='string' || !id)throw Error('Expected a watchdog goal/task target');
    if(typeof thread!=='string' || !thread)throw Error('Watchdog cannot pause without a pinned conversation');
    const scope=JSON.stringify([thread,kind,id,[...(task_ids??[])].sort()]);
    const retry=prepared.has(scope);
    const ask=async confirm=>{
      const reply=await controller.request({type:'deck.watchdog.pause',id:randomUUID(),params:{kind,id,thread,token,...(retry || confirm===true?{retiring:true}:{}),...(Array.isArray(task_ids)?{task_ids}:{}),...(confirm===undefined?{}:{confirm})}});
      if(reply?.error) {
        const error=Error(reply.error.message);error.code=reply.error.data?.code ?? 'unavailable';throw error;
      }
      const result=reply?.result;
      if(result?.paused!==true || result.kind!==kind || result.id!==id || typeof result.request_id!=='string')
        throw Error('Watchdog retirement was not acknowledged');
      return result;
    };
    if(!jobs.length && !resolveJobs)return ask();
    // Subscribers must not see paused:true until typed jobs are actually stopped:
    // block producers, Stop the receipt-correlated jobs, then publish the confirmation.
    // Retain intent before the awaited preparation: its reply can be lost after
    // Factory applies the block. Retries still revalidate thread/task correlation.
    prepared.add(scope);await ask(false);
    await retireJobs(resolveJobs ? resolveJobs() : jobs);
    const result=await ask(true);prepared.delete(scope);return result;
  };
}

// An old terminal job cannot authorize Stop of a successor. Inspect and invoke
// stop synchronously, before any await, only for the receipt-correlated live job.
// Every non-terminal typed build/clear state still owns a live producer.
// 'settling' is post-job host cleanup: the job no longer owns the body, so a Stop there could
// only reach a successor. Active states block a successor, so Stop targets the retained job.
const LIVE=['running','suspended','waiting-material','stopping-material'];
export function watchdogJobRetirement(bridge,body) {
  return async jobs => {
    for(const {controller,id} of jobs) {
      if(!['builds','clears'].includes(controller))throw Error('Unknown watchdog controller');
      const owner=bridge[controller], current=owner.status({body,job_id:id});
      // A historical unconfirmed Stop cannot authorize stopping a successor.
      // Check the controller's current job identity, not merely body activity.
      const unconfirmed=current.stop_unconfirmed===true && owner.active?.(body,id)===true;
      if(!LIVE.includes(current.status) && !unconfirmed)continue;
      const receipt=await owner.stop(body);
      if(receipt?.source!=='adapter' || receipt.result?.status!=='done' || receipt.result.code!=='stopped')
        throw Error('Typed watchdog job Stop was not acknowledged');
      const after=owner.status({body,job_id:id});
      if(LIVE.includes(after.status) || after.stop_unconfirmed===true && owner.active?.(body,id))throw Error('Typed watchdog job remains active');
    }
  };
}
