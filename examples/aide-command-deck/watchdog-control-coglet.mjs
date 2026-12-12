#!/usr/bin/env node
// A deliberately small registered publisher, not a second Factory or a global stop.
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export class ControlError extends Error {
  constructor(code,message) {super(message);this.code=code;}
}
const refuse = (code,message) => {throw new ControlError(code,message);};

/** `publish` resolves only after the Controller has collected subscriber replies. */
export function controlHandler({token,publish,orchestrator='factory/orchestrator'}) {
  async function publishChecked(type,params,id=randomUUID()) {
    const ack=await publish({type,id,params});
    if(ack?.error) {
      const error=new ControlError(ack.error.data?.code ?? 'unavailable',ack.error.message);
      error.failure=ack.error;throw error;
    }
    return ack;
  }
  async function ask(type,params,id) {
    const ack=await publishChecked(type,params,id);
    if(!object(ack?.result) || !Object.hasOwn(ack.result,orchestrator) || !object(ack.result[orchestrator]))
      refuse('unavailable','Factory orchestrator did not acknowledge watchdog control');
    return ack.result[orchestrator];
  }
  return async (event,publisher) => {
    // Relay/app and other coglet deliveries have a publisher. Only the local host
    // request API omits it, and the per-launch capability is never returned.
    if(publisher !== undefined || !token || event?.params?.token !== token)
      refuse('unsupported','Watchdog control is local to this deck launcher');
    if(event.type !== 'deck.watchdog.pause')refuse('unsupported','Unsupported watchdog control');
    const p=event.params;
    if(!object(p) || !['goal','task'].includes(p.kind) || typeof p.id!=='string' || !p.id ||
      typeof p.thread!=='string' || !p.thread || typeof event.id!=='string' || !event.id ||
      Object.keys(p).some(key=>!['token','kind','id','thread','task_ids','confirm','retiring','verify_only','producer_revisions'].includes(key)) ||
      Object.hasOwn(p,'confirm') && typeof p.confirm!=='boolean' ||
      Object.hasOwn(p,'verify_only') && (p.verify_only!==true || p.confirm!==true) ||
      Object.hasOwn(p,'retiring') && p.retiring!==true ||
      Object.hasOwn(p,'task_ids') && (p.kind!=='goal' || !Array.isArray(p.task_ids) || !p.task_ids.length || p.task_ids.some(t=>typeof t!=='string' || !t)))
      refuse('invalid','Expected one goal/task ID and the pinned conversation thread');
    const revisionScope=p.producer_revisions;
    if(revisionScope!==undefined && (p.confirm===undefined || p.confirm===true && !p.verify_only || !object(revisionScope) ||
      Object.entries(revisionScope).some(([id,revision])=>!(p.task_ids ?? [p.id]).includes(id) ||
        !Number.isSafeInteger(revision) || revision<0)))
      refuse('invalid','Expected revisions for scoped watchdog producers');
    const revisionFor=id=>Object.hasOwn(revisionScope ?? {},id)?revisionScope[id]:undefined;
    const listed=await ask('task.list',{include_finished:true});
    if(!Array.isArray(listed.tasks))refuse('unavailable','Factory did not return task correlation');
    let updates;
    if(p.kind==='task') {
      const task=listed.tasks.find(task=>task.id===p.id);
      if(!task)refuse('not_found','Unknown watchdog task');
      if(task.conversation_id!==p.thread)refuse('out_of_scope','Task does not belong to the pinned deck conversation');
      const terminal=!['pending','in_progress','blocked'].includes(task.status);
      if(terminal && !p.retiring)refuse('conflict','Task is already finished');
      // Factory tasks have no paused status. blocked retires the producer without
      // cancellation/purge, and permits an explicit subsequent user resume.
      updates=terminal?[]:[task];
    } else {
      const goals=await ask('goal.list',{include_finished:true});
      const goal=goals.goals?.find(goal=>goal.id===p.id);
      if(!goal)refuse('not_found','Unknown watchdog goal');
      const scoped=p.task_ids ? new Set(p.task_ids) : null;
      const children=listed.tasks.filter(task=>task.goal_id===p.id && ['pending','in_progress','blocked'].includes(task.status) && (!scoped || scoped.has(task.id)));
      // A stall scoped to already-finished producers has nothing live left to retire;
      // unscoped requests still require at least one correlated child.
      if(!scoped && !children.length || children.some(task=>task.conversation_id!==p.thread))
        refuse('out_of_scope','Goal is not exclusively correlated to the pinned deck conversation');
      if(!['active','paused'].includes(goal.status) && !p.retiring)refuse('conflict','Goal is already finished');
      if(p.retiring && (!scoped || [...scoped].some(id=>!listed.tasks.some(t=>t.id===id && t.goal_id===p.id && t.conversation_id===p.thread))))
        refuse('out_of_scope','Retirement retry lost its pinned task correlation');
      // A goal has no conversation owner. Retire only the validated children,
      // never a global goal pause that could capture newly created foreign work.
      updates=children;
    }
    // Stable identity survives retries, including a lost retirement acknowledgement.
    // The orchestrator's update handler waits for its producer stop fence before
    // replying; neither a changed notification nor a database row is an ack.
    const request_id=`deck-watchdog:${event.id}`;
    // Face learns of detected stalls before a potentially slow retirement fence.
    // Typed retirement delegates the final acknowledgement to the host, which
    // can recheck physical admission custody after this asynchronous read.
    let notificationFailed=false, notificationError;
    if(p.confirm!==true) {
      try {await publishChecked('watchdog.stall',{kind:p.kind,id:p.id,paused:false});}
      catch(error) {notificationFailed=true;notificationError=error;}
    }
    const inTarget=task=>p.kind==='goal' ? task.goal_id===p.id && (!p.task_ids || p.task_ids.includes(task.id)) : task.id===p.id;
    for(const task of p.confirm===true ? [] : updates) {
      if(!Number.isSafeInteger(task.revision) || task.revision<0)refuse('unavailable','Factory did not return a task revision');
      const expected=revisionFor(task.id);
      // Retry the blocked producer's shutdown fence, but never block a resume
      // under a revision outside the original retirement.
      if(expected!==undefined && task.revision!==expected &&
        !(task.status==='blocked' && task.revision===expected+1))continue;
      await ask('task.update',{task_id:task.id,status:'blocked',conversation_id:p.thread,revision:task.revision},`${request_id}:${task.id}:${task.revision}`);
    }
    async function confirmRetired() {
      // A successor can start while a subscriber publication/stop fence awaits.
      // Allow the host to finish draining the old scope after a resume. The
      // superseded result never acknowledges a pause of the current producer.
      const current=await ask('task.list',{include_finished:true});
      if(!Array.isArray(current.tasks))refuse('unavailable','Factory did not return retirement correlation');
      let superseded=false;
      for(const [id,expected] of Object.entries(revisionScope ?? {})) {
        const task=current.tasks.find(task=>task.id===id && inTarget(task) && task.conversation_id===p.thread);
        if(!task || !Number.isSafeInteger(task.revision) || task.revision<expected)
          refuse('conflict','Retirement lost its pinned producer revision');
        if(task.status==='blocked' && task.revision>expected+1 ||
          ['pending','in_progress'].includes(task.status) && task.revision>expected) superseded=true;
      }
      if(current.tasks.some(task=>inTarget(task) && ['pending','in_progress'].includes(task.status) &&
        !(task.revision>revisionFor(task.id))))
        refuse('conflict','Target has an unretired producer; watchdog must revalidate its scope');
      return superseded;
    }
    const superseded=(p.kind==='goal' || p.confirm!==undefined) && await confirmRetired();
    // Preparation authorizes the host to drain scoped jobs even if Face failed.
    // Only the final pause ACK must fail closed on the notification error.
    if(p.confirm===false || p.verify_only)return {ready:true,kind:p.kind,id:p.id,status:'blocked',request_id,
      ...(notificationFailed?{notification_failed:true}:{}),...(superseded?{superseded:true}:{})};
    if(notificationFailed)throw notificationError;
    // Bus subscribers (including Face) receive only an acknowledged retirement.
    await publishChecked('watchdog.stall',{kind:p.kind,id:p.id,paused:true});
    // Final publication is itself an await: do not lose a successor/resume there.
    // This last read is the retirement acknowledgement's linearization point.
    try {await confirmRetired();}
    catch(error) {
      await publishChecked('watchdog.stall',{kind:p.kind,id:p.id,paused:false});
      throw error;
    }
    return {paused:true,kind:p.kind,id:p.id,status:'blocked',request_id};
  };
}

