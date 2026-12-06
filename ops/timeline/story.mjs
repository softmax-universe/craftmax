// Offline reducer story, NOT a Paper/world or live-model execution claim.
import { WireLog } from '../../connector/wire-log.mjs';
import { initialSmallJobsMemory, smallJobsStep } from '../../minds/core/small-jobs.js';
import { journalStep } from './journal.mjs';
import { writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

export function stuckStory(logPath, journalPath) {
  const log = new WireLog(logPath);
  const records=[];
  const body='h_timeline_fixture', owner='p_fixture_owner';
  let memory=initialSmallJobsMemory(body,{owner,ops:['mc.goto','mc.stop','mc.reply'],deadline_s_max:10,claim:[]});
  const receive = (method, args={}) => log.wire({server:'fixture',generation:1,direction:'to_runtime',
    message:{jsonrpc:'2.0',method,params:{body,...args}}});
  const step = (trace,event) => {
    const output=smallJobsStep(event,memory);
    const record=journalStep(trace,event,memory,output,{owner});
    if(record) records.push(record);
    memory=output.memory;
    return output;
  };
  try {
    step(receive('mc.state',{owner:{id:owner,online:true}}),{kind:'mc.state',body,payload:{owner:{online:true}}});
    const trigger=receive('mc.heard',{speaker:owner,text:'come here'});
    const started=step(trigger,{kind:'job.start',body,payload:{id:'fixture-come',kind:'come',params:{}}});
    const decision=log.decision(trigger,{job:'come'});
    log.modelCall(decision,{prompt:'recorded fixture request',reply:'recorded fixture reply'});
    const id=`action-${randomUUID()}`;
    log.wire({server:'fixture',generation:1,direction:'to_adapter',message:{jsonrpc:'2.0',id,method:'mc.goto',params:{body,args:{player:owner,r:2}}}},decision);
    const stuck=receive('mc.stuck',{reason:'no_path'});
    const ended=step(stuck,{kind:'mc.stuck',body,correlation_id:started.actions[0].correlation_id,payload:{reason:'no_path'}});
    const helpDecision=log.decision(stuck,{state:memory.job.status});
    let helpAction=null;
    for (const action of ended.actions) {
      const request=log.wire({server:'fixture',generation:1,direction:'to_adapter',message:{jsonrpc:'2.0',id:`action-${randomUUID()}`,method:action.kind,params:{body,args:action.payload}}},helpDecision);
      const code=action.kind==='mc.stop'?'stopped':'shown';
      log.wire({server:'fixture',generation:1,direction:'to_runtime',message:{jsonrpc:'2.0',id:request.wire_id,result:{status:'done',code}}},request);
      if(action.kind==='mc.reply')helpAction=action;
    }
    // Same reducer event cannot create a second help transition/queue entry.
    step(receive('mc.state'),{kind:'mc.state',body,payload:{owner:{online:true}}});
    if(memory.job.status!=='needs-help' || !helpAction)throw Error('story did not request help');
    writeFileSync(journalPath,records.map(r=>JSON.stringify(r)+'\n').join(''),{flag:'wx',mode:0o600});
    return {body,owner,records,help:helpAction.payload.text};
  } finally {log.close();}
}
