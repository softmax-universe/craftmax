import { mkdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { selectEpisodes } from './curriculum.mjs';
import { liveGates } from './scorecard.mjs';
import { perturb, validateConfig, gazeFor, OWNS_TURN, verifyCoordination } from './perturbations.mjs';

// `progress` (optional) returns a token that changes whenever the observed work
// advances (e.g. a new action receipt). While the token keeps changing the
// deadline slides forward by `timeoutMs`, so a long but actively progressing
// build is not failed as a stall; `maxMs` is the absolute cap from the start.
// A progressing build may outlast the stall budget many times over (L2 hallway clears and
// fills in 96-cell parcels), so the absolute cap is generous; stalls still fail at `timeoutMs`.
export const PROGRESS_CAP_FACTOR = 10;
export async function until(fn, { signal, timeoutMs = 180000, progress, maxMs = timeoutMs * (progress ? PROGRESS_CAP_FACTOR : 3) } = {}) {
  const begin = Date.now();
  let end = begin + timeoutMs, seen = progress?.();
  let first = true;
  const expired = () => Error('Observation timed out; action not retried');
  for (;;) {
    signal?.throwIfAborted();
    // A zero budget permits one immediate observation, but never a retry.
    if (!first && Date.now() >= end) throw expired();
    first = false;
    let value;
    try { value = await fn(); } catch (error) {
      signal?.throwIfAborted();
      // Retry observation only, within the original deadline. Never replay an action.
      if (error.name !== 'TimeoutError' && error.code !== 'ETIMEDOUT') throw error;
    }
    signal?.throwIfAborted();
    if (!value && progress) {
      const token = progress();
      if (token !== seen) { seen = token; end = Math.max(end, Math.min(begin + maxMs, Date.now() + timeoutMs)); }
    }
    if (timeoutMs > 0 && Date.now() >= end) throw expired();
    if (value) return value;
    const remaining = end - Date.now();
    if (remaining <= 0) throw expired();
    await new Promise(r => setTimeout(r, Math.min(100, remaining)));
  }
}
// Reads are idempotent, so a transient request timeout is retried (never past an abort of `signal`).
// POSTs are never replayed; the Stop command gets a longer budget because a helper that is
// mid-build commits its journal before acknowledging (#1231: cleanup Stop aborted at 10s).
export const DECK_READ_TIMEOUT_MS = 10000;
export const DECK_COMMAND_TIMEOUT_MS = 60000;
export const DECK_READ_ATTEMPTS = 3;
export function httpDeck(origin, signal, { readTimeoutMs = DECK_READ_TIMEOUT_MS, commandTimeoutMs = DECK_COMMAND_TIMEOUT_MS, readAttempts = DECK_READ_ATTEMPTS } = {}) {
  const url = new URL(origin);
  if (!['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) || url.protocol !== 'http:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw Error('Flightdeck origin must be a loopback HTTP origin');
  origin = url.origin;
  const request = async (path, value) => {
    const isRead = value === undefined;
    const timeout = isRead ? readTimeoutMs : path === '/api/command' ? commandTimeoutMs : readTimeoutMs;
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(origin + path, { signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
          ...(isRead ? {} : { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(value) }) });
        if (!response.ok) throw Error(`Flightdeck ${path}: HTTP ${response.status}`);
        return await response.json();
      } catch (error) {
        signal.throwIfAborted();
        if (!isRead || attempt >= readAttempts || (error?.name !== 'TimeoutError' && error?.code !== 'ETIMEDOUT')) throw error;
      }
    }
  };
  return { get: path => request(path), post: (path, value) => request(path, value), overview: () => request('/api/overview') };
}

// Append-only private JSONL. Types deliberately match pip-e2e/pip-observer's
// prompt_sent/action_request/action_receipt/body_state/chat_message vocabulary.
export function transcript(directory, runId) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  let seq = 0;
  const path = join(directory, 'events.jsonl');
  // Never splice a new run onto an existing transcript.
  writeFileSync(path, '', { flag: 'wx', mode: 0o600 });
  return { path, add(type, data = {}) {
    const row = { schema_version: 1, run_id: runId, seq: ++seq, at: Date.now(), type, ...data };
    appendFileSync(path, JSON.stringify(row) + '\n', { mode: 0o600 });
    return row;
  } };
}
export async function run(options, config = {}) {
  const episodes = selectEpisodes(options);
  validateConfig(config, episodes);
  const runId = randomUUID(), directory = resolve(options.output ?? `.pip-curriculum/${runId}`);
  const log = transcript(directory, runId), results = [];
  const controller = new AbortController();
  const interrupt = () => controller.abort(Error('Curriculum interrupted'));
  process.once('SIGINT', interrupt); process.once('SIGTERM', interrupt);
  const signal = controller.signal;
  const deck = config.deck ?? httpDeck(options.origin, signal);
  const cleanupDeck = config.deck ?? httpDeck(options.origin, new AbortController().signal);
  let player, active = false, traceSeq = null, body, serverSession;
  // True once this runner has submitted a chat turn. Until then any running work
  // belongs to the owner, so cleanup must never send Stop.
  let admittedByRunner = false, turn, stopped = false;
  const add = (type, data) => log.add(type, { episode: active?.id ?? null, level: active?.level ?? null, ...data });
  // Per-episode latency from first submission to first observation (conservative
  // upper bounds including polling/HTTP delay; not fabricated server timestamps).
  let episodeActions = [];
  let latency = { submitAt: null, firstReplyAt: null, firstActionAt: null };
  const latencyMs = () => ({ submit_to_first_reply_ms: latency.submitAt !== null && latency.firstReplyAt !== null ? latency.firstReplyAt - latency.submitAt : null,
    submit_to_first_action_ms: latency.submitAt !== null && latency.firstActionAt !== null ? latency.firstActionAt - latency.submitAt : null });
  const ctx = { runId, deck, signal, timeoutMs: options.timeoutMs, config, add,
    wait: fn => until(fn, { signal, timeoutMs: options.timeoutMs }),
    async observe() {
      const trace = await deck.get('/api/trace');
      const entries = trace.entries ?? [];
      const baseline = traceSeq === null;
      if (traceSeq !== null && (entries.at(-1)?.seq ?? 0) < traceSeq) throw Error('Flightdeck trace sequence rollback; no replay');
      if (traceSeq !== null && entries.length && entries[0].seq > traceSeq + 1) throw Error('Flightdeck trace gap; evidence incomplete');
      for (const row of entries.filter(e => traceSeq === null || e.seq > traceSeq)) {
        if (!baseline) {
          if (row.kind === 'action') episodeActions.push(row);
          if (latency.submitAt !== null && row.kind === 'cogent') latency.firstReplyAt ??= Date.now();
          if (latency.submitAt !== null && row.kind === 'action' && row.phase === 'dispatch-attempt') latency.firstActionAt ??= Date.now();
          if (row.kind === 'action') add(row.phase === 'result' ? (row.source === 'adapter' ? 'action_receipt' : 'action_disposition') : 'action_request', { entry: row, id: row.id, source: row.source, op: row.op,
            method: row.op, params: { body: row.body, args: row.args },
            receipt: row.receipt, result: row.receipt?.result, error: row.receipt?.error });
          else if (row.kind === 'cogent') add('chat_message', { message: row });
          else add('deck_trace', { entry: row });
        }
        traceSeq = row.seq;
      }
      if (traceSeq === null) traceSeq = 0;
      const o = await deck.overview();
      if (!o.status?.connected || (body && o.state?.body !== body) || o.server_session !== serverSession) throw Error('Flightdeck binding lost or selected helper changed; no replay');
      add('body_state', { params: o.state });
      if (latency.submitAt !== null && o.chat?.some(m => m.role === 'cogent' && !ctx.beforeChat.has(m.id))) latency.firstReplyAt ??= Date.now();
      return o;
    },
    async stop(client = deck) {
      const current = await client.overview();
      if (current.server_session !== serverSession || current.state?.body !== body) throw Error('Stop binding lost; no replay');
      // Mark before sending: an uncertain POST must not be repeated by cleanup.
      stopped = true;
      const result = await client.post('/api/command', { op: 'stop', turn, body });
      if (result.ok !== true || result.result?.guest?.committed?.journal?.status !== 'committed' ||
          result.result?.stop?.result?.status !== 'done' || result.result?.stop?.result?.code !== 'stopped')
        throw Error('Follow Stop unconfirmed');
      add('follow_stopped', { source: 'daemon-stop' });
    },
    async say(text, { steering = false } = {}) {
      add('prompt_sent', { text });
      latency.submitAt ??= Date.now();
      // Set before the request: a failed/ambiguous POST may still have been admitted.
      admittedByRunner = true;
      const active = turn ? (await deck.overview()).status?.busy === true : false;
      if (!steering && !active) turn = randomUUID().replaceAll('-', '');
      stopped = false;
      const admission = await deck.post('/api/chat', { text, correlation_id: turn, ...(steering || active ? { steering: true } : {}) });
      add('chat_admission', { admission });
      if (admission.accepted !== true || (steering && admission.steering !== true)) throw Error('Chat was not admitted in the expected mode');
      return admission;
    },
    async settle(before) {
      // A helper that is still busy and keeps emitting action receipts is working,
      // not stalled: slide the observation deadline (bounded by PROGRESS_CAP_FACTOR x the budget).
      return until(async () => {
        const o = await ctx.observe();
        const replies = o.chat?.filter(m => m.role === 'cogent' && !before.has(m.id));
        return !o.status.busy && replies?.length ? { overview: o, replies } : false;
      }, { signal, timeoutMs: options.timeoutMs, progress: () => episodeActions.length });
    },
  };
  let status = 'completed';
  try {
    if (!config.player) {
      const { openPlayer } = await import('./player.mjs');
      player = await openPlayer({ config, signal, watch: options.watch, add });
    } else player = config.player;
    ctx.player = player;
    const initial = await ctx.wait(async () => {
      const o = await deck.overview();
      return o.status?.connected && !o.status.busy && o.state?.body ? o : false;
    });
    body = initial.state.body;
    serverSession = initial.server_session;
    if (typeof serverSession !== 'string' || !serverSession) throw Error('Flightdeck server session missing');
    ctx.body = body;
    await ctx.observe();
    add('run_started', { minecraft: '26.4', runtime: 'native-coglet', watch: Boolean(options.watch), body });
    if (options.watch) console.error(`Watch Flightdeck at ${options.origin}; join Fabric 26.4 at FABRIC_MC_PORT (watch mode uses your configured online owner)`);
    for (const episode of episodes) {
      active = episode;
      const start = Date.now();
      latency = { submitAt: null, firstReplyAt: null, firstActionAt: null };
      episodeActions = [];
      add('episode_started', { definition: episode });
      let gates = null;
      try {
        if (stopped) {
          await ctx.observe();
          const resume = await deck.post('/api/command', { op: 'resume', turn });
          if (resume.ok !== true || resume.result?.paused !== false)
            throw Error('Resume unconfirmed; no new turn admitted');
          stopped = false;
        }
        if (episode.requires) await player.requireHelper(episode.requires, ctx);
        if (episode.gaze) await player.gaze(gazeFor(config, episode), ctx);
        const before = new Set((await ctx.observe()).chat?.map(m => m.id));
        ctx.beforeChat = before;
        ctx.episodeTraceSeq = traceSeq;
        let outcome;
        if (OWNS_TURN.has(episode.perturb)) outcome = await perturb(episode, ctx, before);
        else {
          await ctx.say(episode.text);
          if (episode.perturb) await perturb(episode, ctx, before);
          outcome = await ctx.settle(before);
        }
        if (episode.check === 'near-owner') {
          const s = outcome.overview.state?.data;
          const a = s?.pos, b = s?.owner?.pos;
          if (!a || !b || Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z) > 4) throw Error('Helper not within four blocks of owner');
        }
        if (episode.check === 'memory-world' && !outcome.overview.memory?.world?.builds?.length) throw Error('memory/world missing builds');
        // A diagnostic run can complete without a rubric verdict. Never label
        // reply/idle, a reference blueprint, or memory metadata a world pass.
        gates = liveGates({ actionRequired: episode.actionRequired !== false, latency: latencyMs(), actions: episodeActions, budget: config.latencyBudget,
          forbidFollowAfterBuild: episode.perturb === 'follow-to-build-preempt' });
        add('episode_gates', gates);
        if (!gates.passed) throw Error(`Live gates failed: ${gates.defects.map(d => d.code).join(', ')}`);
        const coordinationVerdict = episode.check === 'multi-helper' ? await verifyCoordination(episode, { ...ctx, outcome }) : null;
        const verdict = config.verify ? await config.verify(episode, { ...ctx, outcome }) : coordinationVerdict ?? { status: 'ungraded' };
        if (verdict?.status === 'failed' || verdict?.pass === false) throw Error('Independent episode verification failed');
        results.push({ id: episode.id, level: episode.level, status: 'completed', verdict, duration_ms: Date.now()-start, latency: latencyMs(), gates });
        add('episode_latency', latencyMs());
        add('episode_completed', { outcome: results.at(-1), replies: outcome.replies });
      } catch (error) {
        results.push({ id: episode.id, level: episode.level, status: 'failed', reason: error.message, latency: latencyMs(), gates });
        add('episode_failed', { reason: error.message });
        status = 'failed'; break;
      }
    }
  } catch (error) { status = 'failed'; add('run_failed', { reason: error.message }); }
  finally {
    // Do not leave admitted jobs running when a perturbation/timeout fails, but
    // never stop pre-existing owner work if this runner admitted no turn.
    try {
      if (body && admittedByRunner && !stopped) await ctx.stop(cleanupDeck);
    }
    catch { status = 'failed'; add('cleanup_failed', { reason: 'Stop unconfirmed; inspect Flightdeck before another run' }); }
    if (!admittedByRunner) add('cleanup_skipped', { reason: 'No turn admitted by runner; Stop not sent' });
    await player?.close?.();
    process.removeListener('SIGINT', interrupt); process.removeListener('SIGTERM', interrupt);
  }
  const report = { schema_version: 1, run_id: runId, kind: 'pip-curriculum', mode: 'live', status,
    evidence: 'diagnostic; completed episodes are not automatic curriculum/world acceptance', results,
    not_run: episodes.slice(results.length).map(e => e.id), events: log.path };
  log.add('run_completed', { status });
  writeFileSync(join(directory, 'episodes.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  return report;
}