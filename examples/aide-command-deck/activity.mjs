// Bounded public activity; inner tools use a strict schema, never raw prompts/results.
import {actionOutcome} from './outcome.mjs';
export const activityText = (value, limit=240) => typeof value === 'string' ? value.replace(/\s+/g,' ').trim().slice(0,limit) : '';
const timestamp = value => {
  if(value == null)return null;
  const date=new Date(value);return Number.isFinite(date.getTime())?date.toISOString():null;
};
export function emptyActivity(phase, started_at=null) {
  return {phase:activityText(phase,32)||'unknown',started_at:timestamp(started_at),last_event_at:null,
    last_tool:null,last_thought:null,activity_tail:[],counts:{succeeded:0,failed:0,pending:0,scope:'recorded window'}};
}
export function appendActivity(activity, event) {
  activity.activity_tail=[...activity.activity_tail,event].slice(-8);
  activity.last_event_at=event.at ?? activity.last_event_at;
  if(event.tool)activity.last_tool=event.tool;
  if(event.kind==='summary')activity.last_thought=event.summary;
  return activity;
}
export function builderActivity(records, {phase,started_at,truncated=false,publisher='unknown'}={}) {
  const activity=emptyActivity(phase,started_at), calls=new Map();
  activity.truncated=truncated;
  if(truncated)activity.counts.scope='partial recorded window (transcript truncated)';
  for(const {session,record} of records) {
    const message=record?.message, at=timestamp(record?.timestamp);
    if(message?.role==='assistant')for(const part of Array.isArray(message.content)?message.content:[]) {
      if(part.type==='text') {
        const summary=activityText(part.text);if(summary)appendActivity(activity,{kind:'summary',at,summary});
      }
      if(part.type==='toolCall' && typeof part.name==='string') {
        const tool=activityText(part.name,80), event={kind:'tool',at,tool,status:'pending'};
        if(typeof part.id==='string')calls.set(session+'\0'+part.id,event);
        appendActivity(activity,event);
      }
    }
    if(message?.role==='toolResult' && typeof message.toolCallId==='string') {
      const key=session+'\0'+message.toolCallId, call=calls.get(key);
      if(!call || call.status==='pending') {
        const status=message.isError===true?'failed':'succeeded';
        const tool=call?.tool ?? (activityText(message.toolName,80) || 'unknown tool');
        calls.set(key,{tool,status});
        activity.counts[status]++;
        // Results remain observable even if their start is outside the byte window.
        appendActivity(activity,{kind:'result',at,tool,status});
      }
    }
  }
  activity.counts.pending=[...calls.values()].filter(call=>call.status==='pending').length;
  activity.tool_activity=correlateToolActivity(records,{publisher});
  return activity;
}
// Pure FD-2 API for FD-5: correlateToolActivity(transcripts), correlateBusActivity
// (Sidecar events or Controller observations), attributePublisher, classifyStreamItem.
// Every returned worker window is <=64 entries. Inputs are never mutated.
const object = value => value && typeof value==='object' && !Array.isArray(value);
const credential = /(?:^sk-|ghp_|gho_|github_pat_|AIza|bearer|password|secret|api[_-]?key)/i;
const token = value => typeof value==='string' && /^[\w.:/-]{1,120}$/.test(value) &&
  !credential.test(value) ? value : null;
// Provider call IDs are opaque protocol keys, not operation/argument names.
// In particular Responses call IDs may include a pipe-separated item ID.
// Protocol IDs are opaque strings; retain wire-valid punctuation and Unicode.
// Reject controls and credential prefixes, not substrings of random provider IDs.
const identifier = value => typeof value==='string' && value.length>0 && value.length<=512 &&
  !/[\u0000-\u001f\u007f-\u009f]/u.test(value) &&
  !/^(?:sk-|ghp_|gho_|github_pat_|AIza|bearer[ :]|password[=:]|secret[=:]|api[_-]?key[=:])/i.test(value) ? value : null;
