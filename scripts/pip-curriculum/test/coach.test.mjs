import test from 'node:test';
import { evaluateFactory, FACTORY_SCENARIOS } from '../factory.mjs';
import { factoryEpisode } from './factory-fixtures.mjs';
for (const scenario of FACTORY_SCENARIOS) test(`Factory coach: actionable private finding for ${scenario.id}`, () => {
  const e = factoryEpisode(scenario.id);
  e.events = e.events.filter(e => e.type !== (scenario.reject ? 'chat.message' : 'factory_install'));
  const findings = evaluateFactory(e).defects;
  const rows = normalizeEpisodes([scorecard(scenario.id, 'L5', findings)]);
  const clusters = clusterDefects(rows);
  assert.ok(clusters.length > 0);
  for (const cluster of clusters) {
    const payload = cardPayload(cluster);
    assert.match(payload.body, /Factory finding:/);
    assert.match(payload.body, /permanent automated regression test/);
    assert.doesNotMatch(payload.body, /ticket-1|digest-1/);
  }
});

import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { normalizeEpisodes, clusterDefects, deduplicate, cardPayload, buildLedger,
  appendLedger, auroraApi, main } from '../coach.mjs';

const defect = (code = 'duplicate-chat', severity = 'error') =>
  ({ code, category: 'reliability', severity, count: 2, reason: 'private owner text', evidence: ['/events/1'] });
const scorecard = (id = 'come', level = 'L0', defects = [defect()]) => ({
  version: 1, schema: 'pip-episode-scorecard/v1', episode: { id, level },
  status: defects.length ? 'fail' : 'pass', passed: !defects.length, defects,
  efficiency: { durationMs: 1000, blocksPerSecond: 2, llmRounds: 2,
    modelPortLatencyMs: { samples: 2, p50: 100, p95: 200 }, promptTokens: { total: 50 } },
});
const transcript = id => ({ version: 1, id, level: 'L0', startedAt: '2026-12-13T00:00:00Z',
  events: [{ type: 'chat', data: 'private owner text' }] });
const normalized = () => normalizeEpisodes([scorecard('a'), scorecard('b'), scorecard('c', 'L5', [defect('unknown-ui', 'warning')])]);

test('cluster typed failures, count episodes not log spam, rank severity times frequency', () => {
  const input = normalized();
  input[0].defects.push(input[0].defects[0]);
  const clusters = clusterDefects(input);
  assert.equal(clusters.length, 2);
  assert.equal(clusters[0].frequency, 2);
  assert.equal(clusters[0].rank, 6);
  assert.equal(clusters[0].rootCause, 'duplicate-chat');
  assert.equal(clusterDefects([...input].reverse())[0].key, clusters[0].key);
});

test('deduplicate open craftmax cards and PR markers; ignore closed/foreign/fuzzy matches', () => {
  const clusters = clusterDefects(normalized());
  const c = clusters[0];
  const existing = [
    { id: 'open', lane: 'craftmax', status: 'running', metadata: { pip_coach: { key: c.key } } },
    { number: 42, state: 'open', body: cardPayload(c).body },
    { id: 'closed', status: 'done', body: cardPayload(c).body },
    { id: 'foreign', lane: 'other', status: 'ready', body: cardPayload(c).body },
    { id: 'fuzzy', status: 'ready', title: 'chat duplication possible' },
  ];
  const result = deduplicate(clusters, existing);
  assert.deepEqual(result[0].matches.map(m => m.id), ['open', 42]);
  assert.equal(result[1].matches.length, 0);
});

test('real observer schema and flat transcript join; unknowns remain unknown', () => {
  const episodes = normalizeEpisodes([scorecard('a', 0)], [transcript('a')]);
  assert.equal(episodes[0].level, 'L0');
  assert.equal(episodes[0].hasTranscript, true);
  const card = scorecard('empty', 'L2', []);
  card.efficiency = {};
  const ledger = buildLedger(normalizeEpisodes([card]), []);
  assert.equal(ledger.levels.L2.passRate, 1);
  assert.equal(ledger.levels.L5.passRate, null);
  assert.equal(ledger.avgBuildBlocksPerSec, null);
  assert.equal(ledger.totalTokens, null);
  assert.equal(ledger.samples.tokens, 0);
});

