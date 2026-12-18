import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse} from 'yaml';
const load=name=>parse(readFileSync(new URL(`../../.github/workflows/${name}.yml`,import.meta.url),'utf8'));
const demo=load('demo'),soak=load('paper-soak');

test('extended Paper acceptance is scheduled and post-merge on main, never a PR gate',()=>{
  assert.deepEqual(Object.keys(soak.on).sort(),['push','schedule','workflow_dispatch']);
  assert.deepEqual(soak.on.schedule,[{cron:'0 */6 * * *'}]);
  assert.deepEqual(soak.on.push.branches,['main']);
  assert.equal(soak.permissions.contents,'read');
  assert.notEqual(soak.concurrency.group,demo.concurrency.group);
  assert.equal(soak.concurrency['cancel-in-progress'],false);
  assert.ok(!JSON.stringify(demo).includes('paper-stories-and-soak'));
  for(const name of ['regression-gate','driver-unit','evals-unit','adapter-unit','minds-unit','connector-unit','connector-runtime-unit','demo'])assert.ok(demo.jobs[name],name);
  for(const name of ['paper-smoke','fabric-26-4-smoke','regression-gate-physical','story-shard','story-comparison','paper-stories-and-soak'])assert.ok(soak.jobs[name],name);
});

test('soak produces its own exact-head baseline and fails closed on missing shards',()=>{
  const jobs=soak.jobs;
  for(const [name,job] of Object.entries(jobs)){
    const needs=typeof job.needs==='string'?[job.needs]:job.needs??[];
    for(const dep of needs)assert.ok(jobs[dep],`${name}: missing ${dep}`);
    const checkout=job.steps.find(s=>s.uses?.startsWith('actions/checkout@'));
    assert.ok(checkout,`${name}: missing checkout`);
    assert.equal(checkout.with.ref,'${{ github.sha }}',name);
    assert.ok(job['timeout-minutes'],name);
  }
  assert.equal(jobs['story-shard'].needs,'story-plan');
  assert.equal(jobs['story-comparison'].needs,'story-shard');
  assert.equal(jobs['paper-stories-and-soak'].needs,'story-comparison');
  assert.equal(jobs['regression-gate-physical'].needs,'story-comparison');
  assert.equal(jobs['paper-stories-and-soak'].if,undefined);
  assert.match(jobs['story-plan'].steps.at(-1).run,/node demo\/story-shards.mjs plan/);
  assert.match(jobs['story-comparison'].steps.map(s=>s.run??'').join('\n'),/needs.story-shard.result.*success/);
  const upload=jobs['story-comparison'].steps.find(s=>s.uses?.startsWith('actions/upload-artifact'));
  const download=jobs['paper-stories-and-soak'].steps.find(s=>s.uses?.startsWith('actions/download-artifact'));
  assert.equal(upload.with.name,download.with.name);
  assert.equal(download.with['run-id'],undefined,'no cross-run artifact lookup');
  assert.match(jobs['paper-stories-and-soak'].steps.find(s=>s.name==='Three-view stories').run,/CRAFTMAX_STORY_RESULTS=evals\/out\/sharded\/baseline.json/);
});
