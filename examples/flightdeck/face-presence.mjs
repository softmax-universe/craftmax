// Browser-only helper presence; never an action-bar HUD source.
// Pure observation reducer: no runtime, transport, model, timers or world authority.
// Embeddings fence observations first and supply a monotonic millisecond clock.
const clean = value => typeof value === 'string' ? value.replace(/[\p{Cc}\p{Cf}§]/gu,' ').replace(/\s+/gu,' ').trim() : '';
const bounded = (value, n=48) => {const s=clean(value);return s.length<=n?s:s.slice(0,n-1).replace(/[\uD800-\uDBFF]$/u,'').trimEnd()+'…';};
const count = value => Number.isSafeInteger(value) && value>=0 ? value : null;
const material = value => {
  const s=clean(value).replace(/^minecraft:/,'').replaceAll('_',' ');
  return /^[\p{L}\p{N} -]{1,80}$/u.test(s) ? s : 'materials';
};
const failures = new Set(['failed','rejected','refused','stuck','needs-help','needs_help','error','timed_out','deadline']);
const clearOps = new Set(['mc.clear_area','mc.clear','mc.dig']);
const buildOps = new Set(['mc.fill_area','mc.build','mc.place','mc.blueprint']);
const getOps = new Set(['mc.view_container','mc.take','mc.collect']);
const physical = op => clearOps.has(op) || buildOps.has(op) || getOps.has(op) || ['mc.goto','mc.follow'].includes(op);
const active = new Set(['running','active','in_progress','working','building','verifying','assigned']);
const terminal = new Set(['done','completed','failed','cancelled','canceled','rejected','ended']);
const normalizedOp = op => op==='mc.clear_status'?'mc.clear':op==='mc.build_status'?'mc.build':op;

