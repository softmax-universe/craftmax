// Tuning pin for the progression baselines. Offline: verifies baseline-tuning.json was not hand-edited.
// The Paper sweep that picks the winner on the frozen seeds is a later slice; --write re-pins after it.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { RUNG_IDS } from './score.mjs';

export const TUNING_PATH = fileURLToPath(new URL('./baseline-tuning.json', import.meta.url));

export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

export function digestOf(doc) {
  const { digest: _omit, ...body } = doc;
  return `sha256:${createHash('sha256').update(canonical(body)).digest('hex')}`;
}

export function checkTuning(doc) {
  const problems = [];
  const want = digestOf(doc);
  if (doc.digest !== want) problems.push(`digest mismatch: file has ${doc.digest}, content hashes to ${want}`);
  for (const name of ['miner', 'scrounger']) {
    const p = doc.baselines?.[name]?.priority;
    if (!Array.isArray(p) || p.length !== RUNG_IDS.length || RUNG_IDS.some(r => !p.includes(r))) {
      problems.push(`${name}.priority must be a permutation of the 11 rungs`);
    }
  }
  return problems;
}

function main(argv) {
  const f = argv.indexOf('--file');
  const path = f >= 0 ? argv[f + 1] : TUNING_PATH;
  if (!path) { console.error('--file needs a path'); return 2; }
  const doc = JSON.parse(readFileSync(path, 'utf8'));
  if (argv.includes('--write')) {
    const next = { ...doc, digest: digestOf(doc) };
    const problems = checkTuning(next);
    if (problems.length) { console.error(problems.join('\n')); return 1; }
    writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`pinned ${next.digest}`);
    return 0;
  }
  if (argv.includes('--check')) {
    const problems = checkTuning(doc);
    if (problems.length) { console.error(`baseline-tuning.json check failed:\n${problems.join('\n')}`); return 1; }
    console.log(`baseline-tuning.json ok (${doc.digest}); Paper sweep re-run deferred to a later slice`);
    return 0;
  }
  console.error('usage: tune.mjs --check | --write [--file path]');
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
