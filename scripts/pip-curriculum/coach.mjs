#!/usr/bin/env node
// Offline analysis first. No LLM, world effects, automatic retries or implicit filing.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const levels = ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7'];
import { FACTORY_FINDINGS } from './factory.mjs';
const weights = { critical: 4, high: 3, medium: 2, low: 1 };
const terminal = new Set(['done', 'archived', 'cancelled', 'canceled', 'closed', 'merged']);
const measured = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const mean = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
const label = (value, name) => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,127}$/.test(value))
    throw Error(`Invalid ${name}`);
  return value;
};

/** Canonical observer v1 input; transcript stays private, joined by episode identity. */
export function normalizeEpisodes(scorecards, transcripts = []) {
  const seen = new Set();
  return scorecards.map(card => {
    if (card.version !== 1 || card.schema !== 'pip-episode-scorecard/v1')
      throw Error('Unsupported observer scorecard version');
    const episode = card.episode;
    const id = label(episode?.id, 'episode.id');
    const level = typeof episode.level === 'number' ? `L${episode.level}` : episode.level;
    if (!levels.includes(level) || typeof card.passed !== 'boolean' || !Array.isArray(card.defects))
      throw Error(`Invalid scorecard for ${id}`);
    if (!['pass', 'fail', 'incomplete'].includes(card.status) || card.passed !== (card.status === 'pass'))
      throw Error(`Inconsistent observer status for ${id}`);
    const candidates = transcripts.filter(t => t.id === id && String(t.level).replace(/^L/, '') === level.slice(1));
    if (candidates.length > 1) throw Error(`Ambiguous transcripts for ${id}; analyze each run separately`);
    const transcript = candidates[0];
    const runId = label(episode.runId ?? card.runId ?? (transcript?.startedAt ? hash(transcript.startedAt).slice(0, 16) : id), 'runId');
    const identity = `${runId}:${id}`;
    if (seen.has(identity)) throw Error(`Duplicate episode ${identity}`);
    seen.add(identity);
    if (transcript && (transcript.version !== 1 || !Array.isArray(transcript.events)))
      throw Error(`Invalid transcript for ${identity}`);
    if (transcripts.length && !transcript) throw Error(`Missing matching transcript for ${identity}`);
    const defects = card.defects.map(defect => {
      const code = label(defect.code, 'defect.code');
      const category = label(defect.category ?? 'failure', 'defect.category');
      const severity = ({ error: 'high', warning: 'medium' })[defect.severity] ?? defect.severity ?? 'medium';
      if (!Object.hasOwn(weights, severity)) throw Error(`Invalid severity for ${code}`);
      return { code, category, severity,
        // A typed rootCause refines a symptom; prose is never used as an identity.
        rootCause: label(defect.rootCause ?? code, 'defect.rootCause') };
    });
    if (card.passed && defects.some(d => weights[d.severity] >= weights.high))
      throw Error(`Passing episode ${id} contains error defects`);
    const efficiency = card.efficiency ?? {};
    const metrics = { blocksPerSecond: efficiency.blocksPerSecond,
      llmP50Ms: efficiency.modelPortLatencyMs?.p50, llmP95Ms: efficiency.modelPortLatencyMs?.p95,
      tokens: efficiency.promptTokens?.total, durationMs: efficiency.durationMs, llmRounds: efficiency.llmRounds };
    return { id, runId, identity, level, passed: card.passed, mode: card.mode ?? 'unknown', status: card.status,
      defects, metrics, evidenceDigest: hash({ card, transcript: transcript ?? null }),
      hasTranscript: Boolean(transcript),
      commit: /^[0-9a-f]{40,64}$/.test(card.commit ?? transcript?.commit ?? '') ? (card.commit ?? transcript.commit) : null };
  });
}

