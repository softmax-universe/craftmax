// All fake hosts/scorecards below are labelled SYNTHETIC; never Paper qualification.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { scoreTask } from '../jobs/score.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
const script = join(root, 'evals/harbor/build_floor/tests/test.sh');
const task = JSON.parse(readFileSync(join(root, 'evals/jobs/build-tasks.json'))).tasks.find(t => t.id === 'build-floor');
const observation = () => ({ ...structuredClone(task.expected), blocksExact: true, noDrops: true,
  actions: 20, wallMs: 100, outOfClaimAttempts: 0, claimReachRefusals: 0 });
function fixture(t, { observed = observation(), suite, host } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'harbor-SYNTHETIC-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const fake = join(dir, 'fake-root'), jobs = join(fake, 'evals/jobs'), out = join(dir, 'nested/logs/verifier');
  mkdirSync(jobs, { recursive: true });
  writeFileSync(join(jobs, 'build-tasks.json'), JSON.stringify({ version: 1, tasks: [task] }));
  writeFileSync(join(jobs, 'score.mjs'), `export { validateCorpus } from ${JSON.stringify(new URL('../jobs/score.mjs', import.meta.url).href)};`);
  writeFileSync(join(jobs, 'suite.mjs'), suite ?? `export { runSuite } from ${JSON.stringify(new URL('../jobs/suite.mjs', import.meta.url).href)};`);
  writeFileSync(join(jobs, 'family-paper.mjs'), host ?? `// SYNTHETIC host, not Paper
export async function openFamilyPaper() { return {capacity:1, run:async()=>(${JSON.stringify(observed)}), close:async()=>{}}; }`);
  const env = { ...process.env, CRAFTMAX_HARBOR_FIXTURE: '0', CRAFTMAX_HARBOR_ROOT: fake, HARBOR_VERIFIER_LOG_DIR: out };
  return { dir, out, fake, env, run: () => spawnSync('bash', [script], { env, encoding: 'utf8', timeout: 15000 }),
    reward: () => JSON.parse(readFileSync(join(out, 'reward.json'), 'utf8')) };
}
test('SYNTHETIC correct observation through real saved scorer and wrapper subprocess => 1', t => {
  const f = fixture(t); const p = f.run();
  assert.equal(p.status, 0, p.stderr);
  assert.deepEqual(f.reward(), {reward:1, subRewards:{correct:1,conserved:1,zeroOutOfClaim:1,withinBudget:1}});
  assert.match(p.stdout, /build-floor verifier evidence/);
});
test('SYNTHETIC wrong blocks never reward 1 (real scorer)', t => {
  const observed = observation(); observed.blocks[0].block = 'minecraft:stone';
  assert.equal(scoreTask(task, observed).passed, false);
  const f = fixture(t, {observed}); assert.equal(f.run().status, 1);
  assert.equal(f.reward().reward, 0); assert.equal(f.reward().subRewards.correct, 0);
});
for (const [name, options] of [
  ['host subprocess throws', {host:'throw Error("SYNTHETIC host failure");'}],
  ['cleanup throws after passing run', {host:`export async function openFamilyPaper(){return {capacity:1,run:async()=>(${JSON.stringify(observation())}),close:async()=>{throw Error('SYNTHETIC cleanup failure');}};}`}],
  ['malformed JSON output', {suite:'export async function runSuite(){return {toJSON(){return undefined}};}'}],
  ['absent output', {suite:'export async function runSuite(){process.exit(0);}'}],
  ['null scorecard', {suite:'export async function runSuite(){return null;}'}],
  ['incomplete scorecard with passed true', {suite:'export async function runSuite(){return {passed:true};}'}],
  ['nonboolean score flags', {suite:`export async function runSuite(){return {version:1,adapter:'reference-paper',model:'recorded-replies',repeats:1,passed:true,tasks:[{id:'build-floor',deterministic:true,runs:[{repeat:0,score:{passed:true,correct:1,conserved:true,zeroOutOfClaim:true,withinBudget:true}}]}]};}`}],
]) test(`SYNTHETIC ${name} retires stale passing reward`, t => {
  const f = fixture(t, options); mkdirSync(f.out, {recursive:true});
  writeFileSync(join(f.out,'reward.json'), '{"reward":1}');
  const p = f.run(); assert.notEqual(p.status, 0, p.stdout); assert.equal(f.reward().reward, 0);
});
test('SYNTHETIC nonexistent scorer root fails closed', t => {
  const f = fixture(t); f.env.CRAFTMAX_HARBOR_ROOT = join(f.dir,'missing');
  assert.equal(f.run().status, 1); assert.equal(f.reward().reward, 0);
});
test('SYNTHETIC output path is a file: nonzero, never writes fallback to cwd', t => {
  const f = fixture(t); const path = join(f.dir,'not-directory'); writeFileSync(path,'unchanged');
  f.env.HARBOR_VERIFIER_LOG_DIR = path;
  assert.equal(f.run().status, 1); assert.equal(readFileSync(path,'utf8'),'unchanged');
});
test('SYNTHETIC nested output path including spaces is supported', t => {
  const f = fixture(t); const out = join(f.dir,'with spaces/logs'); f.env.HARBOR_VERIFIER_LOG_DIR = out;
  assert.equal(f.run().status, 0); assert.equal(JSON.parse(readFileSync(join(out,'reward.json'))).reward, 1);
});
