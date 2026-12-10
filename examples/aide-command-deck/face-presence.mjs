// Pure observation reducer. No runtime, transport, model, timers or world authority.
// Embeddings admit/fence events first and supply a monotonic millisecond clock.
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
const terminal = new Set(['done','completed','failed','cancelled','canceled','rejected','ended']);

export function createFacePresence({now=()=>0, milestoneIntervalMs=1500}={}) {
  let state={mood:'idle',label:'',detail:'',milestoneText:null};
  let phase='idle', recovering=false, doneUntil=null, lastMilestone=-Infinity, placed=0, mission;
  const settled=new Set();
  const transition=(next,mood,label,detail='',at=now())=>{
    const changed=phase!==next;
    const milestone=changed && !['idle','listening','planning'].includes(next) &&
      (['snag','done'].includes(next) || at-lastMilestone>=milestoneIntervalMs);
    phase=next;
    state={mood,label:bounded(label),detail:bounded(detail,240),milestoneText:milestone?bounded(label):null};
    if(milestone)lastMilestone=at;
    return {...state};
  };
  const reset=id=>{mission=id;placed=0;recovering=false;doneUntil=null;settled.clear();};
  const plan=at=>transition(recovering?'revising':'planning',recovering?'revising':'thinking',recovering?'Revising plan…':'Planning layout…','',at);
  const snag=(detail,at)=>{recovering=true;doneUntil=null;return transition('snag','snag','Hit a snag — adapting…',detail,at);};
  const done=at=>{if(phase==='done' || doneUntil!==null)return {...state,milestoneText:null};doneUntil=at+3000;recovering=false;return transition('done','done',`Done! (${placed} blocks placed)`,'',at);};
  const action=(data,at)=>{
    const op=data.op, args=data.args ?? {}, p=data.progress ?? {};
    const n=count(p.removed ?? p.placed ?? p.cells_done ?? data.changed ?? p.done ?? p.total ?? args.count);
    const suffix=n===null?'…':` · ${n} blocks`;
    if(clearOps.has(op))return transition('clearing','working',`Clearing site${suffix}`,'',at);
    if(getOps.has(op))return transition('getting','working',`Getting ${material(args.item ?? args.block)}…`,'',at);
    if(buildOps.has(op))return transition('building','working',`Building (${material(args.block)})${suffix}`,'',at);
    // Queries and internal bookkeeping must not replace useful physical activity.
    if(op==='mc.goto' || op==='mc.follow')return transition('moving','working',op==='mc.follow'?'Following you…':'Moving to the worksite…','',at);
    return {...state,milestoneText:null};
  };
  function consume(type,data={},at=now()) {
    state={...state,milestoneText:null};
    if(type==='reset'){reset(undefined);return transition('idle','idle','','',at);}
    if(type==='voice') {
      if(data.state==='clear')return {...state}; // HUD overlay owns voice lifetime.
      return {mood:'listening',label:bounded(clean(data.text)?`Listening: ${clean(data.text)}`:'Listening…'),detail:'',milestoneText:null};
    }
    if(type==='intent.report') {
      if(!data || typeof data.mission!=='string' || !data.progress)return {...state};
      if(data.mission!==mission)reset(data.mission);
      if(failures.has(data.status))return snag(data.question,at);
      if(data.status==='done') {
        if(/blocks? placed/i.test(data.progress.unit) && count(data.progress.done)!==null)placed=data.progress.done;
        return done(at);
      }
      if(doneUntil!==null)return {...state};
      const p=clean(data.progress.phase).toLowerCase();
      if(['planning','condition','thinking','revising'].includes(p))return plan(at);
      if(['clearing','building','getting'].includes(p)) {
        const n=count(data.progress.done), suffix=n===null?'…':` · ${n} blocks`;
        return transition(p,'working',p==='clearing'?`Clearing site${suffix}`:p==='building'?`Building${suffix}`:'Getting materials…','',at);
      }
      return transition('working','working','Working on your plan…','',at);
    }
    if(type==='loop.activity') {
      if(failures.has(data.status) || failures.has(data.phase))return snag(data.detail,at);
      if(data.status==='done')return done(at);
      if(data.status==='cancelled' || data.phase==='idle'){doneUntil=null;return transition('idle','idle','','',at);}
      if(doneUntil!==null)return {...state};
      if(['condition','planning','thinking','revising','work','verify'].includes(data.phase))return plan(at);
    }
    if(type==='action.start'){doneUntil=null;return action(data,at);}
    if(type==='action.result') {
      // Connector IDs are unique in a fenced source lifetime. Never count the
      // same receipt again or let a duplicate refusal overwrite revision.
      const key=data.id;
      if(key!=null && settled.has(key))return {...state};
      if(['done','cancelled',...failures].includes(data.status) && key!=null) {
        settled.add(key);if(settled.size>2000)settled.delete(settled.values().next().value);
      }
      if(buildOps.has(data.op) && data.source==='adapter' && count(data.changed)!==null)placed+=data.changed;
      if(failures.has(data.status))return snag(data.note,at);
      if(data.status==='cancelled')return transition('idle','idle','','',at);
      // A successful block action is not a completed mission.
      if(doneUntil===null)return action(data,at);
    }
    if(type==='tick' && doneUntil!==null && at>=doneUntil) {
      doneUntil=null;return transition('idle','idle','','',at);
    }
    return {...state};
  }
  return Object.freeze({consume,snapshot:()=>({...state,milestoneText:null})});
}

// Runtime-specific observations become neutral loop/action events at this edge.
// Only transitions, not repeated polling snapshots, announce planning/completion.
export function createFaceObserver({now=()=>0}={}) {
  const face=createFacePresence({now});let slowBusy=false, taskStamps=new Map(), activeTask;
  return {snapshot:face.snapshot,consume(type,d={},view={}) {
    if(type==='state.update' && d.status?.connected===false)return face.consume('reset');
    if(type==='state.update' && typeof d.status?.busy==='boolean') {
      const started=d.status.busy && !slowBusy;slowBusy=d.status.busy;
      if(started)return face.consume('loop.activity',{phase:'thinking'});
    }
    if(type==='task.update') {
      const tasks=(d.tasks ?? []).filter(t=>!t.housekeeping && t.kind!=='housekeeping' && t.type!=='housekeeping' &&
        !/shared\/(?:general|coworlds\/[\w-]+)\/apps\/[^\s]+\.md\b/i.test(t.description ?? ''));
      const task=tasks.find(t=>!terminal.has(t.status ?? t.state) && t.loop?.phase!=='ended') ?? tasks.find(t=>t.id===activeTask);
      const stamp=t=>JSON.stringify([t.status ?? t.state,t.loop?.phase]);
      const changed=task && taskStamps.get(task.id)!==stamp(task);
      taskStamps=new Map(tasks.map(t=>[t.id,stamp(t)]));
      if(changed) {
        const status=task.status ?? task.state;
        if(!activeTask && terminal.has(status))return face.snapshot(); // No completion from history hydration.
        activeTask=task.id;
        return face.consume('loop.activity',{status:status==='completed'?'done':status,phase:task.loop?.phase ?? 'thinking'});
      }
    }
    if(type==='action.start' || type==='action.result') {
      const selected=view.status?.body?.body ?? view.status?.body;
      if(d.body!=null && selected!=null && d.body!==selected)return face.snapshot();
      return face.consume(type,d);
    }
    if(type==='intent.report' || type==='loop.activity' || type==='tick')return face.consume(type,d);
    return face.snapshot();
  }};
}
