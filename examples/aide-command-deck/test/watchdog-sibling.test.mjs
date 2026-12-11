import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar} from '../sidecar.mjs';
import {startWatchdog} from '../watchdog.mjs';
import {controlHandler} from '../watchdog-control-coglet.mjs';

const receipt=changed=>({source:'adapter',result:{status:'done',evidence:{changed}}});
const task=id=>({id,goal_id:'goal',status:'in_progress',conversation_id:'thread',revision:1});

test('goal stall names only producers whose receipts form the streak',async t=>{
  const sidecar=new Sidecar();sidecar.pinThread('thread');
  const calls=[];
  const w=startWatchdog({sidecar,body:'body',schedule:()=>0,unschedule:()=>{},pause:async p=>{calls.push(p);return {paused:true};}});
  t.after(()=>{w.close();sidecar.close();});
  sidecar.emit('task.update',{tasks:[task('spinner'),task('sibling')],goals:[{id:'goal',status:'active'}]});
  sidecar.emit('action.result',{id:'s0',task_id:'sibling',body:'body',receipt:receipt(1)});
  for(let i=0;i<15;i++)sidecar.emit('action.result',{id:'z'+i,task_id:'spinner',body:'body',receipt:receipt(0)});
  await w.tick();
  assert.deepEqual(calls,[{kind:'goal',id:'goal',task_ids:['spinner']}]);
});

function control(tasks) {
  const updates=[];
  const handle=controlHandler({token:'token',publish:async e=>{
    let answer={};
    if(e.type==='task.list')answer={tasks:tasks.map(x=>({...x}))};
    else if(e.type==='goal.list')answer={goals:[{id:'goal',status:'active'}]};
    else if(e.type==='task.update'){updates.push(e.params.task_id);const x=tasks.find(x=>x.id===e.params.task_id);x.status='blocked';}
    return {result:{'factory/orchestrator':answer}};
  }});
  return {handle,updates,tasks};
}
const request=(task_ids)=>({type:'deck.watchdog.pause',id:'r',params:{kind:'goal',id:'goal',thread:'thread',token:'token',...(task_ids?{task_ids}:{})}});

test('a sibling task without stall evidence keeps running while the stalled one is retired',async()=>{
  const c=control([task('spinner'),task('sibling')]);
  assert.equal((await c.handle(request(['spinner']))).paused,true);
  assert.deepEqual(c.updates,['spinner']);
  assert.equal(c.tasks.find(x=>x.id==='sibling').status,'in_progress');
});

test('a finished stalled producer leaves live siblings untouched; bad task_ids are refused',async()=>{
  const c=control([{...task('old'),status:'done'},task('sibling')]);
  assert.equal((await c.handle(request(['old']))).paused,true);
  assert.deepEqual(c.updates,[]);
  for(const bad of [[],[1],'x'])await assert.rejects(c.handle(request(bad)),e=>e.code==='invalid');
});

test('read-only query refusals are not zero-progress evidence',async t=>{
  const sidecar=new Sidecar();sidecar.pinThread('thread');let pauses=0;
  const w=startWatchdog({sidecar,body:'body',schedule:()=>0,unschedule:()=>{},pause:async()=>{pauses++;return {paused:true};}});
  t.after(()=>{w.close();sidecar.close();});
  sidecar.emit('task.update',{tasks:[task('t')],goals:[]});
  for(let i=0;i<30;i++)sidecar.emit('action.result',{id:'q'+i,task_id:'t',body:'body',op:'mc.query',receipt:{source:'adapter',result:{status:'rejected'}}});
  await w.tick();assert.equal(pauses,0);
});

const rig=async t=>{
  const sidecar=new Sidecar();sidecar.pinThread('thread');const calls=[];let fail=false;
  const w=startWatchdog({sidecar,body:'body',schedule:()=>0,unschedule:()=>{},pause:async p=>{calls.push(p);if(fail)throw Error('stop failed');return {paused:true};}});
  t.after(()=>{w.close();sidecar.close();});
  sidecar.emit('task.update',{tasks:[task('a'),task('b')],goals:[{id:'goal',status:'active'}]});
  const send=(id,task_id,receipt,op)=>sidecar.emit('action.result',{id,task_id,body:'body',op,receipt});
  return {w,calls,send,fail:v=>{fail=v;}};
};
const job=(job_id,status,placed=0)=>({value:{source:'controller',job_id,status,placed}});

test('Stop is limited to the stalled task jobs and includes zero-placement waiting-material builds',async t=>{
  const r=await rig(t);
  r.send('bj','b',job('job-b','running',3),'mc.build_status');
  r.send('a0','a',job('job-a','running'),'mc.build');
  r.send('a1','a',job('job-a','waiting-material'),'mc.build_status');
  r.send('a2','a',job('job-a','settling'),'mc.build_status');
  for(let i=0;i<15;i++)r.send('z'+i,'a',receipt(0));
  await r.w.tick();
  assert.deepEqual(r.calls,[{kind:'goal',id:'goal',task_ids:['a'],jobs:[{controller:'builds',id:'job-a'}]}]);
});

test('sibling progress does not cancel an outstanding retirement retry',async t=>{
  const r=await rig(t);r.fail(true);
  for(let i=0;i<15;i++)r.send('z'+i,'a',receipt(0));
  await r.w.tick();assert.equal(r.calls.length,1);
  r.send('bp','b',receipt(2));
  await r.w.tick();assert.equal(r.calls.length,2);
  assert.deepEqual(r.calls[1].task_ids,['a']);
  r.fail(false);r.send('bp2','b',receipt(2));await r.w.tick();assert.equal(r.calls.length,3);
  await r.w.tick();assert.equal(r.calls.length,3);
});

test('the stalled producer itself recovering still clears the retry',async t=>{
  const r=await rig(t);r.fail(true);
  for(let i=0;i<15;i++)r.send('z'+i,'a',receipt(0));
  await r.w.tick();r.send('ap','a',receipt(1));
  await r.w.tick();assert.equal(r.calls.length,1);
});