test('reject malformed verdicts, duplicate episodes, ambiguous or missing transcripts', () => {
  assert.throws(() => normalizeEpisodes([scorecard(), scorecard()]), /Duplicate/);
  assert.throws(() => normalizeEpisodes([{ ...scorecard(), passed: true }]), /Inconsistent/);
  assert.throws(() => normalizeEpisodes([scorecard()], [transcript('other')]), /Missing matching/);
  assert.throws(() => normalizeEpisodes([scorecard()], [transcript('come'), transcript('come')]), /Ambiguous/);
  assert.throws(() => normalizeEpisodes([{ ...scorecard(), version: 99 }]), /Unsupported/);
});

test('ledger preserves all L0-L5 denominators, measurements, defect links and immutable dated runs', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'coach-ledger-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const episodes = normalized();
  const ledger = buildLedger(episodes, deduplicate(clusterDefects(episodes), []), { now: new Date('2026-12-13T02:00:00Z') });
  assert.equal(ledger.levels.L0.total, 2);
  assert.equal(ledger.levels.L0.passRate, 0);
  assert.equal(Object.keys(ledger.levels).length, 8);
  assert.equal(ledger.avgBuildBlocksPerSec, 2);
  assert.equal(ledger.avgLlmP50Ms, 100);
  assert.equal(ledger.totalTokens, 150);
  assert.equal(ledger.openDefects.length, 2);
  const a = await appendLedger(ledger, dir), b = await appendLedger(ledger, dir);
  assert.notEqual(a, b);
  assert.match(a, /2026-12-13T02-00-00/);
  assert.deepEqual(JSON.parse(await readFile(a, 'utf8')), ledger);
});

test('dry-run CLI emits CP payload, reproduction and permanent regression contract without writes', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'coach-cli-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'scorecard.json'), tr = join(dir, 'transcript.json');
  await writeFile(path, JSON.stringify(scorecard()));
  await writeFile(tr, JSON.stringify(transcript('come')));
  const cli = new URL('../coach.mjs', import.meta.url);
  const result = spawnSync(process.execPath, [cli.pathname, '--scorecard', path, '--transcript', tr, '--dry-run'],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, HERMES_AURORA_CP_URL: 'http://invalid.local' } });
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout);
  assert.equal(output.proposals.length, 1);
  const proposal = output.proposals[0];
  assert.equal(proposal.lane, 'craftmax');
  assert.match(proposal.body, /Reproduction steps/);
  assert.match(proposal.body, /permanent automated regression test/);
  assert.match(proposal.body, /Measured telemetry/);
  assert.doesNotMatch(result.stdout, /private owner text/);
  assert.equal(output.ledgerPath, null);
  assert.equal(output.ledger.inventorySource, 'not-checked');
  assert.deepEqual((await readdir(dir)).sort(), ['scorecard.json', 'transcript.json']);
});

test('filing requires explicit authorization, credentials and non-conflicting modes', async () => {
  await assert.rejects(main(['--scorecard', 'no-file', '--file-cards'], { env: {} }), /Filing requires/);
  await assert.rejects(main(['--scorecard', 'no-file', '--file-cards', '--dry-run']), /Choose/);
});

