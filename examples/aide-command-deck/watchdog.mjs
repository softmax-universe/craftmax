// Goal-serving safety policy, independent of transport and wall-clock sleeps.
import { actionOutcome, unsuccessful } from './outcome.mjs';

// Unknown/observation receipts are never evidence of either mutation or stalling.
const queryOps=new Set(['mc.query','mc.recipe','mc.bodies','mc.grounding','mc.events','mc.state']);
const statusPull = op => op==='mc.build_status' || op==='mc.clear_status';
const typedAdmission = op => op==='mc.build' || op==='mc.clear';
function correlatedStatus(receipt,jobId) {
  for(let depth=0;depth<8 && receipt && typeof receipt==='object';depth++) {
    if(receipt.error)return receipt;
    if(receipt.source)return receipt.source==='controller' && receipt.job_id===jobId ? receipt : undefined;
    receipt=receipt.result ?? receipt.value;
  }
}
const stallStatus = status => status==='running' || status==='waiting-material';
export function progressEvidence(receipt, totals, jobKey='', op='') {
  // Ordinary observation refusals say nothing about goal progress.
  if(queryOps.has(op))return 'admission';
  let value=receipt;
  for(let depth=0;depth<8 && value && typeof value==='object';depth++) {
    if(value.error) {
      const code=value.error.data?.code ?? value.error.code;
      return ['outcome_unknown','unknown','uncertain'].includes(code) || typeof value.error==='string' && value.error.startsWith('outcome_unknown:') ? 'unknown' : 'zero';
    }
    if(value.source) {
      if(value.source==='controller') {
        // Controller counters are cumulative per typed job, not per poll.
        // Keep the baseline within the correlated task/goal history.
        if(value.stop_unconfirmed===true || ['unknown','uncertain'].includes(value.status) || value.status==='done' && value.done===false)return 'unknown';
        if(stallStatus(value.status) && typedAdmission(op))return 'admission';
        if(stallStatus(value.status) && statusPull(op)) {
          const count=value[op==='mc.build_status'?'placed':'removed'];
          if(!Number.isSafeInteger(count) || count<0)return 'unknown';
        }
        const counters=['placed','removed'];
        // Clear resolves already-air and filtered cells with native receipts.
        if(op==='mc.clear' || op==='mc.clear_status')counters.push('cells_done');
        const counts=Object.fromEntries(counters.filter(k=>Number.isSafeInteger(value[k]) && value[k]>=0).map(k=>[k,value[k]]));
        if(totals && typeof value.job_id==='string' && Object.keys(counts).length) {
          const id=value.job_id, previous=totals.get(id) ?? {};
          const highWater={...previous};
          for(const k of Object.keys(counts))highWater[k]=Math.max(previous[k] ?? 0,counts[k]);
          totals.set(id,highWater);
          if(totals.size>500)totals.delete(totals.keys().next().value);
          if(Object.keys(counts).some(k=>counts[k]<(previous[k] ?? 0)))return 'unknown';
          if(Object.keys(counts).some(k=>counts[k]>(previous[k] ?? 0)))return 'progress';
          if(stallStatus(value.status))return statusPull(op)?'zero':'admission';
          // Settled status pulls are observations of old work, not repeated acts.
          // They must separate a stale window from any live successor job.
          if(value.status==='done')return statusPull(op)?'unknown':'zero';
        } else if(Object.values(counts).some(n=>n>0))return 'progress';
        if(op==='mc.build_status' && value.status==='needs-help' && value.stop_unconfirmed===false && Object.hasOwn(counts,'placed'))return 'zero';
        return ['failed','rejected','stuck','cancelled','deadline','timeout'].includes(value.status)?'zero':'unknown';
      }
      if(value.source!=='adapter') {
        // A disconnect can settle dispatched work whose physical result was lost.
        // It is not a confirmed refusal and must break a zero-progress streak.
        if(value.source==='local' && value.result?.code==='disconnected')return 'unknown';
        return unsuccessful(actionOutcome(value).status)?'zero':'unknown';
      }
      const r=value.result, changed=r?.evidence?.changed;
      if(Array.isArray(changed))return changed.length ? 'progress' : 'zero';
      if(typeof changed==='number' && Number.isFinite(changed) && changed>=0)return changed ? 'progress' : 'zero';
      // Paper reports goto arrival/timeout with the final position only. A repeat arrival at the
      // exact same position is a spin; the first sighting or a move is not a verdict.
      if((op==='mc.goto' || op==='mc.follow' && r?.status==='timed_out') && totals && (r?.status==='done' && r.code==='arrived' || r?.status==='timed_out') && r.evidence?.pos && typeof r.evidence.pos==='object') {
        const key=`pos:${jobKey}`, now=JSON.stringify(r.evidence.pos), before=totals.get(key);
        totals.set(key,now);
        return before===undefined?'unknown':before===now?'zero':'progress';
      }
      if(op==='mc.torch' && r?.status==='done' && r.code==='lit' && typeof r.evidence?.placed==='boolean') {
        return r.evidence.placed ? 'progress' : 'zero';
      }
      return r?.status==='timed_out' || unsuccessful(actionOutcome(value).status)?'zero':'unknown';
    }
    if(value.result && typeof value.result==='object')value=value.result;
    else if(value.value && typeof value.value==='object')value=value.value;
    else return unsuccessful(actionOutcome(value).status)?'zero':'unknown';
  }
  return 'unknown';
}

