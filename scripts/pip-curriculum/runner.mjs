import { mkdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { selectEpisodes } from './curriculum.mjs';
import { perturb, validateConfig, gazeFor, verifyCoordination } from './perturbations.mjs';

export async function until(fn, { signal, timeoutMs = 180000 } = {}) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    signal?.throwIfAborted();
    const value = await fn();
    if (value) return value;
    if (Date.now() >= end) throw Error('Observation timed out; action not retried');
    await new Promise(r => setTimeout(r, 100));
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
  let admittedByRunner = false;
  const add = (type, data) => log.add(type, { episode: active?.id ?? null, level: active?.level ?? null, ...data });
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
      return o;
    },
    async say(text, { steering = false } = {}) {
      add('prompt_sent', { text });
      // Set before the request: a failed/ambiguous POST may still have been admitted.
      admittedByRunner = true;
      const admission = await deck.post('/api/chat', { text });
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
      add('episode_started', { definition: episode });
      try {
        if (episode.requires) await player.requireHelper(episode.requires, ctx);
        if (episode.gaze) await player.gaze(gazeFor(config, episode), ctx);
        const before = new Set((await ctx.observe()).chat?.map(m => m.id));
        ctx.episodeTraceSeq = traceSeq;
        let outcome;
        if (episode.perturb === 'sabotage' || episode.perturb === 'factory') outcome = await perturb(episode, ctx, before);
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
        const coordinationVerdict = episode.check === 'multi-helper' ? await verifyCoordination(episode, { ...ctx, outcome }) : null;
        const verdict = config.verify ? await config.verify(episode, { ...ctx, outcome }) : coordinationVerdict ?? { status: 'ungraded' };
        if (verdict?.status === 'failed' || verdict?.pass === false) throw Error('Independent episode verification failed');
        results.push({ id: episode.id, level: episode.level, status: 'completed', verdict, duration_ms: Date.now()-start });
        add('episode_completed', { outcome: results.at(-1), replies: outcome.replies });
      } catch (error) {
        results.push({ id: episode.id, level: episode.level, status: 'failed', reason: error.message });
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
        const stop = await cleanupDeck.post('/api/cancel', { body });
        if (stop.accepted !== true || stop.paused !== true) throw Error('Stop unconfirmed');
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