export function clusterDefects(episodes) {
  const clusters = new Map();
  for (const episode of episodes) {
    // Frequency counts affected episodes, not repeated messages within one trace.
    for (const defect of episode.defects) {
      const key = hash([defect.category, defect.rootCause]);
      let cluster = clusters.get(key);
      if (!cluster) {
        cluster = { key, category: defect.category, rootCause: defect.rootCause,
          severity: defect.severity, codes: [], episodes: [] };
        clusters.set(key, cluster);
      }
      if (weights[defect.severity] > weights[cluster.severity]) cluster.severity = defect.severity;
      if (!cluster.codes.includes(defect.code)) cluster.codes.push(defect.code);
      if (!cluster.episodes.some(e => e.identity === episode.identity)) cluster.episodes.push(episode);
    }
  }
  return [...clusters.values()].map(cluster => ({ ...cluster, codes: cluster.codes.sort(),
    frequency: cluster.episodes.length, rank: weights[cluster.severity] * cluster.episodes.length }))
    .sort((a, b) => b.rank - a.rank || weights[b.severity] - weights[a.severity] || a.key.localeCompare(b.key));
}

export function deduplicate(clusters, existing) {
  return clusters.map(cluster => {
    const marker = `pip-coach:${cluster.key}`;
    const matches = existing.filter(item => {
      if (terminal.has(String(item.status ?? item.state ?? '').toLowerCase())) return false;
      if (item.lane && item.lane !== 'craftmax') return false;
      const metadata = item.metadata?.pip_coach;
      if (metadata?.key === cluster.key || `${item.title ?? ''}\n${item.body ?? ''}`.includes(marker)) return true;
      if (metadata?.category === cluster.category && metadata?.rootCause === cluster.rootCause) return true;
      // Conservative legacy-title match: exact normalized multi-word code phrase, no fuzzy similarity.
      const words = text => String(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const title = ` ${words(item.title ?? '')} `;
      return [cluster.rootCause, ...cluster.codes].some(code => {
        const phrase = words(code);
        return phrase.split(' ').length >= 2 && title.includes(` ${phrase} `);
      });
    }).map(item => ({ id: item.id ?? item.number, title: item.title, url: item.html_url ?? item.url ?? null }));
    return { ...cluster, matches };
  });
}

export function cardPayload(cluster) {
  const telemetry = summarizeMetrics(cluster.episodes);
  const cases = cluster.episodes.map(e => ({ id: e.id, runId: e.runId, level: e.level,
    evidenceDigest: e.evidenceDigest, transcriptAvailable: e.hasTranscript }));
  return {
    title: `Pip: fix ${cluster.rootCause} (${cluster.severity}, ${cluster.frequency} episodes)`,
    lane: 'craftmax', created_by: 'pip-coach', status: 'ready', max_runs: 10,
    priority: 500 + weights[cluster.severity] * 10,
    idempotency_key: `pip-coach:${cluster.key}`,
    metadata: { kind: 'code', role: 'builder', subsystem: 'ops',
      pip_coach: { key: cluster.key, category: cluster.category, rootCause: cluster.rootCause,
        codes: cluster.codes, cases, telemetry } },
    body: `<!-- pip-coach:${cluster.key} -->\n` +
      `Observed ${cluster.category}; root-cause hypothesis: ${cluster.rootCause}. Verify at the producer, not a UI workaround.\n\n` +
      `Reproduction steps:\n1. Retrieve the private observer scorecard and matching transcript for the episode/run IDs below.\n` +
      `2. Replay the affected episode with its original fixture/configuration and inspect the cited defect codes.\n` +
      `3. Reproduce the failing assertion before changing production code.\n\n` +
      `Defect codes: ${cluster.codes.join(', ')}.\n\n` +
      cluster.codes.filter(code => FACTORY_FINDINGS[code]).map(code => `Factory finding: ${FACTORY_FINDINGS[code]}\n`).join('') +
      `Affected episodes (private content omitted):\n${JSON.stringify(cases, null, 2)}\n\n` +
      `Measured telemetry (null = not measured):\n${JSON.stringify(telemetry, null, 2)}\n\n` +
      `Required invariant: add a permanent automated regression test that fails before the fix and passes after it. ` +
      `Retain independent controls and existing safety/authorization gates; do not weaken the evaluator.\n` +
      `Acceptance: run the targeted test, re-run these episode IDs at the fixed SHA, evaluate with pip-observer, ` +
      `then run pip-coach to append a new ledger entry. Missing/unrun evidence is not a pass. ` +
      `Tests using fixtures prove only offline behavior; do not claim native/world success without a live re-test.\n`,
  };
}

export function summarizeMetrics(episodes) {
  const metric = name => episodes.map(e => e.metrics[name]).filter(measured);
  return {
    avgBuildBlocksPerSec: mean(metric('blocksPerSecond')),
    avgLlmLatencyMs: mean(metric('llmLatencyMs')),
    avgLlmP50Ms: mean(metric('llmP50Ms')), avgLlmP95Ms: mean(metric('llmP95Ms')),
    totalTokens: metric('tokens').length ? metric('tokens').reduce((a, b) => a + b, 0) : null,
    samples: Object.fromEntries(['blocksPerSecond', 'llmLatencyMs', 'llmP50Ms', 'llmP95Ms', 'tokens']
      .map(name => [name, metric(name).length])),
  };
}

export function buildLedger(episodes, clusters, { now = new Date(), inventorySource = 'snapshot' } = {}) {
  return { version: 1, at: now.toISOString(), provenance: [...new Set(episodes.map(e => e.mode))].sort(),
    inventorySource, episodes: episodes.map(({ id, runId, level, passed, status, commit, evidenceDigest }) =>
      ({ id, runId, level, passed, status, commit, evidenceDigest })),
    levels: Object.fromEntries(levels.map(level => {
      const rows = episodes.filter(e => e.level === level);
      const passed = rows.filter(e => e.passed).length;
      return [level, { total: rows.length, passed, passRate: rows.length ? passed / rows.length : null }];
    })),
    ...summarizeMetrics(episodes),
    openDefects: clusters.map(c => ({ key: c.key, category: c.category, rootCause: c.rootCause,
      severity: c.severity, frequency: c.frequency, rank: c.rank, matches: c.matches ?? [] })),
    // Zero current failures is not evidence that previously filed cards are resolved.
    proposedFixes: clusters.filter(c => !c.matches?.length).length,
  };
}

export async function appendLedger(ledger, directory) {
  await mkdir(directory, { recursive: true });
  const stem = `${ledger.at.replaceAll(':', '-')}-${randomUUID()}`;
  const path = join(directory, `${stem}.json`);
  await writeFile(path, JSON.stringify(ledger, null, 2) + '\n', { flag: 'wx' });
  return path;
}

/** CP v1 list is cursor-paginated; a failed inventory read must stop filing. */
export function auroraApi({ url, token, fetchImpl = fetch }) {
  const base = new URL(url);
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) throw Error('Invalid CP URL');
  const request = async (path, payload) => {
    let response;
    try {
      response = await fetchImpl(new URL(path, base), { method: payload ? 'POST' : 'GET',
        redirect: 'error', signal: AbortSignal.timeout(30_000),
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        ...(payload ? { body: JSON.stringify(payload) } : {}) });
    } catch { throw Error('Aurora request failed; POST outcome may be uncertain, do not blindly retry'); }
    if (!response.ok) throw Error(`Aurora HTTP ${response.status}`);
    return response.json();
  };
  return { async list() {
    const cards = [], cursors = new Set(), ids = new Set();
    let cursor, offset = 0;
    do {
      const page = await request(`/v1/cards?lane=craftmax&limit=500${cursor ? `&after=${encodeURIComponent(cursor)}` : `&offset=${offset}`}`);
      if (!Array.isArray(page.cards) || typeof page.has_more !== 'boolean') throw Error('Invalid Aurora inventory');
      const fresh = page.cards.filter(card => card.id && !ids.has(card.id));
      if (fresh.length !== page.cards.length || (page.has_more && !fresh.length))
        throw Error('Aurora pagination made no progress');
      for (const card of fresh) ids.add(card.id);
      cards.push(...fresh);
      if (!page.has_more) break;
      offset += fresh.length;
      if (offset > 100_000) throw Error('Aurora inventory exceeds page budget');
      cursor = page.next_cursor ?? undefined;
      if (cursor && cursors.has(cursor)) throw Error('Invalid Aurora pagination');
      if (cursor) cursors.add(cursor);
    } while (true);
    return cards;
  }, create: payload => request('/v1/cards', payload) };
}