export function createFacePresence({now=()=>0, milestoneIntervalMs=1500}={}) {
  let state={mood:'idle',label:'',detail:'',milestoneText:null};
  let phase='idle', recovering=false, doneUntil=null, completed=false, lastMilestone=-Infinity, placed=0, mission;
  const settled=new Set();
  const transition=(next,mood,label,detail='',at=now())=>{
    const changed=phase!==next;
    const milestone=changed && !['idle','listening','planning'].includes(next) &&
      (at-lastMilestone>=milestoneIntervalMs || next==='done');
    phase=next;
    state={mood,label:bounded(label),detail:bounded(detail,240),milestoneText:milestone?bounded(label):null};
    if(milestone)lastMilestone=at;
    return {...state};
  };
  const reset=id=>{mission=id;placed=0;recovering=false;doneUntil=null;completed=false;settled.clear();};
  const plan=at=>transition(recovering?'revising':'planning',recovering?'revising':'thinking',recovering?'Revising plan…':'Thinking…','',at);
  const snag=at=>{recovering=true;doneUntil=null;return transition('snag','snag','Hit a snag — adapting…','',at);};
  const done=(at,plain=false)=>{
    if(completed)return {...state,milestoneText:null};
    completed=true;doneUntil=at+3000;recovering=false;
    return transition('done','done',plain?'Done!':`Done! (${placed} blocks placed)`,'',at);
  };
  const action=(data,at)=>{
    const op=normalizedOp(data.op), args=data.args ?? {}, p=data.progress ?? {};
    const n=count(p.removed ?? p.placed ?? p.cells_done ?? data.changed ?? p.done ?? p.total ?? args.count);
    const suffix=n===null?'…':` · ${n} blocks`;
    if(clearOps.has(op))return transition('clearing','working',`Clearing site${suffix}`,'',at);
    if(getOps.has(op))return transition('getting','working',`Getting ${material(args.item ?? args.block)}…`,'',at);
    if(buildOps.has(op))return transition('building','working',`Building (${material(args.block)})${suffix}`,'',at);
    if(op==='mc.goto' || op==='mc.follow')return transition('moving','working',op==='mc.follow'?'Following you…':'Moving to the worksite…','',at);
    return {...state,milestoneText:null};
  };
  function consume(type,data={},at=now()) {
    state={...state,milestoneText:null};
    if(type==='reset'){reset(undefined);return transition('idle','idle','','',at);}
    if(type==='objective') {
      if(data.id!==mission){reset(data.id);return plan(at);}
      return {...state};
    }
    if(type==='voice') {
      if(data.state==='clear')return {...state}; // Overlay, not objective state.
      return {mood:'listening',label:bounded(clean(data.text)?`Listening: ${clean(data.text)}`:'Listening…'),detail:'',milestoneText:null};
    }
    if(type==='intent.report') {
      if(!data || typeof data.mission!=='string' || !data.progress)return {...state};
      if(data.mission!==mission)reset(data.mission);
      if(completed)return {...state};
      if(failures.has(data.status))return snag(at);
      if(data.status==='done') {
        const blocks=/blocks? placed/i.test(data.progress.unit) && count(data.progress.done)!==null;
        if(blocks)placed=data.progress.done;
        // A non-build mission (steps/answers) never claims blocks were placed.
        return done(at,!blocks && placed===0 && /^(steps?|answers?)$/i.test(data.progress.unit));
      }
      const p=clean(data.progress.phase).toLowerCase();
      if(['planning','condition','thinking','revising'].includes(p))return plan(at);
      if(['clearing','building','getting'].includes(p)) {
        const n=count(data.progress.done), suffix=n===null?'…':` · ${n} blocks`;
        return transition(p,'working',p==='clearing'?`Clearing site${suffix}`:p==='building'?`Building${suffix}`:'Getting materials…','',at);
      }
      return transition('working','working','Working on your plan…','',at);
    }
    if(type==='loop.activity') {
      if(completed)return {...state};
      if(failures.has(data.status) || failures.has(data.phase))return snag(at);
      if(data.status==='done' || data.status==='completed') {
        // Cached controller progress may predate newer adapter receipts.
        if(count(data.placed)!==null)placed=Math.max(placed,data.placed);
        return done(at);
      }
      if(data.status==='cancelled' || data.phase==='idle')return transition('idle','idle','','',at);
      if(['condition','planning','thinking','revising','work','verify'].includes(data.phase))return plan(at);
    }
    if(type==='action.start' && physical(data.op)) {
      // Bookkeeping/query starts never cancel the three-second completion hold.
      if(completed)reset(mission);
      return action(data,at);
    }
    if(type==='action.result') {
      const key=data.id;
      if(key!=null && settled.has(key))return {...state};
      if(['done','cancelled',...failures].includes(data.status) && key!=null) {
        settled.add(key);if(settled.size>2000)settled.delete(settled.values().next().value);
      }
      if(data.op==='mc.stop' && data.status==='done') {reset(mission);return transition('idle','idle','','',at);}
      if(completed)return {...state};
      if(buildOps.has(data.op) && data.source==='adapter' && count(data.changed)!==null)placed+=data.changed;
      if(failures.has(data.status))return snag(at);
      if(data.status==='cancelled')return transition('idle','idle','','',at);
      return action(data,at); // Successful micro-actions never complete a mission.
    }
    if(type==='tick' && doneUntil!==null && at>=doneUntil) {
      doneUntil=null;return transition('idle','idle','','',at);
    }
    return {...state};
  }
  return Object.freeze({consume,snapshot:()=>({...state,milestoneText:null})});
}

