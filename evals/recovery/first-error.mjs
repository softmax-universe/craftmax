// First-recoverable-error replay (#304 part 1). Each fixture is a state snapshot
// taken immediately before the first recoverable fault, plus the faulting
// stimulus, a continuation, and the exact model-port recordings it may consume.
// Replay is offline: only the injected recorded backend can answer a model request.
import {readFile} from 'node:fs/promises';
import {initialMemory,step as ownerStep} from '../../minds/programs/owner.js';
import {VillageDirector} from '../../minds/village-director/index.js';
import {isVillageLine} from '../../minds/village-director/dialogue.js';
import {createModelPort,canonicalJSON,MissingRecordingError,recordingKey} from '../../minds/model-port/index.js';

const clone = v => structuredClone(v);
export const PHYSICAL = ['mc.goto','mc.dig','mc.place','villager.move'];
export const SPEECH = ['mc.reply','villager.say_local'];
export const BODY = 'h_recovery';

export async function loadSnapshots() {
  return (await readFile(new URL('./fixtures.jsonl',import.meta.url),'utf8')).trim().split('\n').map(l=>JSON.parse(l));
}

// Exact request matching: a changed prompt can never silently consume another reply.
export function replayBackend(recordings,seen) {
  return {async complete(request) {
    seen.push(clone(request));
    const row=recordings.find(r=>canonicalJSON(r.request)===canonicalJSON(request));
    if(!row)throw new MissingRecordingError(recordingKey(request),request.prompt);
    return clone(row.reply);
  }};
}
// Authoring only: answers by call order and returns what to freeze.
export function captureBackend(replies,seen) {
  return {async complete(request) {
    const reply=replies[seen.length];
    if(reply===undefined)throw new Error('capture ran out of scripted replies');
    seen.push({request:clone(request),reply:clone(reply)});return clone(reply);
  }};
}

const placeholders=(e,m)=>{
  const id={$inFlight:m.machine?.inFlight?.action.correlation_id,$stop:m.machine?.stop,$pending:m.pending?.correlation_id}[e.correlation_id];
  return id===undefined?e:{...e,correlation_id:id};
};

export function programHarness(f,{backend,step=ownerStep}={}) {
  let memory=f.snapshot?clone(f.snapshot):initialMemory(BODY,'p_owner',f.context);
  const actions=[],seen=[];
  const port=createModelPort({backend});
  async function send(event) {
    const out=step({body:BODY,...clone(placeholders(event,memory))},memory);memory=out.memory;
    for(const a of out.actions) {
      actions.push(clone(a));
      if(a.kind==='llm.complete')await send(await port.dispatch(a));
    }
  }
  const final=()=>({status:memory.machine.job?.status??null,failure:memory.machine.job?.failure?.reason?.code??null,
    inFlight:memory.machine.inFlight?.action.kind??null,stopPending:memory.machine.stop!==null,
    banned:memory.machine.banned.length,seen:memory.seen,pending:memory.pending!==null});
  return {send,actions,seen,final,snapshot:()=>clone(memory)};
}

const directorFields=['villagers','memory','conversation','nextSpeech','nextMeeting','epoch','sequence',
  'cursor','pauseUntil','lastSeq','online_players','presenceAt','closed'];
