// Thin single-exam selection; saved host, reducer and scoring stay canonical.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const [root, output] = process.argv.slice(2);
const load = path => import(pathToFileURL(resolve(root, path)));
const { validateCorpus } = await load('evals/jobs/score.mjs');
const { runSuite } = await load('evals/jobs/suite.mjs');
const saved = JSON.parse(await readFile(resolve(root, 'evals/jobs/build-tasks.json'), 'utf8'));
const corpus = validateCorpus({ version: 1, tasks: saved.tasks.filter(t => t.id === 'build-floor') });
if (corpus.tasks.length !== 1) throw Error('exactly one saved build-floor exam required');
let host, report;
try {
  const { openFamilyPaper } = await load('evals/jobs/family-paper.mjs');
  host = await openFamilyPaper({ capacity: 1 });
  report = await runSuite({ corpus, host, repeats: 1 });
} finally {
  // Cleanup failures must prevent publishing a passing scorecard.
  await host?.close();
}
await writeFile(output, JSON.stringify(report) + '\n');
process.exitCode = report.passed === true ? 0 : 1;