export function serveControl(config=JSON.parse(process.env.AIDE_COGLET_CONFIG ?? '{}')) {
  const waiting=new Map();
  const send=frame=>process.stdout.write(JSON.stringify(frame)+'\n');
  const publish=event=>new Promise((resolve,reject)=>{
    const call_id=randomUUID();waiting.set(call_id,{resolve,reject});send({call_id,event});
  });
  const handle=controlHandler({...config,publish});
  const lines=createInterface({input:process.stdin});
  lines.on('line',line=>{
    let frame;
    try {frame=JSON.parse(line);}catch {return;}
    if(frame.event) {
      void handle(frame.event,frame.publisher).then(result=>send({call_id:frame.call_id,result}),error=>send({call_id:frame.call_id,
        error:error.failure ?? {code:error.code==='invalid'?-32602:-32000,message:error instanceof ControlError?error.message:'Watchdog control failed',data:{code:error.code ?? 'unavailable'}}}));
    } else if(waiting.has(frame.call_id)) {
      waiting.get(frame.call_id).resolve(frame);waiting.delete(frame.call_id);
    }
  });
  lines.on('close',()=>{
    for(const {reject} of waiting.values())reject(new ControlError('unavailable','Controller wire closed before acknowledgement'));
    waiting.clear();
  });
  return lines;
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url)serveControl();
