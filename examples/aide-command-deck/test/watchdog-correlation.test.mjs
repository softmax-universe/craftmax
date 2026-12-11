import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {factoryTask} from '../factory.mjs';
import {Sidecar} from '../sidecar.mjs';
import {startWatchdog} from '../watchdog.mjs';

function setup(t) {
  const root=mkdtempSync(join(tmpdir(),'deck-correlation-'));
  const dir=join(root,'data/factory/orchestrator');mkdirSync(dir,{recursive:true});
  const db=new DatabaseSync(join(dir,'orchestrator.sqlite'));
  db.exec("CREATE TABLE tasks (id TEXT PRIMARY KEY, status TEXT, goal_id TEXT, conversation_id TEXT); CREATE TABLE goals (id TEXT PRIMARY KEY,status TEXT); INSERT INTO goals VALUES ('goal','active')");
  const task=(id,status='in_progress',thread='thread')=>db.prepare('INSERT OR REPLACE INTO tasks VALUES (?,?,?,?)').run(id,status,'goal',thread);
  task('old');
  const sidecar=new Sidecar(32),calls=[];sidecar.pinThread('thread');
  sidecar.emit('task.update',{tasks:[factoryTask(root,'old')],goals:[{id:'goal',status:'active'}]});
  let broken=false;
  const watchdog=startWatchdog({sidecar,body:'helper',resolveTask:id=>{if(broken)throw Error('unavailable');return factoryTask(root,id);},pause:async target=>{calls.push(target);return {paused:true};},schedule:()=>1,unschedule:()=>{}});
  const action=(id,task_id='old',changed=0)=>sidecar.emit('action.result',{id,task_id,body:'helper',receipt:{source:'adapter',result:{status:'done',evidence:{changed}}}});
  t.after(()=>{watchdog.close();db.close();rmSync(root,{recursive:true,force:true});});
  return {sidecar,calls,watchdog,action,task,breakLookup:()=>{broken=true;}};
}

test('successor progress before UI projection resets the old goal zero streak',async t=>{
  const s=setup(t);for(let i=0;i<15;i++)s.action('zero'+i);
  s.task('next');s.action('progress','next',1);
  // The UI projection still contains only old; lookup sees the committed successor.
  assert.deepEqual(s.sidecar.view.tasks.map(t=>t.id),['old']);
  await s.watchdog.tick();assert.deepEqual(s.calls,[]);
  for(let i=0;i<15;i++)s.action('next-zero'+i,'next');
  await s.watchdog.tick();assert.deepEqual(s.calls.map(({task_ids,...c})=>c),[{kind:'goal',id:'goal'}]);
});

test('terminal and UI-evicted jobs still contribute receipts to an active goal',async t=>{
  const s=setup(t);for(let i=0;i<14;i++)s.action('zero'+i);
  s.task('old','done');s.sidecar.emit('task.update',{tasks:[],goals:[{id:'goal',status:'active'}]});
  s.action('last');await s.watchdog.tick();assert.deepEqual(s.calls.map(({task_ids,...c})=>c),[{kind:'goal',id:'goal'}]);
});

test('foreign thread receipts cannot reset or add to a correlated goal window',async t=>{
  const s=setup(t);for(let i=0;i<14;i++)s.action('zero'+i);
  s.task('foreign','in_progress','elsewhere');s.action('foreign-zero','foreign');
  await s.watchdog.tick();assert.deepEqual(s.calls,[]);
  s.action('last');s.action('foreign-progress','foreign',1);
  await s.watchdog.tick();assert.deepEqual(s.calls.map(({task_ids,...c})=>c),[{kind:'goal',id:'goal'}]);
});

test('failed point lookup invalidates stale zero evidence rather than pausing progress',async t=>{
  const s=setup(t);for(let i=0;i<15;i++)s.action('zero'+i);
  s.breakLookup();s.action('progress','old',1);
  await s.watchdog.tick();assert.deepEqual(s.calls,[]);
});
