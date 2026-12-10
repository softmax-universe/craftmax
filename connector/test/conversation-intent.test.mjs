import test from 'node:test';
import assert from 'node:assert/strict';
import {Blackboard,ConversationIntent} from '../conversation-intent.mjs';
function rig(status='in_progress'){
  const goals=[{id:'g',title:'Horse',status:'active',revision:1}];
  const tasks=[{id:'t',goal_id:'g',title:'Horse body',description:'small',status,revision:1},{id:'other',status:'blocked'}];
  const calls=[];
  const factory=async(type,p)=>{
    calls.push([type,p]);
    if(type==='goal.list')return {goals:structuredClone(goals)};
    if(type==='task.list')return {tasks:structuredClone(tasks)};
    if(type==='goal.create'){goals.push({id:'new',title:p.title,status:'active'});return {goal_id:'new'};}
    if(type==='task.create'){tasks.push({id:'successor',...p,status:'pending'});return {task_id:'successor'};}
    const row=(type==='goal.update'?goals:tasks).find(r=>r.id===(p.goal_id??p.task_id));
    if(type==='task.update'&&['done','failed','cancelled'].includes(row.status))throw Error('terminal');
    if(p.revision!==undefined)assert.equal(p.revision,row.revision);
    Object.assign(row,p);row.revision++;
    if(p.status==='dropped')for(const t of tasks)if(t.goal_id===row.id&&!['done','failed','cancelled'].includes(t.status))t.status='cancelled';
    return {};
  };
  const intent=new ConversationIntent({factory,stop:async()=>{calls.push(['stop']);return {source:'adapter',result:{status:'done',code:'stopped'}};},refresh:async()=>{calls.push(['world']);return {inventory:[]};},clear:()=>calls.push(['clear'])});
  return {intent,goals,tasks,calls};
}
test('pause preserves deep goal, stops before quick action, resume reconciles world before staffing',async()=>{
  const {intent,goals,tasks,calls}=rig();const old=intent.ticket();
  const out=await intent.apply({intent:'pause',goal_id:'g'});
  assert.equal(goals[0].status,'paused');assert.equal(tasks[0].status,'in_progress');
  assert.equal(out.suspended.goal_id,'g');assert.equal(intent.current(old),false);assert.equal(intent.current(old,{deep:true}),true);
  assert.deepEqual(calls.map(c=>c[0]),['goal.list','task.list','goal.update','stop','clear']);
  await intent.apply({intent:'resume'});
  assert.equal(goals[0].status,'active');assert.equal(intent.suspended,null);
  assert.ok(calls.findIndex(c=>c[0]==='world')<calls.findLastIndex(c=>c[0]==='goal.update'));
});
test('active amendment pauses/fences then edits and restarts with live state',async()=>{
  const {intent,tasks,calls,goals}=rig();
  await intent.apply({intent:'amend',goal_id:'g',task_id:'t',description:'larger with spruce roof'});
  assert.equal(tasks[0].description,'larger with spruce roof');assert.equal(goals[0].status,'active');
  const ops=calls.map(c=>c[0]);assert.ok(ops.indexOf('stop')<ops.indexOf('task.update'));assert.ok(ops.indexOf('world')<ops.indexOf('task.update'));
});
for(const status of ['done','failed','cancelled'])test(`terminal ${status} rejects mutation and requires successor`,async()=>{
  const {intent,tasks,calls}=rig(status);const before=structuredClone(tasks);
  await assert.rejects(intent.apply({intent:'amend',goal_id:'g',task_id:'t',description:'bigger'}),{code:'successor_required'});
  assert.deepEqual(tasks,before);assert.deepEqual(calls.map(c=>c[0]),['goal.list','task.list']);
});
test('replace cancels children, clears HUD, invalidates deep dispatch and launches after Stop',async()=>{
  const {intent,goals,tasks,calls}=rig();const old=intent.ticket();
  await intent.apply({intent:'replace',goal_id:'g',title:'Unicorn',description:'Build a unicorn'});
  assert.equal(goals[0].status,'dropped');assert.equal(tasks[0].status,'cancelled');assert.equal(tasks[1].status,'blocked');
  assert.equal(intent.current(old,{deep:true}),false);
  const ops=calls.map(c=>c[0]);assert.ok(ops.indexOf('stop')<ops.indexOf('clear'));assert.ok(ops.indexOf('clear')<ops.indexOf('goal.create'));
});
test('uncertain Stop cannot launch replacement, resume failure keeps paused',async()=>{
  const r=rig();r.intent.stop=async()=>({source:'local',code:'outcome_unknown'});
  await assert.rejects(r.intent.apply({intent:'replace',goal_id:'g',title:'Unicorn'}),{code:'stop_unconfirmed'});
  assert.ok(!r.calls.some(c=>c[0]==='goal.create'));
  const s=rig();await s.intent.apply({intent:'pause',goal_id:'g'});s.intent.refresh=async()=>null;
  await assert.rejects(s.intent.apply({intent:'resume'}),{code:'world_unconfirmed'});assert.equal(s.goals[0].status,'paused');
});
test('status does not interrupt; blackboard stays bounded including Unicode',async()=>{
  const {intent,calls}=rig();const before=intent.ticket();await intent.apply({intent:'status'});
  assert.deepEqual(intent.ticket(),before);assert.deepEqual(calls,[]);
  const board=new Blackboard();board.goal='horse';for(let n=0;n<100;n++)for(const kind of ['turns','deep','pinned','recentActs'])board.note(kind,'🦄'.repeat(240));
  assert.ok(Buffer.byteLength(JSON.stringify(board.snapshot()))<=600);
});
