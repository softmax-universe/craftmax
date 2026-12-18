// Translate the existing scorer's verdict, never recompute world scoring here.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const output = resolve(process.env.HARBOR_VERIFIER_LOG_DIR ?? '/logs/verifier');
const root = process.env.CRAFTMAX_HARBOR_FIXTURE === '1' ? '/opt/craftmax'
  : resolve(process.env.CRAFTMAX_HARBOR_ROOT ?? fileURLToPath(new URL('../../../../', import.meta.url)));
const flags = ['correct', 'conserved', 'zeroOutOfClaim', 'withinBudget'];
const zero = () => ({ reward: 0, subRewards: Object.fromEntries(flags.map(k => [k, 0])) });
function publish(value) {
  writeFileSync(join(output, 'reward.json.tmp'), JSON.stringify(value) + '\n');
  renameSync(join(output, 'reward.json.tmp'), join(output, 'reward.json'));
}
let work;
try {
  mkdirSync(output, { recursive: true });
  // Retire any previous passing reward BEFORE invoking the subprocess.
  publish(zero());
  work = mkdtempSync(join(output, 'build-floor-'));
  const scorecard = join(work, 'scorecard.json');
  const child = spawnSync('bash', [fileURLToPath(new URL('./test.sh', import.meta.url)), '--exam', root, scorecard], {
    env: process.env, encoding: 'utf8', timeout: 240000, maxBuffer: 4 * 1024 * 1024,
  });
  writeFileSync(join(work, 'stdout.log'), child.stdout ?? '');
  writeFileSync(join(work, 'stderr.log'), child.stderr ?? '');
  if (child.error || child.signal || child.status !== 0) throw Error('saved exam subprocess failed');
  const report = JSON.parse(readFileSync(scorecard, 'utf8'));
  const row = report.tasks?.[0], run = row?.runs?.[0], score = run?.score;
  if (report.version !== 1 || report.adapter !== 'reference-paper' || report.model !== 'recorded-replies'
      || report.repeats !== 1 || report.error || report.tasks?.length !== 1 || row.id !== 'build-floor'
      || row.deterministic !== true || row.runs?.length !== 1 || run.repeat !== 0 || run.error
      || typeof report.passed !== 'boolean' || typeof score?.passed !== 'boolean'
      || !flags.every(k => typeof score[k] === 'boolean')) throw Error('malformed saved scorecard');
  const passed = report.passed && score.passed && flags.every(k => score[k]);
  publish({ reward: passed ? 1 : 0, subRewards: Object.fromEntries(flags.map(k => [k, Number(score[k])])) });
  if (!passed) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
  // The initial zero remains on every scorer/parse failure. Output failures fail nonzero.
} finally {
  // Keep raw scorecard/logs for acceptance provenance, including failed prefixes.
  if (work) console.log(`build-floor verifier evidence: ${work}`);
}
