import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {factorySnapshot} from '../factory.mjs';

test('bounded Factory projection retains old unfinished work ahead of terminal turnover',async t=>{
  const root=mkdtempSync(join(tmpdir(),'deck-projection-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dir=join(root,'data/factory/orchestrator');mkdirSync(dir,{recursive:true});
  const db=new DatabaseSync(join(dir,'orchestrator.sqlite'));
  try {
    db.exec('CREATE TABLE tasks (id TEXT, status TEXT); CREATE TABLE goals (id TEXT,status TEXT)');
    db.prepare('INSERT INTO tasks VALUES (?,?)').run('old-active','in_progress');
    db.prepare('INSERT INTO goals VALUES (?,?)').run('old-goal','active');
    db.exec('BEGIN');
    for(let i=0;i<250;i++) {
      db.prepare('INSERT INTO tasks VALUES (?,?)').run('done-'+i,'done');
      db.prepare('INSERT INTO goals VALUES (?,?)').run('reached-'+i,'reached');
    }
    db.exec('COMMIT');
    const snapshot=await factorySnapshot(root);
    assert.equal(snapshot.tasks.length,200);assert.equal(snapshot.goals.length,200);
    assert.equal(snapshot.tasks[0].id,'old-active');assert.equal(snapshot.goals[0].id,'old-goal');
  }finally{db.close();}
});
