import test from 'node:test';
import assert from 'node:assert/strict';
import {actionOutcome, unsuccessful} from '../outcome.mjs';
import {projectWork} from '../work.mjs';
import {Sidecar, observeController} from '../sidecar.mjs';
import {deckControls} from '../controls.mjs';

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
  const v=view();v.status.busy=true;v.status.activity='Using mc.fill_area';v.chat=[{role:'user',text:'Clear the plot'}];
  let result=projectWork(v,[action()],now);
  assert.match(result.task,/Controller · mc.clear · running.*removed 3.*pending 4/);
  assert.match(result.fast,/last reported/); assert.match(result.slow,/Using mc.fill_area/); assert.equal(result.goal,'User intent · Clear the plot');
  v.tasks=[{title:'Queued',status:'pending'},{title:'Factory build',status:'running'}];v.goals=[{title:'Shelter',status:'active'}];
  result=projectWork(v,[action()],now);assert.equal(result.task,'Factory build');assert.equal(result.goal,'Shelter');
});
test('Speaker activity and live intent fill mission without fabricating native work; idle clears both', () => {
  const v=view();v.status.busy=true;v.status.activity='Using mc.fill_area';v.chat=[{role:'user',text:'Build a tower'}];
  let result=projectWork(v,[],now);assert.equal(result.task,'Speaker · Using mc.fill_area');assert.equal(result.fast,'idle');assert.match(result.slow,/mc.fill_area/);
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
  const v=view();v.state={bodies:[{body:'pip',at:now,data:{task:'native-1'},activity:{operation:'mc.place'}},{body:'other',data:{task:'foreign'}}]};
  assert.equal(projectWork(v,[],now).task,'mc.place');
  v.state.bodies[0].data.task=null;assert.equal(projectWork(v,[],now).task,'No current task reported');
  const pending={body:'pip',op:'mc.dig',_event:'action.start',time:now};assert.equal(projectWork(v,[pending],now).fast,'running mc.dig');
  const stop={body:'pip',op:'mc.stop',status:'done',_event:'action.result',time:now};
  assert.equal(projectWork(v,[pending,stop],now).task,'No current task reported');
  assert.equal(projectWork(v,[pending,{...stop,body:'other'}],now).fast,'running mc.dig');
  assert.equal(projectWork(v,[stop,{...pending,time:now+1}],now+1).fast,'running mc.dig');
});
test('newer terminal jobs and confirmed Stop do not resurrect older running jobs', () => {
  const v=view();v.chat=[{role:'user',text:'Clear the plot'}];
  assert.equal(projectWork(v,[action()],now).goal,'User intent · Clear the plot');
  for (const latest of [action('done',{job_id:'build-2',op:'mc.build'}),
    {body:'pip',op:'mc.stop',status:'done',_event:'action.result',time:now}]) {
    const result=projectWork(v,[action(),latest],now);
    assert.equal(result.task,'No current task reported');assert.doesNotMatch(result.fast,/Controller/);
  }
  const newer=action('running',{job_id:'new',time:now});
  assert.match(projectWork(v,[newer,action('done')],now).task,/new/);
});
test('settled jobs and Stop retire cached native work until a newer mc.state arrives', () => {
  for (const terminal of [action('done'),action('deadline'),action('failed'),action('cancelled'),
    {body:'pip',op:'mc.stop',status:'done',time:now-1000,_event:'action.result'}]) {
    const v=view();v.chat=[{role:'user',text:'Old intent'}];
    v.state={body:'pip',at:now-2000,data:{task:'old-native'},activity:{operation:'mc.clear_area'}};
    for (const at of [now,now+31000]) {
      const result=projectWork(v,[terminal],at);
      assert.equal(result.task,'No current task reported');assert.equal(result.goal,'No active goal reported');
      assert.doesNotMatch(result.fast,/mc.clear_area/);
    }
    v.state.at=now;v.state.data.task='new-native';v.state.activity.operation='mc.place';
    assert.equal(projectWork(v,[terminal],now).task,'mc.place');
  }
});
test('terminal controller reports supersede older pending status polls', () => {
  for (const status of ['done','deadline','failed','cancelled']) {
    const pending={body:'pip',op:'mc.clear_status',args:{job_id:'clear-1'},_event:'action.start',time:now-2000};
    const result=projectWork(view(),[pending,action(status)],now);
    assert.equal(result.task,'No current task reported');assert.doesNotMatch(result.fast,/^running /);
    assert.equal(projectWork(view(),[pending,action(status),{...pending,time:now}],now).fast,'running mc.clear_status');
  }
});
test('late controller results begun before confirmed Stop cannot resurrect work', () => {
  const stop={body:'pip',op:'mc.stop',status:'done',_event:'action.result',time:now-500};
  const delayed=action('running',{started:now-1000,time:now});
  assert.equal(projectWork(view(),[delayed,stop],now).task,'No current task reported');
  const fresh=action('running',{started:now-100,time:now});
  assert.match(projectWork(view(),[stop,fresh],now).task,/Controller/);
});

