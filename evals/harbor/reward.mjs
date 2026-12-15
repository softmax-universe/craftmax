#!/usr/bin/env node
// Saved independent observations only: no host, runner or agent report imports.
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scoreTask, validateCorpus } from '../jobs/score.mjs';

const taskId = 'haul-single';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export async function rewardFor(evidence) {
  assert.ok(object(evidence) && evidence.version === 1 && evidence.taskId === taskId,
    'expected version 1 evidence for haul-single');
  const observed = evidence.observed;
  assert.ok(object(observed), 'missing independent observed evidence');
  // The jobs scorer validates inventory and numeric metrics. Require the remaining
  // evidence explicitly, rather than treating an incomplete capture as a scored fail.
  for (const key of ['blocksExact', 'noDrops']) {
    assert.equal(typeof observed[key], 'boolean', `missing/invalid ${key}`);
  }
  assert.ok(['done', 'needs-help'].includes(observed.status), 'missing/invalid status');
  const corpus = validateCorpus(JSON.parse(await readFile(new URL('../jobs/tasks.json', import.meta.url), 'utf8')));
  const task = corpus.tasks.find(task => task.id === taskId);
  assert.ok(task, 'committed haul-single task missing');
  const score = scoreTask(task, observed);
  const subRewards = Object.fromEntries(['correct', 'conserved', 'zeroOutOfClaim', 'withinBudget']
    .map(key => [key, Number(score[key])]));
  // Deliberately ignore all stored passed/score/reward fields.
  return { reward: Number(score.passed), subRewards };
}

export async function writeReward(observationPath, outputPath) {
  assert.ok(typeof observationPath === 'string' && observationPath.length > 0, 'observation path required');
  assert.ok(typeof outputPath === 'string' && outputPath.length > 0, 'output path required');
  const result = await rewardFor(JSON.parse(await readFile(observationPath, 'utf8')));
  await mkdir(dirname(outputPath), { recursive: true });
  // Exclusive create rejects existing files and symlinks, including concurrent runs.
  await writeFile(outputPath, JSON.stringify(result) + '\n', { flag: 'wx' });
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    assert.ok(args.length === 4 && args[0] === '--observation' && args[2] === '--output',
      'Usage: node evals/harbor/reward.mjs --observation FILE --output reward.json');
    await writeReward(args[1], args[3]);
  } catch (error) {
    console.error(`Harbor verifier: ${error.message}`);
    process.exitCode = 1;
  }
}