test('authorized end-to-end loop refreshes inventories, files once and links ledger', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'coach-file-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const score = join(dir, 'score.json'), trace = join(dir, 'episode.json');
  await writeFile(score, JSON.stringify(scorecard()));
  await writeFile(trace, JSON.stringify(transcript('come')));
  const inventory = [], calls = [];
  const options = { env: { HERMES_AURORA_CP_URL: 'http://localhost', HERMES_AURORA_CP_TOKEN: 'test' },
    out: () => {}, listPrs: async () => { calls.push('prs'); return []; },
    makeApi: () => ({ list: async () => { calls.push('cards'); return inventory; },
      create: async payload => { calls.push('create'); inventory.push({ ...payload, id: 't_new' }); return { card: { id: 't_new' } }; } }) };
  const args = ['--scorecard', score, '--transcript', trace, '--file-cards', '--authorized',
    '--live-evidence', '--ledger-dir', join(dir, 'ledger')];
  const first = await main(args, options);
  assert.deepEqual(calls, ['cards', 'prs', 'create']);
  assert.equal(first.filed[0].id, 't_new');
  assert.equal(first.ledger.openDefects[0].matches[0].id, 't_new');
  const second = await main(args, options);
  assert.equal(second.proposals.length, 0);
  assert.equal(second.duplicates[0].matches[0].id, 't_new');
  assert.equal(calls.filter(c => c === 'create').length, 1);
  assert.equal((await readdir(join(dir, 'ledger'))).length, 2);
});

test('passing warnings remain rankable while canceled cards do not suppress', () => {
  const card = { ...scorecard('warn', 'L1', [defect('slow-plan', 'warning')]), passed: true, status: 'pass' };
  const rows = normalizeEpisodes([card]);
  const clusters = clusterDefects(rows);
  assert.equal(buildLedger(rows, clusters).levels.L1.passRate, 1);
  assert.equal(clusters[0].frequency, 1);
  for (const status of ['canceled', 'cancelled']) {
    assert.equal(deduplicate(clusters, [{ id: 'x', status, body: cardPayload(clusters[0]).body }])[0].matches.length, 0);
  }
});

test('CP inventory fails closed without completeness or pagination progress', async () => {
  for (const page of [{ cards: [] }, { cards: [], has_more: true }]) {
    const api = auroraApi({ url: 'http://localhost', token: 'test', fetchImpl: async () => ({ ok: true, json: async () => page }) });
    await assert.rejects(api.list(), /Invalid Aurora inventory|no progress/);
  }
  let page = 0;
  const api = auroraApi({ url: 'http://localhost', token: 'test', fetchImpl: async url => {
    if (page++) { assert.match(String(url), /after=cursor/); assert.doesNotMatch(String(url), /offset=/); }
    return { ok: true, json: async () => ({ cards: [{ id: String(page) }], has_more: page === 1, next_cursor: 'cursor' }) };
  } });
  assert.equal((await api.list()).length, 2);
});

test('legacy titles use exact code phrases, single-word and fuzzy matches do not suppress', () => {
  const clusters = clusterDefects(normalized());
  const result = deduplicate(clusters, [{ number: 99, state: 'open', title: 'Fix duplicate chat on reconnect' }]);
  assert.equal(result[0].matches[0].id, 99);
});

test('CP API paginates, POSTS actual payload and rejects uncertain failures without retries', async () => {
  const calls = [];
  const api = auroraApi({ url: 'http://localhost:8780', token: 'test-only', fetchImpl: async (url, options) => {
    calls.push({ url: String(url), options });
    return { ok: true, json: async () => options.method === 'POST' ? { id: 't_created' } : calls.length === 1
      ? { cards: [{ id: 'a' }], has_more: true }
      : { cards: [{ id: 'b' }], has_more: false } };
  } });
  assert.deepEqual((await api.list()).map(c => c.id), ['a', 'b']);
  assert.match(calls[1].url, /offset=1/);
  const payload = cardPayload(clusterDefects(normalized())[0]);
  assert.deepEqual(await api.create(payload), { id: 't_created' });
  assert.deepEqual(JSON.parse(calls[2].options.body), payload);
  assert.equal(calls[2].options.redirect, 'error');
  let attempts = 0;
  const broken = auroraApi({ url: 'http://localhost', token: 'test', fetchImpl: async () => { attempts++; throw Error('private'); } });
  await assert.rejects(broken.create(payload), /uncertain/);
  assert.equal(attempts, 1);
});