// Adapter terminal/uncertain results must reach the window even when the UI
// outcome classifier does not recognize their status. Admission is not a result.
function completedReceipt(receipt,op) {
  let value=receipt;
  for(let depth=0;depth<8 && value && typeof value==='object';depth++) {
    if(value.error)return true;
    if(value.source==='controller')return progressEvidence(value)==='progress' || statusPull(op) || value.stop_unconfirmed===true || ['done','failed','rejected','stuck','cancelled','deadline','timeout','unknown','uncertain'].includes(value.status);
    if(value.source)return value.source!=='observation' && (['done','failed','rejected','stuck','cancelled','timed_out','unknown'].includes(value.result?.status) || unsuccessful(actionOutcome(value).status));
    if(value.result && typeof value.result==='object')value=value.result;
    else if(value.value && typeof value.value==='object')value=value.value;
    else return unsuccessful(actionOutcome(value).status);
  }
  return false;
}

export function startWatchdog({sidecar,pause,body,resolveTask,schedule=setInterval,unschedule=clearInterval}) {
  const histories=new Map(), pending=new Map(), flights=new Map(), jobOwners=new Map(), admissions=new Map();let closed=false;
  const starts=new Map(), deferredAdmissions=new Map();
  const original=sidecar.emit;
  const key=target=>`${target.kind}:${target.id}`;
  function targetFor(task) {
    const active=Object.hasOwn(task,'goal_status') ? task.goal_status==='active' : sidecar.view.goals.some(g=>g.id===task.goal_id && g.status==='active');
    return active ? {kind:'goal',id:task.goal_id} : {kind:'task',id:task.id};
  }
  const lookupTask=id=>resolveTask ? resolveTask(id) : sidecar.view.tasks.find(t=>t.id===id);
  const validTask=(task,id)=>task?.id===id && task.conversation_id===sidecar.thread;
  const revisionOf=task=>Number.isSafeInteger(task?.revision) && task.revision>=0 ? task.revision : undefined;
  const inScope=({task_id,revision},target,includeUnknown=false)=>{
    if(!(target.task_ids ?? [target.id]).includes(task_id))return false;
    if(!Object.hasOwn(target.producerRevisions,task_id))return true;
    return revision===undefined ? includeUnknown : revision<=target.producerRevisions[task_id];
  };
  function clearWindow(h) {
    h.receipts=[];h.owners=[];h.last.clear();
  }
  function reconcileProducer(h,owner,task) {
    const revision=revisionOf(task);
    const blocked=task?.status==='blocked';
    const stale=producer=>task?.status==='in_progress' && producer.revision!==revision;
    const keep=h.owners.map((producer,i)=>producer.task_id!==owner ||
      h.receipts[i]!=='zero' || (!blocked && !stale(producer)));
    if(keep.includes(false)){
      h.receipts=h.receipts.filter((_,i)=>keep[i]);h.owners=h.owners.filter((_,i)=>keep[i]);
    }
    const last=h.owners.findLastIndex(producer=>producer.task_id===owner);
    if(blocked || last<0 || stale(h.owners[last]))h.last.delete(owner);
  }
  function reconcileTargets(inspect=false) {
    const active=new Set();
    for(const [id,h] of histories) {
      if(h.target.kind==='goal') {
        for(const owner of new Set(h.owners.map(p=>p.task_id))) {
          let task;
          try{task=lookupTask(owner);}
          catch{
            // Correlation failed: this producer's zeros can no longer justify a Stop.
            const keep=h.owners.map((p,i)=>p.task_id!==owner||h.receipts[i]!=='zero');
            h.receipts=h.receipts.filter((_,i)=>keep[i]);h.owners=h.owners.filter((_,i)=>keep[i]);h.last.delete(owner);
            continue;
          }
          reconcileProducer(h,owner,task);
        }
        // A goal survives turnover in the bounded projection.
        if(!sidecar.view.goals.some(g=>g.id===h.target.id && g.status!=='active')){
          active.add(id);continue;
        }
      } else {
        let task;
        try {task=lookupTask(h.target.id);}
        catch {
          clearWindow(h);
          sidecar.error({code:'watchdog.correlation_failed',message:'Watchdog could not verify task liveness.'});
          continue;
        }
        // Established standalone windows use the same authority as receipts.
        if(task?.id===h.target.id && task.conversation_id===sidecar.thread && task.status==='in_progress'){
          if(key(targetFor(task))===id){reconcileProducer(h,task.id,task);active.add(id);}
          else if(inspect && !pending.has(id))histories.delete(id);
          continue;
        }
        if(!resolveTask && !task){
          if(inspect && !pending.has(id))histories.delete(id);
          continue;
        }
      }
      // Observe inactive transitions immediately, not only on the 20s tick:
      // pause/resume between ticks must start a new receipt window. Keep only
      // unacknowledged retirement custody so inactive producers still retry.
      if(pending.has(id)){
        if(h.target.kind==='task')clearWindow(h);
        else {h.receipts=[];h.owners=[];h.seen.clear();}
      }
      else histories.delete(id);
    }
    return active;
  }
  function rememberStart(id,producer) {
    if(starts.has(id))return;
    starts.set(id,producer);
    if(starts.size>500)starts.delete(starts.keys().next().value);
  }
  // Aggregate a goal across its correlated jobs; never guess unattributed work.
  function observe(type,data,retrying=false) {
    if(!data.task_id || data.body!==body)return;
    const starting=type==='action.start', typed=typedAdmission(data.op) && data.args?.dry!==true;
    if(!starting && type!=='action.result')return;
    const pull=statusPull(data.op);
    if(starting && (pull || queryOps.has(data.op) || data.id==null))return;
    let receipt=data.receipt, polledProducer;
    if(pull) {
      // Result args come from the correlated request. RPC errors carry no job ID,
      // and a successful status still has to echo the exact requested job.
      const jobId=data.args?.job_id;
      const controller=data.op==='mc.build_status'?'builds':'clears';
      if(typeof jobId!=='string' || !jobId)return;
      polledProducer=jobOwners.get(`${controller}:${jobId}`);
      if(polledProducer?.task_id!==data.task_id)return;
      receipt=correlatedStatus(receipt,jobId);
      if(!receipt)return;
    }
    // Typed build/clear admissions must register their live job even at zero progress.
    const complete=pull || completedReceipt(receipt,data.op), jobOp=/^mc\.(build|clear)/.test(data.op ?? '');
    if(!starting && !complete && !jobOp)return;
    // Publisher receipts can precede the 1s projection or follow task completion.
    // Production resolves identity directly from the read-only Factory store.
    const admission=admissions.get(data.id), start=starts.get(data.id);
    let task;
    try {task=lookupTask(data.task_id);}
    catch {
      // A start without a Factory witness is still an unresolved admission.
      if(retrying)return;
      if(starting && typed && !admission) {
        const custody=[...pending.values()].find(p=>(p.task_ids ?? [p.id]).includes(data.task_id));
        const revision=custody?.producerRevisions?.[data.task_id];
        admissions.set(data.id,revision===undefined?{task_id:data.task_id,unverified:true}:{task_id:data.task_id,revision});
      }
      if(starting && !typed)rememberStart(data.id,{task_id:data.task_id,unverified:true});
      if(!starting && typed && admission?.task_id===data.task_id)deferredAdmissions.set(data.id,data);
      // A missing observation may have been progress: never pause on stale zeros.
      for(const h of histories.values())clearWindow(h);
      sidecar.error({code:'watchdog.correlation_failed',message:'Watchdog could not correlate an action receipt.'});return;
    }
    if(!starting)deferredAdmissions.delete(data.id);
    if(!validTask(task,data.task_id)) {
      if(starting && !typed)rememberStart(data.id,{task_id:data.task_id,unverified:true});
      return;
    }
    const pendingProducer=[...pending.values()].find(p=>(p.kind==='task' || p.id===task.goal_id) &&
      (p.task_ids ?? [p.id]).includes(task.id));
    const limit=pendingProducer?.producerRevisions?.[task.id];
    const revision=revisionOf(task);
    // The blocking CAS can precede the producer's shutdown acknowledgement.
    const retiring=limit!==undefined && task.status==='blocked' && revision===limit+1;
    const currentProducer={task_id:task.id,revision:retiring?limit:revision};
    if(starting) {
      if(typed) {
        if(!admission)admissions.set(data.id,currentProducer);
      } else rememberStart(data.id,{task_id:task.id,revision});
      return;
    }
    // Correlated ordinary receipts require their start witness, even if the
    // Factory row has since resumed. Typed polls inherit the job's witness.
    if(!typed && !pull && (start || data.publisher) && (start?.task_id!==task.id || start.unverified))return;
    const witnessed=typed ? admission : start;
    // If lookup failed at typed start, the correlated answer can establish
    // custody of its exact job once Factory identity is available again.
    const producer=polledProducer ?? (witnessed?.task_id===task.id && !witnessed.unverified ? witnessed : currentProducer);
    const custody=pendingProducer?.kind==='goal' && inScope(producer,pendingProducer) ? pendingProducer : undefined;
    const target=custody ? {kind:'goal',id:custody.id} : targetFor(task), id=key(target);
    if(target.kind==='task' && task.status!=='in_progress' && !pending.has(id))return;
    let history=histories.get(id);
    if(!history)histories.set(id,history={target,seen:new Set(),totals:new Map(),receipts:[],owners:[],last:new Map(),jobs:new Map()});
    if(history.seen.has(data.id))return;
    history.seen.add(data.id);if(history.seen.size>500)history.seen.delete(history.seen.values().next().value);
    const evidence=progressEvidence(receipt,history.totals,task.id,data.op);
    for(let depth=0;depth<8 && receipt && typeof receipt==='object';depth++) {
      if(receipt.error) {
        if(typedAdmission(data.op) && admission?.task_id===task.id && evidence!=='unknown')admissions.delete(data.id);
        break;
      }
      if(receipt.source==='controller' && typeof receipt.job_id==='string') {
        const controller=data.op?.startsWith('mc.build')?'builds':data.op?.startsWith('mc.clear')?'clears':null;
        // Admission is the ownership witness, shared across all task/goal windows.
        // A status poll never grants Stop authority over another producer's job.
        const jobKey=`${controller}:${receipt.job_id}`;
        if(controller && ['mc.build','mc.clear'].includes(data.op) && !jobOwners.has(jobKey)) {
          jobOwners.set(jobKey,producer);
          if(jobOwners.size>500)jobOwners.delete(jobOwners.keys().next().value);
        }
        const jobProducer=jobOwners.get(jobKey);
        if(controller && jobProducer?.task_id===task.id) {
          // A controller status of "done" alone can precede settlement.
          const completed=receipt.status==='done' && receipt.done===true && receipt.stop_unconfirmed!==true;
          history.jobs.set(jobKey,{controller,id:receipt.job_id,...jobProducer,completed});
        }
        if(typed && admission?.task_id===task.id && jobProducer?.task_id===task.id)admissions.delete(data.id);
        break;
      }
      receipt=receipt.result ?? receipt.value;
    }
    if(histories.size>200) {
      // Pending retirement owns its history, even while Stop is in flight.
      const evictable=[...histories.keys()].find(key=>!pending.has(key));
      if(evictable!==undefined)histories.delete(evictable);
    }
    if(evidence==='admission' || !complete)return;
    if(task.status==='blocked' || target.kind==='task' && task.status!=='in_progress')return;
    if(task.status==='in_progress' && producer.revision!==undefined && producer.revision!==revision)return;
    history.receipts.push(evidence);
    history.owners.push(producer);
    history.last.set(task.id,evidence);
    if(history.last.size>200)history.last.delete(history.last.keys().next().value);
    history.receipts=history.receipts.slice(-30);history.owners=history.owners.slice(-30);
  }
  sidecar.emit=function(type,data,...authority) {
    const result=original.call(this,type,data,...authority);
    if(type==='task.update' || type==='state.update' && (Object.hasOwn(data,'goals') || Object.hasOwn(data,'tasks')))reconcileTargets();
    observe(type,data);return result;
  };
  const scopedJobs=(h,target)=>[...h.jobs.values()].filter(j=>inScope(j,target)).map(({controller,id})=>({controller,id}));
  // Recovered owners drop out individually, so one producer's recovery never
  // cancels another's retirement.
  const unrecovered=(h,owner)=>{
    // Only an explicitly running producer can recover. A late receipt from a
    // blocked producer cannot release an unacknowledged physical Stop fence.
    let task;try{task=lookupTask(owner);}catch{return true;}
    if([...admissions.values()].some(a=>a.task_id===owner) || [...h.jobs.values()].some(job=>job.task_id===owner && !job.completed))return true;
    return task?.status!=='in_progress' || task.conversation_id!==sidecar.thread || h.last.get(owner)!=='progress';
  };
  async function tick() {
    if(closed)return;
      for(const data of deferredAdmissions.values())observe('action.result',data,true);
      const active=reconcileTargets(true);
      const inspections=[];
      for(const [id,h] of histories) {
        if(flights.has(id))continue;
        if(!active.has(id) && !pending.has(id))continue;
        let streak=0;for(let i=h.receipts.length-1;i>=0 && h.receipts[i]==='zero';i--)streak++;
        // Preserve shared zero evidence across producers, including sequential tasks.
        // A producer with progress in the window must earn its own zero streak.
        const zeros=new Map(), progressing=new Set(), revisions=new Map();
        for(let i=0;i<h.receipts.length;i++){
          const {task_id:owner,revision}=h.owners[i];
          if(h.receipts[i]==='progress')progressing.add(owner);
          if(i>=h.receipts.length-streak){
            zeros.set(owner,(zeros.get(owner)??0)+1);
            if(revision!==undefined)revisions.set(owner,Math.max(revisions.get(owner)??0,revision));
          }
        }
        const stalled=[...zeros.keys()].filter(owner=>!progressing.has(owner)||zeros.get(owner)>=15);
        // A still-active producer may recover after a refused/uncertain pause.
        // Inactive pending work must still retry its unacknowledged retirement.
        // Pending goal custody is scoped to the stalled producers: a healthy sibling's
        // progress must neither clear nor spend their outstanding retirement.
        let custody=pending.get(id);
        const scoped=custody?.task_ids ?? (custody ? [custody.id] : []);
        const remaining=scoped.filter(owner=>unrecovered(h,owner));
        if(remaining.length!==scoped.length){
          if(active.has(id)){
            for(const owner of scoped)if(!remaining.includes(owner))sidecar.emit('watchdog.clear',{body,task_id:owner,goal_id:h.target.kind==='goal'?h.target.id:undefined});
            if(!remaining.length){pending.delete(id);custody=undefined;}
          }
          if(remaining.length)custody={...custody,task_ids:remaining};
        }
        if(!custody && (streak<15 || !stalled.length))continue;
        // Pending custody remembers the stalled producers so an inactive retry stays scoped.
        const target=custody ?? {...h.target,...(h.target.kind==='goal'?{task_ids:stalled}:{}),
          producerRevisions:Object.fromEntries(revisions)};
        pending.set(id,target);
        const task_id=target.task_ids?.[0] ?? target.id;
        const scope={task_id,...(target.kind==='goal'?{goal_id:target.id,task_ids:target.task_ids}:{})};
        // Detection is visible even while retirement is pending or refused.
        sidecar.emit('watchdog.stall',{...scope,body,consecutive:streak,window:h.receipts.length,paused:false,message:'Stalled: pause not yet acknowledged'});
        const inspection=(async()=>{
          let paused=false,superseded=false;
          try {
            const {producerRevisions,...request}=target, jobs=scopedJobs(h,target);
            if(jobs.length)request.jobs=jobs;
            // Include late admissions of the blocked producer throughout the drain.
            Object.defineProperties(request,{
              resolveJobs:{value:()=>scopedJobs(h,target)},
              admissionsPending:{value:()=>[...admissions.values()].some(producer=>inScope(producer,target,true))},
              producerRevisions:{value:producerRevisions},
            });
            const ack=await pause(request);
            const resumed=Object.entries(producerRevisions).some(([owner,revision])=>{
              const task=lookupTask(owner);
              return task?.status==='in_progress' && task.revision>revision;
            });
            if(ack?.paused!==true && ack?.superseded!==true || ack.isCurrent?.()===false)
              throw Error('Watchdog retirement was not acknowledged');
            superseded=ack.superseded===true || resumed;
            paused=ack.paused===true && !superseded;
          }
          catch {if(!closed)sidecar.error({code:'watchdog.pause_failed',task_id,message:'Watchdog could not confirm producer retirement; retrying scoped pause.'});}
          if(closed || histories.get(id)!==h)return;
          sidecar.emit('watchdog.stall',{...scope,body,consecutive:streak,window:h.receipts.length,paused,
            message:paused?'Paused: no net progress':'Stalled: pause not yet acknowledged'});
          if(paused || superseded){
            pending.delete(id);
            if(target.kind!=='goal' && paused)histories.delete(id);
            else {
              const retired=new Set(target.task_ids ?? [target.id]);
              // Keep sibling evidence and all progress/unknown separators; an
              // acknowledged scope must not erase another producer's stall.
              const keep=h.receipts.map((e,i)=>e!=='zero' || !inScope(h.owners[i],target));
              h.receipts=h.receipts.filter((_,i)=>keep[i]);h.owners=h.owners.filter((_,i)=>keep[i]);
              for(const [job,j] of h.jobs)if(inScope(j,target))h.jobs.delete(job);
              for(const owner of retired)h.last.delete(owner);
            }
          }
        })().finally(()=>flights.delete(id));
        flights.set(id,inspection);inspections.push(inspection);
      }
      await Promise.all(inspections);
  }
  const timer=schedule(()=>{void tick().catch(()=>sidecar.error({code:'watchdog.error',message:'Watchdog inspection failed'}));},20000);timer?.unref?.();
  return {tick,close(){closed=true;unschedule(timer);sidecar.emit=original;histories.clear();pending.clear();jobOwners.clear();flights.clear();admissions.clear();starts.clear();deferredAdmissions.clear();}};
}
