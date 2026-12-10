// Bounded public activity only: never project hidden thinking, prompts, tool args/results.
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
export function builderActivity(records, {phase,started_at,truncated=false}={}) {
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
  return activity;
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
