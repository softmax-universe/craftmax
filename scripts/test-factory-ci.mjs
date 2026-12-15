import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, writeFileSync, mkdirSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {SHARDS, select, aggregate, relevant} from './factory-ci.mjs';
import {createRequire} from 'node:module';
const {parse} = createRequire(new URL('../evals/package.json', import.meta.url))('yaml');

const root = new URL('../', import.meta.url);
const wf = parse(readFileSync(new URL('.github/workflows/factory-companion.yml', root), 'utf8'));
const jobs = wf.jobs;
const steps = Object.values(jobs).flatMap(j => j.steps);
const commands = steps.map(s => s.run ?? '').join('\n');
const ok = () => Object.fromEntries([['changes', {result:'success', outputs:{selected:'true'}}], ...SHARDS.map(s => [s,{result:'success'}])]);

test('summary fails closed for each failed, cancelled, skipped or missing required shard', () => {
  aggregate(ok());
  for (const shard of ['changes', ...SHARDS]) for (const result of ['failure','cancelled','skipped','',undefined]) {
    const needs = ok();
    if (result === undefined) delete needs[shard]; else needs[shard].result = result;
    assert.throws(() => aggregate(needs), undefined, `${shard}: ${result}`);
  }
  const absent = ok(); delete absent.changes.outputs; assert.throws(() => aggregate(absent));
  const unselected = ok(); unselected.changes.outputs.selected = 'false';
  for (const shard of SHARDS) unselected[shard].result = 'skipped';
  aggregate(unselected);
  unselected.paper.result = 'cancelled'; assert.throws(() => aggregate(unselected));
  assert.equal(jobs['factory-companion'].if, 'always()');
  assert.deepEqual(jobs['factory-companion'].needs, ['changes', ...SHARDS]);
  assert.equal(jobs['factory-companion'].steps.at(-1).env.NEEDS_JSON, '${{ toJSON(needs) }}');
  assert.equal(jobs['factory-companion'].steps.at(-1).run, 'node scripts/factory-ci.mjs aggregate');
});

test('behind-main selection uses merge-base, preserves paths and fails closed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-diff-'));
  const git = (...args) => execFileSync('git', args, {cwd:dir, encoding:'utf8', stdio:['pipe','pipe','pipe']}).trim();
  const commit = (path, text) => {
    mkdirSync(join(dir, path, '..'), {recursive:true}); writeFileSync(join(dir,path), text);
    git('add','.'); git('commit','-qm',text); return git('rev-parse','HEAD');
  };
  try {
    git('init','-q'); git('config','user.name','Test'); git('config','user.email','test@example.invalid');
    const base = commit('README.md','base');
    git('checkout','-qb','feature'); const head = commit('docs/note.md','prose');
    git('checkout','-qb','advanced-main',base); const main = commit('examples/flightdeck/main.mjs','unrelated main');
    assert.equal(select('pull_request',main,head,dir),false);
    assert.equal(select('merge_group',main,head,dir),false);
    git('checkout','feature'); const code = commit('connector/index.mjs','code');
    assert.equal(select('pull_request',main,code,dir),true);
    git('mv','connector/index.mjs','docs/moved.mjs');
    git('commit','-qm','rename out of qualified scope');
    const renamed = git('rev-parse','HEAD');
    for (const event of ['pull_request','merge_group']) assert.equal(select(event,code,renamed,dir),true);
    assert.equal(select('pull_request','missing',head,dir),true);
    assert.equal(select('pull_request','',head,dir),true);
    for (const event of ['push','schedule','workflow_dispatch']) assert.equal(select(event,main,head,dir),true);
  } finally { rmSync(dir,{recursive:true,force:true}); }
  for (const path of ['Cargo.toml','Cargo.lock','scripts/coglet_pin.py','examples/voice-companion/a','coglets/a','driver/a','adapter/a','spec/a','minds/a','skills/a','demo/jdk.sh','demo/server.sh','demo/validate-bind.py','scripts/factory-ci.mjs','scripts/test-factory-ci.mjs','.github/workflows/factory-companion.yml']) assert.equal(relevant(path),true,path);
});