test('terminal job authority survives delayed running responses with distinct request IDs', () => {
  for (const status of ['done','deadline','failed','cancelled']) {
    const settled=action(status,{id:'terminal-poll',started:now-1000,time:now-500});
    const delayed=action('running',{id:'older-poll',started:now-2000,time:now});
    const result=projectWork(view(),[settled,delayed],now);
    assert.equal(result.task,'No current task reported');
    assert.doesNotMatch(result.fast,/Controller/);
    const fresh=action('running',{id:'new-poll',job_id:'new-job',started:now,time:now});
    assert.match(projectWork(view(),[settled,delayed,fresh],now).task,/new-job/);
    assert.match(projectWork(view(),[{...settled,body:'other'},delayed],now).task,/Controller/);
  }
});

test('polling an older job after a newer job begins preserves job order', () => {
  for (const status of ['running','done','deadline','failed','cancelled']) {
    const old = action('running',{job_id:'old',started:now-3000,time:now-3000});
    const newer = action('running',{job_id:'new',op:'mc.build',started:now-2000,time:now-2000});
    const poll = action(status,{job_id:'old',op:'mc.clear_status',started:now-1000,time:now});
    const result = projectWork(view(),[old,newer,poll],now);
    assert.match(result.task,/mc.build · running · new/);
    assert.match(result.fast,/mc.build · running · new/);
  }
});

test('known pre-Stop jobs cannot revive via newly issued polls', () => {
  const old = action('running',{job_id:'old',started:now-3000,time:now-3000});
  const stop = {body:'pip',op:'mc.stop',status:'done',time:now-2000};
  const poll = action('running',{job_id:'old',op:'mc.clear_status',started:now-1000,time:now});
  const result = projectWork(view(),[old,stop,poll],now);
  assert.equal(result.task,'No current task reported');
  assert.doesNotMatch(result.fast,/Controller/);
});

test('Factory loop-only tasks retain priority and unselected native readings confer no work', () => {
  const v=view();v.tasks=[{title:'Loop task',loop:{phase:'running'}}];
  assert.equal(projectWork(v,[action()],now).task,'Loop task');
  assert.equal(projectWork(v,[],now).activeCount,1);
  v.tasks[0].status='done';assert.equal(projectWork(v,[],now).activeCount,0);
  delete v.status.body;v.tasks=[];v.state={bodies:[{body:'foreign',at:now,data:{task:'unselected'}}]};
  assert.equal(projectWork(v,[],now).task,'No current task reported');
  v.status.busy=true;assert.match(projectWork(v,[action()],now,false).task,/unavailable.*stale/);
});

test('native task claims expire and require a valid observation clock', () => {
  for (const at of [undefined,null,NaN,'bad',now+1,now-30000,now-600000]) {
    const v=view();v.state={body:'pip',at,data:{task:'old'},activity:{operation:'mc.clear_area'}};
    const result=projectWork(v,[],now);
    assert.equal(result.task,'No current task reported');assert.equal(result.fast,'idle');
  }
  const v=view();v.state={body:'pip',at:now,data:{task:'live'},activity:{operation:'mc.clear_area'}};
  assert.equal(projectWork(v,[],now).task,'mc.clear_area');
  assert.equal(projectWork(v,[],now+30000).task,'No current task reported');
});
test('direct controls scope both pending and terminal receipts to the pinned helper', async () => {
  const events=[],route={},body='pip',owner='owner';let finish;
  const controls=deckControls({body,owner,sidecar:{emit:(type,data)=>events.push({type,data}),error:assert.fail},
    connector:{routes:new Map([[body,route]]),act:()=>new Promise(resolve=>{finish=resolve;})},
    bridge:{ready:true,epoch:1,bodies:new Map([[body,{owner:{player:owner}}]]),states:new Map()},relay:{}});
  controls.action('mc.stop');
  assert.equal(events[0].data.body,body);
  assert.equal(projectWork(view(),[{...events[0].data,_event:events[0].type,time:now}],now).fast,'running mc.stop');
  finish({source:'adapter',result:{status:'done',code:'stopped'}});await Promise.resolve();
  assert.equal(events[1].data.body,body);assert.equal(events[1].data.status,'done');
});
test('observer preserves helper identity while normalizing flat and nested act arguments', () => {
  for (const args of [{body:'pip',deadline_s:10,wait_for:'done',args:{x:2}}, {body:'pip',deadline_s:10,wait_for:'done',x:2}]) {
    const sidecar=new Sidecar(), observe=observeController(sidecar);
    observe({kind:'event',name:'Speaker',event:{id:'act',type:'act',params:{request_id:'act-1',actuator:'mc_goto',args}}});
    const start=sidecar.snapshot().recent_events.find(event=>event.type==='action.start');
    assert.equal(start.data.body,'pip');assert.deepEqual(start.data.args,{x:2});
  }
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
