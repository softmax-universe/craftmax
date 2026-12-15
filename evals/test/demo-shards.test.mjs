import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse} from 'yaml';
import {SHARDS,VARIANTS} from '../../demo/kit-shards.mjs';
const workflow=parse(readFileSync(new URL('../../.github/workflows/demo.yml',import.meta.url),'utf8'));
const jobs=workflow.jobs;
const soakJobs=parse(readFileSync(new URL('../../.github/workflows/paper-soak.yml',import.meta.url),'utf8')).jobs;
const allJobs={...jobs,...soakJobs};
test('offline evals retain the complete suite with historical-check headroom',()=>{
  const job=jobs['evals-unit'];
  assert.equal(job['timeout-minutes'],15);
  assert.equal(job.steps.find(s=>s.uses?.startsWith('actions/checkout@')).with['fetch-depth'],0);
  const run=job.steps.map(s=>s.run??'').join('\n');
  assert.match(run,/npm --prefix evals test && node evals\/stories\/run.mjs --check-coverage/);
});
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
  assert.ok(!jobs.demo.needs.includes('paper-stories-and-soak'));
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
test('typed build shards install Connector dependencies before importing the build host',()=>{
  const steps=jobs['paper-conformance-shard'].steps;
  const install=steps.findIndex(s=>s.run==='npm --prefix connector ci --no-audit --no-fund');
  assert.ok(install>=0,'Connector is not a transitive driver dependency');
  assert.equal(steps[install].if,"matrix.shard == 'build'");
  assert.ok(install<steps.findIndex(s=>s.name==='Run conformance shard (${{ matrix.shard }})'));
});
test('feature-branch full scorecards fetch their real main baseline',()=>{
  for(const name of ['paper-conformance-shard','paper-stories-and-soak']){
    const checkout=allJobs[name].steps.find(s=>s.uses?.startsWith('actions/checkout@'));
    assert.equal(checkout.with?.['fetch-depth'],0,name);
  }
});
test('both complete catalog jobs enable the roof optional path across Paper restarts',()=>{
  const job=soakJobs['paper-stories-and-soak'];
  assert.equal(job.env.CRAFTMAX_FILL_AREA,"${{ (matrix.group == 'stories' || matrix.group == 'mutation') && 'true' || 'false' }}");
  assert.equal(job.env.CRAFTMAX_BLUEPRINT,'false');
  for(const name of ['Start Paper with the adapter','Three-view stories']){
    const step=job.steps.find(s=>s.name===name);assert.ok(step,name);
    assert.equal(step.env?.CRAFTMAX_FILL_AREA,undefined,'inherit job capability, including mutation subprocesses');
  }
});
test('every heavy story/proxy/program/soak command has a live matrix owner',()=>{
  const job=soakJobs['paper-stories-and-soak'];
  assert.deepEqual(job.strategy.matrix.group,['connector','programs','stories','soak']);
  const commands={
    connector:['--proxy --suite faults','npm --prefix connector run paper:faults','--suite wire-log','ops/report/paper.test.mjs','ops/oncall/kill-all.test.mjs'],
    programs:['evals/programs/paper.test.mjs','evals/programs/owner-paper.test.mjs','--only small-jobs'],
    stories:['bash scripts/check.sh stories'],
    soak:['evals/test/player.test.mjs','--only guard','--hold-s 60'],
  };
  for(const [group,needles] of Object.entries(commands))for(const needle of needles) {
    const steps=job.steps.filter(s=>s.run?.includes(needle));
    assert.equal(steps.length,1,needle);
    assert.equal(steps[0].if,`matrix.group == '${group}'`,needle);
  }
  assert.equal(job.strategy['fail-fast'],false);
  assert.equal(job.steps.find(s=>s.with?.name==='regression-scorecard-stories').if,"always() && matrix.group == 'stories'");
});
test('only multi-helper offline launchers raise capacity, with third team spawn still refused',()=>{
  const cap='CRAFTMAX_MAX_HELPERS_PER_OWNER';
  assert.equal(jobs['paper-team'].env[cap],2);
  assert.equal(jobs['paper-conformance-shard'].env[cap],"${{ matrix.shard == 'owner-team' && 2 || 1 }}");
  assert.equal(soakJobs['paper-stories-and-soak'].env[cap],"${{ (matrix.group == 'connector' || matrix.group == 'stories' || matrix.group == 'mutation') && 2 || 1 }}");
  const owners=Object.entries(allJobs).filter(([,job])=>job.env?.[cap]!==undefined).map(([name])=>name).sort();
  assert.deepEqual(owners,['paper-conformance-shard','paper-stories-and-soak','paper-team','story-shard']);
  assert.equal(jobs['story-shard'].env[cap],2);
  for(const name of owners.filter(n=>n!=='story-shard')){
    const launches=allJobs[name].steps.filter(s=>s.run==='demo/server.sh up');
    assert.equal(launches.length,1,name);
    assert.equal(launches[0].env?.[cap],undefined,'do not shadow job capacity at launch');
  }
  const source=p=>readFileSync(new URL(p,import.meta.url),'utf8');
  assert.match(source('../../demo/server.sh'),/max-helpers-per-owner: \$\{CRAFTMAX_MAX_HELPERS_PER_OWNER:-1\}/);
  assert.match(source('../../demo/village.sh'),/CRAFTMAX_MAX_HELPERS_PER_OWNER:-3/);
  const team=source('../jobs/team-paper.test.mjs');
  assert.match(team,/spawn-team Dot golem','already has'/);
  assert.ok(team.indexOf("spawn-team Dot golem','spawned'")<team.indexOf("spawn Dot','already has'"),'ordinary spawn refusal must run only after both slots are occupied');
});