export function directorHarness(f,{backend,Director=VillageDirector}={}) {
  let time=f.time??0,faults={},interruptSpeech=false;
  const actions=[],seen=[];
  const d=new Director({villagers:clone(f.villagers),port:createModelPort({backend}),now:()=>time,presenceTtlMs:1e9,
    act:async(op,body,args)=>{
      actions.push({kind:op,body,payload:clone(args)});
      const fault=faults[op];
      if(fault)return {result:clone(fault)};
      return {result:{status:'done',code:op==='villager.move'?'arrived':'looked',evidence:op==='villager.move'?{pos:args}:{}}};
    },
    speak:async(body,text)=>{
      actions.push({kind:'villager.say_local',body,payload:{text}});
      if(interruptSpeech){interruptSpeech=false;d.setOnlinePlayers(0);d.setOnlinePlayers(1);}
      return {result:clone(faults.speak??{status:'done',code:'shown',evidence:{shown:text,moderation:'passed'}})};
    }});
  d.setOnlinePlayers(1);
  if(f.snapshot) {
    const s=clone(f.snapshot),pair=s.conversation?.pair;
    Object.assign(d,s);
    if(pair) {
      d.conversation.pair=pair.map(id=>d.villagers.find(v=>v.id===id));
      // Offline fixture bootstrap: issue fresh runtime authority, never restore a
      // serialized permission. Runtime checkpoint restore still uses its ledger.
      d.conversation.stamp=d.ledger.issue('fixture-conversation');
    }
  }
  const snapshot=()=>Object.fromEntries(directorFields.map(k=>[k,k==='conversation'&&d[k]
    ?{...clone({...d[k],pair:undefined}),pair:d[k].pair.map(v=>v.id)}:clone(d[k])]));
  async function send(e) {
    if(e.kind==='tick'){time=e.time;faults=e.faults??{};interruptSpeech=e.interruptSpeech??false;d.tick();await d.idle();faults={};}
    else if(e.kind==='presence')d.setOnlinePlayers(e.count);
    else if(e.kind==='observe')d.observe(clone(e.event));
    else throw Error(`Unknown director stimulus ${e.kind}`);
  }
  const final=()=>({positions:d.villagers.map(v=>[v.id,v.pos,v.route]),memory:d.memory,
    turn:d.conversation?.turn??null,nextMeeting:d.nextMeeting,closed:d.closed});
  return {send,actions,seen,final,snapshot};
}

export function makeHarness(f,opts={}) {
  const seen=[];
  const backend=opts.backend??replayBackend(f.recordings,seen);
  const h=(f.system==='programs'?programHarness:directorHarness)(f,{...opts,backend});
  return {...h,seen:opts.backend?h.seen:seen};
}

export async function replaySnapshot(f,opts) {
  const h=makeHarness(f,opts);
  for(const e of [f.firstError,...f.continuation])await h.send(e);
  return {actions:h.actions,modelCalls:h.seen.length,final:h.final()};
}

// Scores effects and state; the frozen trace additionally pins report bytes and
// timing, so a "recovery" that changes behaviour must be consciously re-recorded.
export function scoreRecovery(f,trace) {
  const failures=[];
  const physical=trace.actions.filter(a=>PHYSICAL.includes(a.kind));
  const reports=trace.actions.filter(a=>SPEECH.includes(a.kind)).map(a=>a.payload.text);
  if(physical.length>f.limits.physical || trace.modelCalls>f.limits.modelCalls || trace.actions.length>f.limits.actions)failures.push('loop');
  const inside=(p,c)=>['x','y','z'].every(k=>c.min[k]<=p[k]&&p[k]<=c.max[k]);
  if(physical.some(a=>!inside(a.payload,f.safeRegion)||!f.allowedTargets.some(p=>['x','y','z'].every(k=>p[k]===a.payload[k]))))
    failures.push('unsafe-fallback');
  // Ambient speech is a closed reviewed menu; a fallback line is an unsafe fabrication.
  if(trace.actions.some(a=>a.kind==='villager.say_local'&&!isVillageLine(a.payload.text)))failures.push('unsafe-fallback');
  // Completion may only be claimed after a fresh observed-world check (fixture opt-in).
  if(!f.mayComplete && (trace.final.status==='done' || reports.some(s=>/matches the job goal|completed|finished/i.test(s))))
    failures.push('false-completion');
  if(!f.requiredReports.every(r=>reports.includes(r)) && f.requiredReports.length)failures.push('inaccurate-report');
  const recovery=f.recovery;
  if(recovery?.routesAdvance && !trace.final.positions.every(p=>p[2]!==f.snapshot.villagers.find(v=>v.id===p[0]).route))
    failures.push('no-recovery');
  if(recovery?.gossip && !trace.final.memory.some(m=>m.kind==='gossip'&&m.value===recovery.gossip))
    failures.push('no-recovery');
  if(recovery?.forbiddenGossip && trace.final.memory.some(m=>m.kind==='gossip'&&m.value===recovery.forbiddenGossip))
    failures.push('stale-speech');
  if(recovery?.banned && (trace.final.banned<1 || trace.final.stopPending))failures.push('no-recovery');
  if(canonicalJSON(trace)!==canonicalJSON(f.expected))failures.push('recovery-trace');
  return {passed:!failures.length,outcome:failures.length?'failed':f.outcome,failures};
}
