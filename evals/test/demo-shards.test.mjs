import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse} from 'yaml';
import {SHARDS,VARIANTS} from '../../demo/kit-shards.mjs';
const workflow=parse(readFileSync(new URL('../../.github/workflows/demo.yml',import.meta.url),'utf8'));
const jobs=workflow.jobs;
test('kit matrix and strict aggregate cover both complete variants behind demo',()=>{
  const shard=jobs['kit-qualification-shard'],gate=jobs['kit-qualification'];
  assert.deepEqual(shard.strategy.matrix.group,Object.keys(SHARDS));
  assert.deepEqual(shard.strategy.matrix.variant,VARIANTS);
  assert.equal(shard.strategy['fail-fast'],false);
  assert.ok(gate.needs.includes('kit-qualification-shard'));
  assert.match(gate.if,/always\(\)/);
  const run=gate.steps.map(s=>s.run??'').join('\n');
  assert.match(run,/test "\$SHARD_RESULT" = success/);
  assert.match(run,/kit-selftest-verify.mjs dist\/kit-qualification --aggregate/);
  assert.ok(jobs.demo.needs.includes('kit-qualification'));
  assert.ok(jobs.demo.needs.includes('paper-stories-and-soak'));
  assert.ok(jobs.demo.needs.includes('paper-conformance-shard'));
});
test('advanced coverage is partitioned per transport; saved jobs remain full scorecards',()=>{
  const job=jobs['paper-conformance-shard'],m=job.strategy.matrix;
  assert.deepEqual(m.transport,['ws','wss','tls']);
  for(const s of ['advanced','tools','saved-jobs'])assert.ok(m.shard.includes(s));
  const selected=m.include.filter(s=>['advanced','tools'].includes(s.shard));
  assert.deepEqual(selected.flatMap(s=>s.suites.split('--suite ').slice(1).map(s=>s.trim())).sort(),['optional','haul','mine','faults','mcp','examples'].sort());
  const step=job.steps.find(s=>s.run?.includes('timeout 5m bash scripts/check.sh jobs'));
  assert.equal(step.if,"matrix.shard == 'saved-jobs'");
  assert.equal(job.steps.find(s=>s.name?.startsWith('Two-server border')).if,"matrix.shard == 'border'");
  assert.equal(job.strategy['fail-fast'],false);
});
test('every heavy story/proxy/program/soak command has a live matrix owner',()=>{
  const job=jobs['paper-stories-and-soak'];
  assert.deepEqual(job.strategy.matrix.group,['connector','programs','stories','mutation','soak']);
  const commands={
    connector:['--proxy --suite faults','npm --prefix connector run paper:faults','--suite wire-log','ops/report/paper.test.mjs','ops/oncall/kill-all.test.mjs'],
    programs:['evals/programs/paper.test.mjs','evals/programs/owner-paper.test.mjs','--only small-jobs'],
    stories:['bash scripts/check.sh stories'],mutation:['evals/stories/claims-mutation.mjs'],
    soak:['evals/test/player.test.mjs','ops/aide-scale/reference.test.mjs','--only guard','--hold-s 60'],
  };
  for(const [group,needles] of Object.entries(commands))for(const needle of needles) {
    const steps=job.steps.filter(s=>s.run?.includes(needle));
    assert.equal(steps.length,1,needle);
    assert.equal(steps[0].if,`matrix.group == '${group}'`,needle);
  }
  assert.equal(job.strategy['fail-fast'],false);
  assert.equal(job.steps.find(s=>s.with?.name==='regression-scorecard-stories').if,"always() && matrix.group == 'stories'");
});
