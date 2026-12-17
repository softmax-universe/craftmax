import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {FixtureLifetime,reserveReport} from './test/lifecycle.mjs';

test('existing failed/unknown report remains byte-for-byte intact',t=>{
  const root=mkdtempSync(join(tmpdir(),'hypotheses-report-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const path=join(root,'failed.json'),prior='{"outcome":"failed","prefix":[1]}\n';
  writeFileSync(path,prior);
  assert.throws(()=>reserveReport(path),{code:'EEXIST'});
  assert.equal(readFileSync(path,'utf8'),prior);
  const save=reserveReport(join(root,'new.json'));save({outcome:'unknown'});
  assert.equal(JSON.parse(readFileSync(join(root,'new.json'))).outcome,'unknown');
});

test('deadline drains outstanding observation before cleanup; no late continuation/action',async()=>{
  let now=0,release;const events=[];
  const life=new FixtureLifetime({budgetMs:10,clock:()=>now});
  life.after(()=>events.push('sockets-closed'));
  const work=(async()=>{
    try {
      await life.step(()=>new Promise(resolve=>{release=()=>{events.push('observation-drained');resolve();};}));
      events.push('late-action');
    } finally {events.push('wall-removed');await life.close();}
  })();
  now=11;
  assert.deepEqual(events,[],'deadline must not race teardown against pending I/O');
  release();await assert.rejects(work,/deadline/);
  assert.deepEqual(events,['observation-drained','wall-removed','sockets-closed']);
  await assert.rejects(life.step(()=>events.push('late-action')),/deadline/);
});

test('partial acquisition hooks all run even if one teardown fails',async()=>{
  const life=new FixtureLifetime();const events=[];
  life.after(()=>{events.push('close-rcon');throw Error('dismiss failed');});
  life.after(()=>events.push('close-observer'));
  await assert.rejects(life.close(),/teardown failed/);
  assert.deepEqual(events,['close-rcon','close-observer']);
});
