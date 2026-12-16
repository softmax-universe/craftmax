// Host-attached saved scene; no container or submitted-observation scoring path.
import { readFile, mkdir, rm, writeFile, rename } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { scoreSmallSaved, validateSmallSavedTask } from '../../jobs/small-saved-score.mjs';
import { acquireDisposableLease } from '../../jobs/safety.mjs';

export const TASK_ID = 'collect-one';
const corpusURL = new URL('../../jobs/small-saved-tasks.json', import.meta.url);

export async function atomicJSON(path, value) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function runOwned(task) {
  const release = acquireDisposableLease(process.env);
  try {
    const { runSmallSaved } = await import('../../jobs/small-saved-paper.mjs');
    return await runSmallSaved(task);
  } finally { release(); }
}

// Injectable host/corpus are for offline regression tests only; the CLI always
// loads the checked-in fixture and executes the owned Paper runner above.
export async function verifyCollectOne({ outputDir, taskId = TASK_ID,
  loadCorpus = async () => JSON.parse(await readFile(corpusURL, 'utf8')),
  run = runOwned } = {}) {
  if (!outputDir) throw Error('output directory required');
  await mkdir(outputDir, { recursive: true });
  const rewardPath = join(outputDir, 'reward.json');
  const evidencePath = join(outputDir, 'observation.json');
  // Invalidate a prior run before validation or host acquisition can fail.
  await rm(rewardPath, { force: true });
  await rm(evidencePath, { force: true });
  if (taskId !== TASK_ID) throw Error(`unsupported task: ${taskId}`);
  const corpus = await loadCorpus();
  if (corpus?.version !== 1 || !Array.isArray(corpus.tasks)) throw Error('invalid saved corpus');
  const matches = corpus.tasks.filter(t => t?.id === TASK_ID);
  if (matches.length !== 1) throw Error('exactly one collect-one fixture required');
  const task = validateSmallSavedTask(matches[0]);
  const observation = await run(structuredClone(task));
  // The shared scorer validates observations and grades independent full-world,
  // hand/drop conservation, claim reach and budgets. Never infer from receipts.
  const score = scoreSmallSaved(task, observation);
  const subRewards = Object.fromEntries(
    ['correct', 'conserved', 'zeroOutOfClaim', 'withinBudget'].map(k => [k, Number(score[k])])
  );
  const reward = { reward: Number(score.passed), subRewards };
  await atomicJSON(evidencePath, { taskId: TASK_ID, observation, score });
  await atomicJSON(rewardPath, reward);
  return reward;
}

export async function main(args = process.argv.slice(2)) {
  if (args.length > 1) throw Error('usage: verifier.mjs [output-directory]');
  const reward = await verifyCollectOne({ outputDir: resolve(args[0] ?? '/logs/verifier') });
  if (reward.reward !== 1) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(`collect-one verifier: ${error.message}`); process.exitCode = 1; });
}
