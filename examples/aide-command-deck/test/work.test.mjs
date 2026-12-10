import test from 'node:test';
import assert from 'node:assert/strict';
import {actionOutcome, unsuccessful} from '../outcome.mjs';
import {projectWork} from '../work.mjs';
import {Sidecar, observeController} from '../sidecar.mjs';

const now = Date.parse('2026-12-10T12:00:00Z');
const receipt = (status='running', extra={}) => ({source:'controller',job_id:'clear-1',status,done:status==='done',total:8,removed:3,skipped:1,pending:4,...extra});
const view = () => ({status:{body:'pip',busy:false,connected:true},state:{body:'pip',data:{task:null}},tasks:[],goals:[],chat:[]});
const action = (status='running', extra={}) => ({op:'mc.clear',body:'pip',time:new Date(now-1000).toISOString(),_event:'action.result',...actionOutcome(receipt(status)),...extra});

test('real start/status wrappers preserve controller statuses and numeric progress', () => {
  for (const status of ['running','done','deadline','failed','cancelled']) {
    for (const wrap of [value=>({result:{result:value}}), value=>({result:{value}})]) {
      const result=actionOutcome(wrap(receipt(status)));
      assert.equal(result.status,status); assert.equal(result.source,'controller'); assert.equal(result.job_id,'clear-1');
      assert.deepEqual(result.progress,{total:8,removed:3,skipped:1,pending:4});
      assert.equal(unsuccessful(status),['deadline','failed','cancelled'].includes(status));
    }
  }
  const build=actionOutcome(receipt('running',{placed:2,removed:undefined,refused:1,pending:-1,cells_done:NaN}));
  assert.deepEqual(build.progress,{total:8,placed:2,skipped:1,refused:1});
});
test('only settled controller completion proves done; original states and stop uncertainty survive', () => {
  for (const patch of [{done:false},{stop_unconfirmed:true}]) assert.notEqual(actionOutcome(receipt('done',patch)).status,'done');
  for (const raw of ['waiting-material','settling','suspended','stopping-material']) {
    const result=actionOutcome(receipt(raw)); assert.equal(result.status,'running'); assert.equal(result.controller_status,raw);
  }
  for (const raw of ['needs-help','owner_stopped','authority_revoked','cleanup_failed']) assert.equal(actionOutcome(receipt(raw)).status,'failed');
  assert.equal(actionOutcome(receipt('timeout')).status,'deadline');
  for (const value of [{status:'done'},{source:'local',result:{status:'done'}},{source:'observation',status:'done'}]) assert.notEqual(actionOutcome(value).status,'done');
});
test('controller progress wins over busy Speaker; Factory running task has priority', () => {
  const v=view();v.status.busy=true;v.status.activity='Using aide_act';v.chat=[{role:'user',text:'Clear the plot'}];
  let result=projectWork(v,[action()],now);
  assert.match(result.task,/Controller · mc.clear · running.*removed 3.*pending 4/);
  assert.match(result.fast,/last reported/); assert.match(result.slow,/Using aide_act/); assert.equal(result.goal,'User intent · Clear the plot');
  v.tasks=[{title:'Queued',status:'pending'},{title:'Factory build',status:'running'}];v.goals=[{title:'Shelter',status:'active'}];
  result=projectWork(v,[action()],now);assert.equal(result.task,'Factory build');assert.equal(result.goal,'Shelter');
});
test('Speaker aide_act and live intent fill mission without fabricating native work; idle clears both', () => {
  const v=view();v.status.busy=true;v.status.activity='Using aide_act';v.chat=[{role:'user',text:'Build a tower'}];
  let result=projectWork(v,[],now);assert.equal(result.task,'Speaker · Using aide_act');assert.match(result.fast,/awaiting aide_act/);assert.match(result.slow,/aide_act/);
  v.status.busy=false;result=projectWork(v,[],now);assert.equal(result.task,'No current task reported');assert.equal(result.goal,'No active goal reported');assert.equal(result.slow,'idle');
});
test('status polls supersede start, stale/disconnected/foreign jobs never masquerade as current', () => {
  const v=view();
  for (const status of ['done','deadline','failed','cancelled']) {
    const result=projectWork(v,[action(),action(status)],now);assert.equal(result.task,'No current task reported');assert.match(result.fast,new RegExp(status));
  }
  const stale=action('running',{time:new Date(now-31000).toISOString()});
  assert.equal(projectWork(v,[stale],now).task,'No current task reported');assert.match(projectWork(v,[stale],now).fast,/stale/);
  assert.equal(projectWork(v,[action('running',{body:'other'})],now).fast,'idle');
  v.status.connected=false;assert.equal(projectWork(v,[action()],now).task,'No current task reported');
});
test('selected mc_state task and pending RPC work project without unrelated helpers', () => {
  const v=view();v.state={bodies:[{body:'pip',data:{task:'native-1'},activity:{operation:'mc.place'}},{body:'other',data:{task:'foreign'}}]};
  assert.equal(projectWork(v,[],now).task,'mc.place');
  v.state.bodies[0].data.task=null;assert.equal(projectWork(v,[],now).task,'No current task reported');
  const pending={body:'pip',op:'mc.dig',_event:'action.start',time:now};assert.equal(projectWork(v,[pending],now).fast,'running mc.dig');
});
test('observer records controller status sensors with body and authoritative outcomes', () => {
  for (const sensor of ['mc_clear_status','mc_build_status']) {
    const sidecar=new Sidecar(), observe=observeController(sidecar);
    observe({kind:'event',name:'Speaker',event:{id:'pull',type:'pull',params:{request_id:'poll',sensor,args:{body:'pip',job_id:'clear-1'}}}});
    observe({kind:'event',name:'Adapter',event:{id:'reply',type:'answered',params:{request_id:'poll',result:{value:receipt('done')}}}});
    const result=sidecar.snapshot().recent_events.find(event=>event.type==='action.result');
    assert.equal(result.data.status,'done');assert.equal(result.data.body,'pip');assert.equal(result.data.progress.removed,3);
  }
});
