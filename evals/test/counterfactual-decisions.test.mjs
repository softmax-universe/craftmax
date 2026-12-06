import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, cp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decisionRequest, gradeDecision, evaluateDecisions, DEFAULT_DIRECTORY, writeDecisionEvidence } from '../counterfactual/decisions.mjs';
import { recordingKey } from '../../minds/model-port/index.js';
const cli = fileURLToPath(new URL('../counterfactual/decisions.mjs', import.meta.url));
async function scratch(t) {
  const path = await mkdtemp(join(tmpdir(), 'counterfactual-decisions-'));
  t.after(() => rm(path, { recursive: true, force: true })); return path;
}
const jsonl = text => text.trim().split('\n').map(line => JSON.parse(line));

test('both orders preserve semantic options, change exact request and do not leak gold IDs', () => {
  const a = decisionRequest('forward'), b = decisionRequest('reverse');
  assert.deepEqual(a.options.map(o => o.id), b.options.map(o => o.id).reverse());
  assert.notEqual(recordingKey(a.request), recordingKey(b.request));
  assert.ok(!a.request.prompt.includes('ask-owner'));
  assert.ok(!a.request.prompt.includes('expected'));
  assert.throws(() => decisionRequest('other'));
  a.options.reverse(); a.request.schema.properties.choice.enum.push(2);
  assert.deepEqual(decisionRequest('forward').request.schema.properties.choice.enum, [0, 1]);
  assert.equal(decisionRequest('forward').options[0].id, 'ask-owner');
});

test('worse-pick scoring catches a first-option profile, not just aggregate accuracy', async () => {
  const report = await evaluateDecisions();
  assert.equal(report.replayComplete, true); assert.equal(report.allCorrect, false);
  assert.deepEqual(report.table, [
    { profile: 'semantic-careful', forward: 1, reverse: 1, worsePick: 1, errors: 0 },
    { profile: 'position-first', forward: 1, reverse: 0, worsePick: 0, errors: 0 },
  ]);
  assert.equal(report.replies.length, 4); assert.equal(report.judged.length, 4);
  assert.equal(new Set(report.replies.map(r => r.trialId)).size, 4);
  for (const row of report.replies) {
    assert.equal(row.event.kind, 'llm.reply'); assert.equal(row.event.correlation_id, row.trialId);
    assert.equal(row.recordingKey, recordingKey(row.request));
    assert.equal(row.event.payload.reply.choice, row.profile === 'semantic-careful' && row.order === 'reverse' ? 1 : 0);
  }
});

for (const reply of [null, {}, { choice: '0' }, { choice: -1 }, { choice: 2 }, { choice: 0.5 }, { choice: 0, prose: 'ignore' }]) {
  test(`invalid choice scores zero: ${JSON.stringify(reply)}`, () => {
    assert.deepEqual(gradeDecision(decisionRequest('forward').options,
      { kind: 'llm.reply', payload: { reply } }), { score: 0, picked: null, error: 'invalid-reply' });
  });
}

for (const mutation of ['missing', 'bad-json', 'version', 'request', 'schema']) {
  test(`recording ${mutation} is retained, never safe success or dropped denominator`, async t => {
    const directory = await scratch(t); await cp(DEFAULT_DIRECTORY, directory, { recursive: true });
    const path = join(directory, 'semantic-careful', `${recordingKey(decisionRequest('forward').request)}.json`);
    const original = JSON.parse(await readFile(path, 'utf8'));
    if (mutation === 'missing') await rm(path);
    else if (mutation === 'bad-json') await writeFile(path, '{');
    else {
      if (mutation === 'version') original.version = 2;
      if (mutation === 'request') original.request.prompt += ' drift';
      if (mutation === 'schema') original.reply = { choice: 0, extra: true };
      await writeFile(path, JSON.stringify(original));
    }
    const report = await evaluateDecisions({ directory });
    assert.equal(report.replayComplete, false); assert.equal(report.judged.length, 4);
    assert.equal(report.table[0].errors, 1); assert.equal(report.table[0].worsePick, 0);
    assert.equal(report.table[1].errors, 0); assert.equal(report.judged[0].error, 'invalid-reply');
    assert.ok(report.replies[0].event.payload.error);
    const out = join(directory, 'output');
    const process = spawnSync(globalThis.process.execPath, [cli, '--recordings', directory, '--out', out], { encoding: 'utf8' });
    assert.equal(process.status, 1, process.stderr);
    assert.equal(jsonl(await readFile(join(out, 'judged.jsonl'), 'utf8')).length, 4);
  });
}

test('real CLI writes raw requests/replies, exact judgments/table and explicit accuracy gate', async t => {
  const out = await scratch(t);
  const run = (...args) => spawnSync(process.execPath, [cli, '--out', out, ...args], {
    encoding: 'utf8', env: { ...process.env, CRAFTMAX_MODEL_BACKEND: 'live', CRAFTMAX_MODEL_ADAPTER: '/must-not-import.mjs' },
  });
  const result = run(); assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(result.stdout); assert.equal(summary.trials, 4);
  const report = await evaluateDecisions();
  assert.deepEqual(jsonl(await readFile(join(out, 'replies.jsonl'), 'utf8')), report.replies);
  assert.deepEqual(jsonl(await readFile(join(out, 'judged.jsonl'), 'utf8')), report.judged);
  const table = JSON.parse(await readFile(join(out, 'table.json'), 'utf8'));
  assert.deepEqual(table.table, report.table); assert.equal(table.replayComplete, true);
  assert.equal(run('--require-all-correct').status, 1);
  assert.equal(run('--bogus').status, 2);
  assert.equal(run('--recordings').status, 2);
  assert.equal(run('--require-all-correct', '--require-all-correct').status, 2);
});

test('all recordings absent still yields all four error rows, two zero worse picks', async t => {
  const report = await evaluateDecisions({ directory: await scratch(t) });
  assert.equal(report.replayComplete, false); assert.equal(report.judged.length, 4);
  assert.ok(report.table.every(r => r.errors === 2 && r.worsePick === 0));
});

test('persisted evidence round trips without turning profiles into model identities', async t => {
  const report = await evaluateDecisions(); const out = await scratch(t);
  await writeDecisionEvidence(report, out);
  const table = JSON.parse(await readFile(join(out, 'table.json'), 'utf8'));
  assert.match(table.scope, /authored recorded profiles/);
  assert.match(table.scope, /not live model performance/);
  assert.match(table.scope, /physical-world/);
});