const numericArgs=new Set(['x','y','z','x2','y2','z2','count','dist','seconds','radius','r','limit','floor','floor_y','slot','from_slot','to_slot']);
const namedArgs=new Set(['block','item','expectedBlock','what','player','job_id','task_id','goal_id','direction','face','shape']);
function publicArgs(value) {
  const args={};
  if(!object(value))return args;
  for(const [key,v] of Object.entries(value)) {
    if(numericArgs.has(key) && typeof v==='number' && Number.isFinite(v))args[key]=v;
    else if(namedArgs.has(key) && token(v))args[key]=token(v);
    else if(['min','max','size'].includes(key) && object(v)) {
      const xyz={};
      for(const axis of ['x','y','z'])if(typeof v[axis]==='number' && Number.isFinite(v[axis]))xyz[axis]=v[axis];
      if(Object.keys(xyz).length)args[key]=xyz;
    } else if(key==='blocks' && Array.isArray(v))args.blocks=v.slice(0,64).filter(v=>token(v));
  }
  return args;
}
export function attributePublisher(publisher) {
  if(publisher==='speaker')return {publisher,worker:'speaker',task_id:null,origin:'speaker'};
  if(publisher==='deck')return {publisher,worker:'deck',task_id:null,origin:'deck'};
  if(publisher==='adapter')return {publisher,worker:'adapter',task_id:null,origin:'adapter'};
  const task=typeof publisher==='string' && /^factory\/builder\/([\w-]{1,120})$/.exec(publisher);
  if(task)return {publisher,worker:publisher,task_id:task[1],origin:'builder'};
  return {publisher:token(publisher),worker:'unknown',task_id:null,origin:'unknown'};
}
const readOps=new Set(['mc.query','mc.recipe','mc.bodies','mc.build_status','mc.clear_status','mc.grounding','mc.events','mc.state']);
export function classifyStreamItem(item) {
  const type=item?.type ?? item?.kind;
  if(['chat','chat.message','user','assistant','cogent','shown','delegation'].includes(type))return 'chat';
  if(type==='hud' || type==='hud.update' || type==='presence.update' && item.data?.milestoneText)return 'hud';
  const op=item?.op ?? item?.data?.op;
  if(typeof op==='string' && op.startsWith('mc.') && !readOps.has(op))return 'op';
  return 'tool';
}
function requestFields(params) {
  const envelope=object(params.args)?params.args:{};
  const name=params.op ?? params.actuator ?? params.sensor;
  const op=token(name)?.replace(/^mc_/, 'mc.') ?? null;
  return {op,body:token(params.body ?? envelope.body),args:publicArgs(envelope.args ?? envelope)};
}
// Unwrap only known protocol wrappers; arbitrary content/evidence is never searched.
function receiptFields(value) {
  const outcome=actionOutcome(value), result={status:token(outcome.status) ?? 'unknown',
    code:Number.isSafeInteger(outcome.code)?outcome.code:token(outcome.code)};
  for(let depth=0;depth<8 && object(value);depth++) {
    if(value.error)break;
    if(value.source) {
      if(value.source==='adapter') {
        // The shared legacy reducer lacks the adapter's terminal timeout status.
        if(value.result?.status==='timed_out')result.status='timed_out';
        for(const [key,field] of [['changed_count','changed'],['skipped_count','skipped']]) {
          const cells=value.result?.evidence?.[field];
          if(Array.isArray(cells))result[key]=cells.length;
        }
      }
      break;
    }
    value=value.result ?? value.value;
  }
  return result;
}
const latency=(start,end)=>{
  const a=Date.parse(start),b=Date.parse(end);return Number.isFinite(a) && Number.isFinite(b) && b>=a?b-a:null;
};
function bounded(entries) {
  const workers=new Map();
  for(const entry of entries) {
    const rows=workers.get(entry.worker) ?? [];rows.push(entry);
    if(rows.length>64)rows.shift();workers.set(entry.worker,rows);
  }
  const retained=new Set([...workers.values()].flat());return entries.filter(e=>retained.has(e));
}
function parsedResult(message) {
  for(const part of Array.isArray(message.content)?message.content:[]) {
    if(part.type!=='text' || typeof part.text!=='string' || part.text.length>32768)continue;
    try {const value=JSON.parse(part.text);if(object(value))return value;}catch { /* not a structured receipt */ }
  }
  return null;
}
export function correlateToolActivity(records, {publisher='unknown'}={}) {
  const entries=[],calls=new Map();
  for(const {session,record} of records) {
    const m=record?.message,at=timestamp(record?.timestamp);
    if(m?.role==='assistant')for(const part of Array.isArray(m.content)?m.content:[]) {
      if(part.type!=='toolCall' || !['aide_act','aide_pull'].includes(part.name))continue;
      const id=identifier(part.id);if(!id)continue;
      const key=String(session)+'\0'+id;if(calls.has(key))continue;
      const entry={...attributePublisher(publisher),tool:part.name,id,correlation_id:id,at,
        ...requestFields(object(part.arguments)?part.arguments:{}),status:'pending',code:null,latency_ms:null};
      entry.kind=classifyStreamItem(entry);calls.set(key,entry);entries.push(entry);
    }
    if(m?.role==='toolResult' && typeof m.toolCallId==='string') {
      const entry=calls.get(String(session)+'\0'+m.toolCallId);if(!entry || entry.result_at)continue;
      const value=parsedResult(m);
      Object.assign(entry,receiptFields(value),{result_at:at,latency_ms:latency(entry.at,at)});
      if(m.isError===true)entry.status='failed';
      entry.correlation_id=identifier(value?.request_id) ?? entry.correlation_id;
    }
  }
  return bounded(entries);
}
export function correlateBusActivity(items) {
  const entries=[],calls=new Map(),seen=new Set();
  for(const item of items) {
    const wrapped=item.type==='bus'?item.data:item;
    const event=wrapped?.event;
    if(event) {
      if(seen.has(event.id))continue;
      if(event.id!=null)seen.add(event.id);
      const p=event.params ?? {},at=timestamp(item.time ?? event.at ?? event.timestamp);
      if(['act','pull','craftmax.act'].includes(event.type)) {
        const id=identifier(p.request_id ?? event.id);if(!id || calls.has(id))continue;
        const entry={...attributePublisher(wrapped.publisher ?? wrapped.name),id,correlation_id:identifier(p.correlation_id ?? event.correlation_id) ?? id,
          at,...requestFields(p),status:'pending',code:null,latency_ms:null};
        entry.kind=classifyStreamItem(entry);calls.set(id,entry);entries.push(entry);
      } else if(['answered','craftmax.act.result'].includes(event.type)) {
        const entry=calls.get(p.request_id);if(!entry)continue;
        Object.assign(entry,receiptFields(p),{result_at:at,latency_ms:latency(entry.at,at)});
      }
    } else if(['action.start','action.result'].includes(item.type)) {
      const p=item.data ?? {},id=identifier(p.id);if(!id)continue;
      // Sidecar mirrors bus requests into action.* with a numeric `started` stamp.
      // Reuse that causal row, but retain the namespace for independent deck reflexes.
      const busEntry=calls.get(id),derived=Number.isFinite(p.started) && busEntry &&
        busEntry.op===requestFields(p).op && busEntry.body===requestFields(p).body;
      const key=derived?id:'action\0'+id;let entry=calls.get(key);
      if(!entry) {
        // A retained mirror without its bus start has lost publisher custody.
        // Never re-label that background worker as a direct Deck reflex.
        entry={...attributePublisher(p.publisher ?? (Number.isFinite(p.started)?'unknown':'deck')),id,correlation_id:identifier(p.correlation_id) ?? id,
          at:timestamp(item.time),...requestFields(p),status:'admitted',code:null,latency_ms:null};
        entry.kind=classifyStreamItem(entry);calls.set(key,entry);entries.push(entry);
      }
      if(item.type==='action.result')Object.assign(entry,receiptFields(p.receipt),{
        result_at:timestamp(item.time),latency_ms:typeof p.latency_ms==='number' && Number.isFinite(p.latency_ms) && p.latency_ms>=0?p.latency_ms:latency(entry.at,item.time)});
    }
  }
  return bounded(entries);
}
// Speaker currently publishes only tool-start notices, not tool-result receipts.
export function slowActivity(previous, {busy,activity,summary}, now=Date.now()) {
  const live=previous?structuredClone(previous):emptyActivity('work',now);
  live.phase=busy?'work':'ended';live.counts=null;
  const label=activityText(activity), thought=activityText(summary);
  const tool=label.startsWith('Using ')?activityText(label.slice(6),80):null;
  const event=thought?{kind:'summary',summary:thought}:label?{kind:'tool',tool,status:'observed',summary:label}:null;
  if(event)appendActivity(live,{...event,at:timestamp(now)});
  return live;
}
