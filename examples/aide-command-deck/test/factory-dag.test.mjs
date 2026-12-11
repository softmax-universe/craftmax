import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {factorySnapshot} from '../factory.mjs';
import {housekeeping,hudLabel} from '../hud.mjs';

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'factory-dag-'));
  const dir=join(root,'data/factory/orchestrator');mkdirSync(dir,{recursive:true});
  const db=new DatabaseSync(join(dir,'orchestrator.sqlite'));
  db.exec(`CREATE TABLE tasks (id TEXT PRIMARY KEY, description TEXT, status TEXT, title TEXT);
    CREATE TABLE goals (id TEXT PRIMARY KEY, title TEXT, status TEXT DEFAULT 'active');
    CREATE TABLE task_dependencies (task_id TEXT, depends_on TEXT);`);
  t.after(()=>{db.close();rmSync(root,{recursive:true,force:true});});
  const task=(id,description='',status='running')=>db.prepare('INSERT INTO tasks VALUES (?,?,?,?)').run(id,description,status,id);
  const edge=(id,parent)=>db.prepare('INSERT INTO task_dependencies VALUES (?,?)').run(id,parent);
  return {root,db,task,edge};
}
test('Factory projects dependency direction, fan-in/out, dangling edges and empty lists read-only',async t=>{
  const {root,db,task,edge}=fixture(t);
  for(const id of ['survey','walls','roof','finish','independent'])task(id);
  edge('walls','survey');edge('roof','walls');edge('finish','walls');edge('finish','roof');
  edge('finish','outside-window');edge('finish','roof');
  db.prepare('INSERT INTO goals (id,title) VALUES (?,?)').run('goal','Build a house');
  const before=db.prepare('SELECT * FROM tasks').all();
  const snap=await factorySnapshot(root),byId=Object.fromEntries(snap.tasks.map(task=>[task.id,task]));
  assert.deepEqual(byId.survey.depends_on,[]);assert.deepEqual(byId.independent.depends_on,[]);
  assert.deepEqual(byId.walls.depends_on,['survey']);assert.deepEqual(byId.roof.depends_on,['walls']);
  assert.deepEqual(byId.finish.depends_on,['outside-window','roof','walls']);
  assert.equal(snap.goals[0].title,'Build a house');assert.deepEqual(db.prepare('SELECT * FROM tasks').all(),before);
  byId.finish.depends_on.push('mutation');assert.deepEqual((await factorySnapshot(root)).tasks[1].depends_on,['outside-window','roof','walls']);
});
test('registration housekeeping agrees with HUD detection, never marks player tasks by title alone',async t=>{
  const {root,task}=fixture(t);
  const descriptions=['Update shared/general/apps/craftmax.md',
    'Sync shared/coworlds/world-1/apps/minecraft.md', 'Build a house',
    'Read shared/general/notes/craftmax.md', 'Write shared/private/apps/craftmax.md'];
  descriptions.forEach((text,i)=>task(`t${i}`,text));
  for(const task of (await factorySnapshot(root)).tasks)assert.equal(task.housekeeping,housekeeping(task));
  const tasks=(await factorySnapshot(root)).tasks;
  assert.deepEqual(tasks.filter(t=>t.housekeeping).map(t=>t.id),['t1','t0']);
  assert.equal(hudLabel({tasks:[...tasks].reverse()}),'t2');
});
test('bounded task window retains dependency IDs outside that window; empty Factory is valid',async t=>{
  const {root,task,edge}=fixture(t);
  assert.deepEqual(await factorySnapshot(root),{tasks:[],goals:[]});
  for(let i=0;i<205;i++)task(`t${i}`,'', 'done');
  edge('t204','t0');edge('t0','t203');
  const snap=await factorySnapshot(root);
  assert.equal(snap.tasks.length,200);assert.equal(snap.tasks[0].id,'t204');
  assert.deepEqual(snap.tasks[0].depends_on,['t0']);assert.ok(!snap.tasks.some(t=>t.id==='t0'));
  // Edges are fresh even when a terminal builder detail is cached.
  edge('t204','t1');assert.deepEqual((await factorySnapshot(root)).tasks[0].depends_on,['t0','t1']);
});