test('all events retain full native and Paper acceptance with bounded offline smoke', () => {
  const events = wf.on ?? wf.true;
  for (const event of ['pull_request','merge_group','push','schedule','workflow_dispatch']) assert.ok(Object.hasOwn(events,event),event);
  assert.equal(jobs.offline['timeout-minutes'],5);
  for (const shard of SHARDS) assert.equal(jobs[shard].if,"needs.changes.outputs.selected == 'true'");
  for (const [name,job] of Object.entries(jobs)) {
    assert.ok(job['timeout-minutes'],name); assert.equal(job['continue-on-error'],undefined);
    for (const step of job.steps) assert.equal(step['continue-on-error'],undefined);
  }
  for (const command of [
    'timeout 10 node --test examples/flightdeck/test/coglet-host.test.mjs examples/flightdeck/test/coglet-router.test.mjs',
    'bash examples/coglet-companion/build.sh --release',
    'node --test examples/flightdeck/test/factory-skills.test.mjs examples/flightdeck/test/native-product*.test.mjs examples/flightdeck/test/native-capability.test.mjs examples/flightdeck/test/native-stop-races.test.mjs',
    'node --test examples/flightdeck/test/coworld-memory.test.mjs examples/flightdeck/test/native-coworld.test.mjs examples/flightdeck/test/native-coworld-stop.test.mjs',
    'timeout 30 python3 examples/coglet-companion/voice_smoke.py',
    'node --test --test-concurrency=4 examples/flightdeck/test/*.test.mjs',
    'node --test examples/flightdeck/test/native-restart.test.mjs examples/flightdeck/test/native-factory-patches.test.mjs examples/flightdeck/test/coworld-native.test.mjs examples/flightdeck/test/multi-body-cogent.test.mjs',
    './gradlew --no-daemon jar -x test', 'demo/server.sh up', 'node --test connector/paper/native-command-deck.test.mjs',
    'cargo test --locked --manifest-path coglets/minecraft-product/Cargo.toml',
    'timeout 300 node --test examples/coglet-companion/product_smoke.mjs examples/coglet-companion/factory_smoke.mjs',
    'cargo fmt --package craftmax-coglet-companion -- --check', 'cargo check --locked',
    'timeout 120 python3 smoke.py --binary target/release/craftmax-coglet-companion',
    'timeout 120 python3 guest_smoke.py', 'timeout 120 node --test host_smoke.mjs',
    'timeout 300 cargo test --release --locked -- --test-threads=1'
  ]) assert.ok(commands.includes(command),command);
  for (const shard of ['flightdeck','native','paper']) assert.deepEqual(jobs[shard].needs,['changes','build']);
  for (const shard of ['build','native']) {
    const cache = jobs[shard].steps.find(s => s.uses?.startsWith('actions/cache@'));
    assert.match(cache.with.key,/Cargo.lock/); assert.match(cache.with.key,/build.sh/);
    assert.match(cache.with.key,/1\.100\.0/);
  }
});

test('Paper cleanup remains always-run and targets only the allocated state', () => {
  const paper = jobs.paper.steps;
  const start = paper.find(s => s.name === 'Start owned disposable Paper');
  const stop = paper.find(s => s.name === 'Stop owned Paper');
  assert.equal(stop.if,"${{ always() && env.CRAFTMAX_STATE != '' }}");
  assert.equal(stop.run,'demo/server.sh down');
  assert.equal(paper.find(s=>s.name==='Real native Deck against Paper').env.CRAFTMAX_NATIVE_DECK_PAPER,'1');
  const dir = mkdtempSync(join(tmpdir(),'factory-cleanup-'));
  try {
    mkdirSync(join(dir,'demo'));
    writeFileSync(join(dir,'demo/server.sh'),'#!/bin/bash\nset -eu\ntest -n "$CRAFTMAX_STATE"\nprintf "%s %s\\n" "$1" "$CRAFTMAX_STATE" >> "$TEST_LOG"\n', {mode:0o755});
    const envFile = join(dir,'env'); const log = join(dir,'log');
    const env = {...process.env,RUNNER_TEMP:dir,GITHUB_ENV:envFile,TEST_LOG:log};
    assert.equal(spawnSync('bash',['-e','-c',start.run],{cwd:dir,env}).status,0);
    const state = readFileSync(envFile,'utf8').trim().split('=')[1];
    // Runner executes the always() cleanup after failure/cancellation as well.
    assert.equal(spawnSync('bash',['-e','-c',stop.run],{cwd:dir,env:{...env,CRAFTMAX_STATE:state}}).status,0);
    assert.deepEqual(readFileSync(log,'utf8').trim().split('\n'),[`up ${state}`,`down ${state}`]);
    assert.ok(state.startsWith(join(dir,'factory-companion-paper.')));
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
