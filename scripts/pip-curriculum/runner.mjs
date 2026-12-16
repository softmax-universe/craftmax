import { mkdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { selectEpisodes } from './curriculum.mjs';
import { liveGates } from './scorecard.mjs';
import { perturb, validateConfig, gazeFor, OWNS_TURN, verifyCoordination } from './perturbations.mjs';

export async function until(fn, { signal, timeoutMs = 180000 } = {}) {
  const end = Date.now() + timeoutMs;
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
    if (timeoutMs > 0 && Date.now() >= end) throw expired();
    if (value) return value;
    const remaining = end - Date.now();
    if (remaining <= 0) throw expired();
    await new Promise(r => setTimeout(r, Math.min(100, remaining)));
  }
}
export function httpDeck(origin, signal) {
  const url = new URL(origin);
  if (!['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) || url.protocol !== 'http:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw Error('Flightdeck origin must be a loopback HTTP origin');
  origin = url.origin;
  const request = async (path, value) => {
    const response = await fetch(origin + path, { signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      ...(value === undefined ? {} : { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(value) }) });
    if (!response.ok) throw Error(`Flightdeck ${path}: HTTP ${response.status}`);
    return response.json();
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
// Correlation for the next chat POST. An explicit steer or a plain chat sent while
// the runner's turn is still active must carry that turn's ID (the daemon treats a
// chat during an active turn as steering and rejects any other correlation).
export const chatCorrelation = (turn, steering, active) =>
  steering || (turn && active) ? turn : randomUUID().replaceAll('-', '');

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
  let admittedByRunner = false, turn;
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
    async say(text, { steering = false } = {}) {
      add('prompt_sent', { text });
      latency.submitAt ??= Date.now();
      // Set before the request: a failed/ambiguous POST may still have been admitted.
      admittedByRunner = true;
      // The daemon turns a plain chat into steering while a turn is active and then
      // requires that turn's correlation; otherwise mint a fresh ID so cleanup can
      // address it even if the POST outcome is ambiguous.
      const active = turn ? (await deck.overview()).status?.busy === true : false;
      turn = chatCorrelation(turn, steering, active);
      // Reusing an active turn must be explicit steering: if it settles before the
      // POST lands, the daemon accepts steering against the settled correlation but
      // rejects a plain chat reusing it as an already-admitted request.
      const admission = await deck.post('/api/chat', { text, correlation_id: turn, ...(steering || active ? { steering: true } : {}) });
      add('chat_admission', { admission });
      if (admission.accepted !== true || (steering && admission.steering !== true)) throw Error('Chat was not admitted in the expected mode');
      return admission;
    },
    async settle(before) {
      return ctx.wait(async () => {
        const o = await ctx.observe();
        const replies = o.chat?.filter(m => m.role === 'cogent' && !before.has(m.id));
        return !o.status.busy && replies?.length ? { overview: o, replies } : false;
      });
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
      try {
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
        const gates = liveGates({ actionRequired: episode.actionRequired !== false, latency: latencyMs(), actions: episodeActions, budget: config.latencyBudget,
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
        results.push({ id: episode.id, level: episode.level, status: 'failed', reason: error.message, latency: latencyMs() });
        add('episode_failed', { reason: error.message });
        status = 'failed'; break;
      }
    }
  } catch (error) { status = 'failed'; add('run_failed', { reason: error.message }); }
  finally {
    // Do not leave admitted jobs running when a perturbation/timeout fails, but
    // never stop pre-existing owner work if this runner admitted no turn.
    try {
      if (body && admittedByRunner) {
        const current = await cleanupDeck.overview();
        if (current.server_session !== serverSession || current.state?.body !== body) throw Error('Cleanup binding changed');
        const stop = await cleanupDeck.post('/api/command', { op: 'stop', turn, body });
        // Admission alone is not Stop: require the guest cancellation commit AND
        // the adapter's terminal receipt. Never retry an uncertain Stop.
        if (stop.ok !== true || stop.result?.guest?.committed?.journal?.status !== 'committed' ||
            stop.result?.stop?.result?.status !== 'done' || stop.result?.stop?.result?.code !== 'stopped')
          throw Error('Stop unconfirmed');
      }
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