export async function openPullRequests() {
  const { stdout } = await exec('gh', ['api', 'repos/softmax-universe/craftmax/pulls?state=open&per_page=100',
    '--paginate', '--slurp'], { timeout: 30_000, maxBuffer: 16 * 1024 * 1024 });
  return JSON.parse(stdout).flat();
}

const readJson = async path => JSON.parse(await readFile(resolve(path), 'utf8'));
export async function main(argv = process.argv.slice(2), { env = process.env, out = console.log, makeApi = auroraApi, listPrs = openPullRequests } = {}) {
  const { values } = parseArgs({ args: argv, options: {
    scorecard: { type: 'string', multiple: true }, transcript: { type: 'string', multiple: true },
    existing: { type: 'string' }, 'dry-run': { type: 'boolean' }, 'file-cards': { type: 'boolean' },
    authorized: { type: 'boolean' }, 'live-evidence': { type: 'boolean' }, 'ledger-dir': { type: 'string' },
  } });
  if (!values.scorecard?.length) throw Error('At least one --scorecard is required');
  if (values['dry-run'] && values['file-cards']) throw Error('Choose --dry-run or --file-cards');
  if (values['file-cards'] && (!values.authorized || !env.HERMES_AURORA_CP_URL || !env.HERMES_AURORA_CP_TOKEN))
    throw Error('Filing requires --authorized and HERMES_AURORA_CP_URL/TOKEN');
  const episodes = normalizeEpisodes(await Promise.all(values.scorecard.map(readJson)),
    await Promise.all((values.transcript ?? []).map(readJson)));
  let existing = values.existing ? await readJson(values.existing) : [];
  if (!Array.isArray(existing)) throw Error('--existing must contain a JSON array of cards/PRs');
  let api;
  if (values['file-cards']) {
    api = makeApi({ url: env.HERMES_AURORA_CP_URL, token: env.HERMES_AURORA_CP_TOKEN });
    // Always refresh both inventories, even when an offline snapshot was supplied.
    existing = [...existing, ...await api.list(), ...await listPrs()];
    if (!values['live-evidence'] || episodes.some(e => e.mode === 'fixture' || !e.hasTranscript))
      throw Error('Filing requires --live-evidence and matching transcripts (fixtures cannot file)');
  }
  const clusters = deduplicate(clusterDefects(episodes), existing);
  const proposals = clusters.filter(c => !c.matches.length).map(cardPayload);
  const filed = [];
  for (const proposal of proposals) {
    if (api) {
      const response = await api.create(proposal);
      const card = response.card ?? response.task ?? response;
      if (!card.id) throw Error('Aurora create response missing card ID; inspect idempotency key before retry');
      filed.push({ key: proposal.metadata.pip_coach.key, id: card.id });
      const cluster = clusters.find(c => c.key === proposal.metadata.pip_coach.key);
      cluster.matches.push({ id: card.id, title: proposal.title, url: null });
    }
  }
  const ledger = buildLedger(episodes, clusters, { inventorySource: api ? 'live-cp-and-github' : values.existing ? 'snapshot' : 'not-checked' });
  // Dry-run is side-effect free unless an explicit ledger directory is supplied.
  const ledgerPath = values['ledger-dir'] || !values['dry-run']
    ? await appendLedger(ledger, resolve(values['ledger-dir'] ?? 'docs/curriculum/runs')) : null;
  const result = { version: 1, proposals, duplicates: clusters.filter(c => c.matches.length).map(c =>
    ({ key: c.key, matches: c.matches })), filed, ledger, ledgerPath };
  out(JSON.stringify(result, null, 2));
  return result;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(`pip-coach: ${error.message}`); process.exitCode = 1; });
}