// Compatibility edge for observed Loop/Connector events. No dependency on AIDE.
export function createFaceObserver({now=()=>0}={}) {
  const face=createFacePresence({now});
  let selectedBody, slowBusy=false, taskStamps=new Map(), activeTask, activeJob, stopped=false;
  const jobs=new Map(), pending=new Set(), outstanding=new Set(), retired=new Set(), retiredTasks=new Set();
  const workingMission=view=>view.status?.mode==='coglet' &&
    view.intent?.inspectors?.some(i=>i.id==='slow' && i.status==='working');
  function retireActions() {
    for(const id of outstanding)retired.add(id);
    while(retired.size>2000)retired.delete(retired.values().next().value);
    pending.clear();outstanding.clear();
  }
  const reconcileIdle=result=>!slowBusy && !activeTask && !activeJob && !pending.size && ['thinking','revising','working'].includes(result.mood)
    ?face.consume('loop.activity',{phase:'idle'}):result;
  function reset() {slowBusy=false;taskStamps.clear();activeTask=undefined;activeJob=undefined;jobs.clear();retireActions();retiredTasks.clear();stopped=false;return face.consume('reset');}
  return {snapshot:face.snapshot,consume(type,d={},view={}) {
    const selected=view.status?.body?.body ?? view.status?.body;
    // A selection that restores a retained mission needing help carries that mission's state with it.
    const slowIntent=type==='state.update' ? d.intent?.inspectors?.find(i=>i.id==='slow') : undefined;
    const restoredHelp=slowIntent && ['needs_help','failed'].includes(slowIntent.status);
    // A retained working mission (e.g. after a refused Stop) also carries its presence with it.
    const restoredWork=slowIntent?.status==='working' && slowIntent.progress && !restoredHelp;
    let restoring=false;
    if (selected!==selectedBody) {
      const switched=selectedBody!==undefined || face.snapshot().mood!=='idle';
      selectedBody=selected;
      if (switched) {
        const idle=reset();
        if (type==='state.update' && !view.status?.watchdog && !restoredHelp && !restoredWork) return idle;
        restoring=!!restoredWork;
      }
    }
    if(view.status?.watchdog && view.status.connected!==false)
      return face.consume('loop.activity',{status:'stuck'});
    if(type==='watchdog.stall' || type==='watchdog.clear') {
      if(selected && d.body && d.body!==selected)return face.snapshot();
      return face.consume('loop.activity',type==='watchdog.stall'?{status:'stuck'}:{phase:'thinking'});
    }
    if(restoring)return face.consume('intent.report',{mission:'restored',status:slowIntent.status,progress:slowIntent.progress});
    if(restoredHelp && face.snapshot().mood!=='snag')return face.consume('loop.activity',{status:slowIntent.status});
    if(type==='state.update' && d.status?.connected===false)return reset();
    // A cleared native mission means its runtime lost custody: its in-flight action will never
    // report, so retire the pending lifetime too instead of leaving stale movement text.
    if(type==='state.update' && d.intent===null && !activeTask && !activeJob) {
      retireActions();
      return face.consume('reset');
    }
    if(type==='state.update' && typeof d.status?.busy==='boolean') {
      const started=d.status.busy && !slowBusy, ended=!d.status.busy && slowBusy;slowBusy=d.status.busy;
      // Speaker may think again within an already-busy turn after a refusal.
      if(d.status.busy && face.snapshot().mood==='snag')return face.consume('loop.activity',{phase:'thinking'});
      if(started && !activeTask && !activeJob && !pending.size && !workingMission(view))return face.consume('loop.activity',{phase:'thinking'});
      if(ended && !workingMission(view))return reconcileIdle(face.snapshot());
    }
    if(type==='task.update') {
      const tasks=(d.tasks ?? []).filter(t=>!retiredTasks.has(t.id) && !t.housekeeping && t.kind!=='housekeeping' && t.type!=='housekeeping' &&
        !/shared\/(?:general|coworlds\/[\w-]+)\/apps\/[^\s]+\.md\b/i.test(t.description ?? ''));
      const focused=tasks.find(t=>t.id===activeTask);
      const finished=focused && terminal.has(focused.status ?? focused.state) && taskStamps.get(focused.id)!==JSON.stringify([focused.status ?? focused.state,focused.loop?.phase]);
      const retired=activeTask!=null && !finished && (!focused || !active.has(focused.status ?? focused.state) || focused.loop?.phase==='ended');
      if(retired)activeTask=undefined;
      const task=finished || focused && !retired?focused:tasks.find(t=>active.has(t.status ?? t.state) && t.loop?.phase!=='ended');
      const stamp=t=>JSON.stringify([t.status ?? t.state,t.loop?.phase]);
      const changed=task && (task.id!==activeTask || taskStamps.get(task.id)!==stamp(task));
      taskStamps=new Map(tasks.map(t=>[t.id,stamp(t)]));
      if(changed) {
        if(task.id!==activeTask)face.consume('objective',{id:`task:${task.id}`});
        activeTask=task.id;stopped=false;
        const status=task.status ?? task.state;
        const result=face.consume('loop.activity',{status:status==='completed'?'done':status,phase:task.loop?.phase ?? 'thinking'});
        if(terminal.has(status))activeTask=undefined;
        return result;
      }
      if(retired && !activeJob && !pending.size)return face.consume('loop.activity',{phase:'idle'});
    }
    // Logical controller IDs differ from Connector wire IDs. Retire their
    // pending lifetime without counting a duplicate adapter receipt.
    if(['action.start','action.result','action.settled','controller.job.ended'].includes(type) &&
      d.body!=null && selected!=null && d.body!==selected)return face.snapshot();
    if(type==='action.settled') {pending.delete(d.id);outstanding.delete(d.id);return reconcileIdle(face.snapshot());}
    if(type==='action.start' || type==='action.result') {
      if(d.id!=null && retired.has(d.id))return face.snapshot();
      if(type==='action.start') {
        if(d.op==='mc.stop' && workingMission(view))retireActions();
        if(d.id!=null)outstanding.add(d.id);
        while(outstanding.size>2000)outstanding.delete(outstanding.values().next().value);
        if(physical(d.op)) {stopped=false;if(d.id!=null)pending.add(d.id);}
        return face.consume(type,d);
      }
      pending.delete(d.id);
      outstanding.delete(d.id);
      // Native Stop clears the mission through the custody projection once
      // Paper confirms it. Trace and control results can arrive before that.
      if(d.op==='mc.stop' && workingMission(view))return face.snapshot();
      if(d.op==='mc.stop' && d.status==='done') {
        retireActions();
        for(const job of jobs.values())job.terminal=true;
        if(activeTask!=null)retiredTasks.add(activeTask);
        while(retiredTasks.size>2000)retiredTasks.delete(retiredTasks.values().next().value);
        stopped=true;activeTask=undefined;activeJob=undefined;return face.consume(type,d);
      }
      if(stopped)return face.snapshot();
      if(d.source==='controller' && d.job_id) {
        const previous=jobs.get(d.job_id);
        if(previous?.terminal)return face.snapshot();
        const ended=terminal.has(d.status) || failures.has(d.status);
        if(!previous) {
          jobs.set(d.job_id,{terminal:ended,placed:buildOps.has(normalizedOp(d.op))?d.progress?.placed:undefined});
          while(jobs.size>500)jobs.delete(jobs.keys().next().value);
          // A newly seen status poll of an old job cannot displace newer work.
          if(!activeJob || !d.op?.endsWith('_status')) {
            activeJob=d.job_id;
            if(!activeTask)face.consume('objective',{id:`job:${d.job_id}`});
          }
        } else jobs.set(d.job_id,{terminal:ended,placed:buildOps.has(normalizedOp(d.op))?d.progress?.placed:undefined});
        if(activeJob!==d.job_id)return face.snapshot();
        if(ended) {
          activeJob=undefined;
          if(!activeTask)return face.consume('loop.activity',{status:d.status,placed:buildOps.has(normalizedOp(d.op))?d.progress?.placed:undefined});
        }
      }
      return reconcileIdle(face.consume(type,d));
    }
    if(type==='controller.job.ended') {
      if(d.job_id!==activeJob || jobs.get(d.job_id)?.terminal || stopped)return face.snapshot();
      const placed=jobs.get(d.job_id)?.placed;
      jobs.set(d.job_id,{terminal:true});activeJob=undefined;
      return activeTask?face.snapshot():face.consume('loop.activity',{status:d.status,placed});
    }
    if(['intent.report','loop.activity','tick','voice'].includes(type))return face.consume(type,d);
    return face.snapshot();
  }};
}
