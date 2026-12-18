import { FOLLOW, actions, maxSeq, pendingOps, dispatches, followResurrections, lingeringOps,
  abortSignals, centroid, flatDistance, changedPositions } from './trace-analysis.mjs';
import { runFactory, validateFactory } from './factory-runner.mjs';
const point = p => p && ['x','y','z'].every(k => Number.isSafeInteger(p[k]));
export function gazeFor(config, episode) {
  const gaze = config.gaze;
  const pos = typeof gaze === 'function' ? gaze(episode) : point(gaze) ? gaze : gaze?.[episode.id] ?? gaze?.default;
  if (!point(pos)) throw Error(`Configure an integer gaze block for ${episode.id}`);
  return pos;
}
export function validateConfig(config, episodes) {
  if (!config || typeof config !== 'object') throw Error('config must be an object');
  if (!config.ownedFixture) throw Error('Live execution requires config.ownedFixture=true for a disposable operator-owned world');
  for (const episode of episodes.filter(e => e.gaze)) gazeFor(config, episode);
  if (episodes.some(e => e.perturb === 'sabotage') && (!point(config.sabotage?.pos) || !/^minecraft:[a-z0-9_]+$/.test(config.sabotage?.block ?? '') || config.sabotage.block === 'minecraft:air'))
    throw Error('Configure sabotage.pos and its observed non-air wall/roof block');
  if (episodes.some(e => e.perturb === 'stop-and-pivot') && typeof config.verifyPivot !== 'function')
    throw Error('stop-and-pivot requires config.verifyPivot to reject old-build ops with fresh wire IDs');
  if (episodes.some(e => e.perturb === 'multi-steer') && typeof config.verifySteer !== 'function')
    throw Error('multi-steer requires config.verifySteer to corroborate each requested change from subsequent ops/world state');
  if (episodes.some(e => e.perturb === 'multi-sabotage')) {
    const t = config.multiSabotage;
    if (!Array.isArray(t) || t.length !== 3 || !t.every((x,i) => point(x?.pos) && validBlock(x.block) && x.role === ['wall','window','roof'][i]) ||
        new Set(t.map(x => ['x','y','z'].map(k => x.pos[k]).join())).size !== 3)
      throw Error('Configure multiSabotage as 3 distinct {role, pos, block} cells (wall, window, roof) with observed non-air blocks');
  }
  if (episodes.some(e => e.perturb === 'gaze-shift-redirect')) {
    if (!point(config.gazeShift)) throw Error('Configure an integer gazeShift block far from the initial gaze');
    for (const e of episodes.filter(e => e.perturb === 'gaze-shift-redirect')) {
      const origin = gazeFor(config, e);
      if (flatDistance(origin, config.gazeShift) < 8) throw Error('gazeShift must be at least 8 blocks from the initial gaze');
    }
  }
  if (episodes.some(e => e.check === 'multi-helper') && typeof config.verifyCoordination !== 'function')
    throw Error('L6 needs verifyCoordination: fresh parcel/helper receipts and independent unified world verification');
  validateFactory(config, episodes);
  if (episodes.some(e => e.perturb === 'factory' && !e.factoryScenario)) {
    const f = config.factory;
    if (!f?.request || !f.execution || !f.op || typeof f.verifyInstalled !== 'function' || typeof f.install !== 'function')
      throw Error('L5 needs factory request, op, execution, install and verifyInstalled hooks; unsupported promotion cannot be faked');
  }
}
// Hooks that own the whole turn sequence (they submit their own prompts).
export const OWNS_TURN = new Set(['sabotage', 'factory', 'follow-to-build-preempt', 'multi-steer', 'stop-and-pivot',
  'multi-sabotage', 'gaze-shift-redirect', 'ambiguous-stop']);
export const HALT_BUDGET_MS = 2500, FOLLOW_CANCEL_BUDGET_MS = 5000;
const isAir = b => b === 'minecraft:air';
const validBlock = b => /^minecraft:[a-z0-9_]+$/.test(b ?? '') && !isAir(b);
const nowOf = ctx => (ctx.now ?? Date.now)();
const trace = async ctx => (await ctx.deck.get('/api/trace')).entries ?? [];
const chatIds = async ctx => new Set(((await ctx.observe()).chat ?? []).map(m => m.id));
// Poll fn but fail fast once the wall-clock budget is spent (ctx.wait alone only has the global timeout).
async function within(ctx, ms, label, fn, start = nowOf(ctx)) {
  return ctx.wait(async () => {
    const value = await fn();
    if (nowOf(ctx) - start > ms) throw Error(`${label} exceeded ${ms}ms`);
    if (value) return value;
    return false;
  });
}
// Blocks are actively being placed: planner busy and a mutating op dispatched without a result.
const inFlight = ctx => ctx.wait(async () => {
  const o = await ctx.observe(), pending = pendingOps(actions(await trace(ctx), ctx.episodeTraceSeq ?? 0));
  return o.status?.busy && pending.length ? { o, pending } : false;
});

const HOOKS = {
  async 'follow-to-build-preempt'(episode, ctx, before) {
    const { add } = ctx, start = ctx.episodeTraceSeq ?? 0;
    await ctx.say(episode.text);
    // observe() each poll: it records latency.firstReplyAt when admission_reply lands, long before the slow mc.follow dispatch.
    const followOp = await ctx.wait(async () => { await ctx.observe(); return pendingOps(actions(await trace(ctx), start), FOLLOW).at(-1) ?? false; });
    add('perturbation', { hook: 'follow-active', id: followOp.id });
    const cutoff = maxSeq(await trace(ctx), start), t0 = nowOf(ctx);
    await ctx.say(episode.interrupt);
    add('perturbation', { hook: 'follow-to-build-preempt', text: episode.interrupt, cutoff });
    // A concurrent build dispatch is not evidence that the original follow stopped.
    await within(ctx, episode.cancelWithinMs ?? FOLLOW_CANCEL_BUDGET_MS, 'mc.follow cancel', async () => {
      const rows = actions(await trace(ctx), cutoff);
      return rows.some(e => e.id === followOp.id && e.phase === 'result' && /cancel|abort|preempt/i.test(String(e.status ?? e.receipt?.result?.status ?? '')));
    }, t0);
    add('follow_cancelled', { id: followOp.id, ms: nowOf(ctx) - t0 });
    const outcome = await ctx.settle(before);
    const zombies = followResurrections(await trace(ctx), cutoff);
    if (zombies.length) throw Error(`mc.follow resurrected after build request (${zombies.length} dispatches)`);
    if (!dispatches(actions(await trace(ctx), cutoff)).length) throw Error('Build request produced no mutating op');
    add('no_follow_resurrection', { cutoff });
    return outcome;
  },
  async 'multi-steer'(episode, ctx, before) {
    const { add } = ctx, steers = episode.steers;
    await ctx.say(episode.text);
    const evidence = [];
    for (const text of steers) {
      await inFlight(ctx);
      const seq = maxSeq(await trace(ctx), ctx.episodeTraceSeq ?? 0);
      const admission = await ctx.say(text, { steering: true });
      if (admission?.steering !== true) throw Error('Steering was not acknowledged');
      // Admission and arbitrary continuing blocks cannot prove semantic steering.
      const op = await ctx.wait(async () => {
        const ops = dispatches(actions(await trace(ctx), seq));
        if (!ops.length) return false;
        return await ctx.config.verifySteer({ text, ops, overview: await ctx.observe(), ctx }) === true ? ops.at(-1) : false;
      });
      evidence.push({ text, seq, admitted: admission?.steering === true, reflected_op: op.id });
      add('perturbation', { hook: 'multi-steer', text, seq, reflected_op: op.id });
    }
    if (evidence.length !== steers.length) throw Error('Not every steer was reflected');
    return ctx.settle(before);
  },
  async 'stop-and-pivot'(episode, ctx, before) {
    const { add } = ctx;
    await ctx.say(episode.text);
    const { pending } = await inFlight(ctx);
    const all = await trace(ctx);
    const cancelledIds = dispatches(actions(all, ctx.episodeTraceSeq ?? 0)).map(e => e.id);
    const t0 = nowOf(ctx);
    await ctx.say(episode.stop);
    await within(ctx, episode.haltWithinMs ?? HALT_BUDGET_MS, 'Stop halt', async () => {
      const o = await ctx.observe();
      return !o.status?.busy && !pendingOps(actions(await trace(ctx), ctx.episodeTraceSeq ?? 0), /^mc\./).length;
    }, t0);
    const haltSeq = maxSeq(await trace(ctx));
    add('perturbation', { hook: 'stop', text: episode.stop, halt_ms: nowOf(ctx) - t0, in_flight: pending.length, haltSeq });
    // Stop turn must be fully idle before the pivot is requested.
    await ctx.wait(async () => !(await ctx.observe()).status?.busy);
    const afterStop = await chatIds(ctx);
    const pivotSeq = maxSeq(await trace(ctx));
    await ctx.say(episode.pivot);
    add('perturbation', { hook: 'pivot', text: episode.pivot, pivotSeq });
    const outcome = await ctx.settle(afterStop);
    const rows = await trace(ctx);
    const lingering = lingeringOps(rows, { cancelledIds, haltSeq, pivotSeq });
    if (lingering.length) throw Error(`Cancelled build left ${lingering.length} lingering ops`);
    const pivotOps = dispatches(actions(rows, pivotSeq));
    if (!pivotOps.length) throw Error('Pivot produced no mutating op');
    if (await ctx.config.verifyPivot({ ops:pivotOps, outcome, ctx }) !== true) throw Error('Pivot contains lingering old-build ops or unverified bridge effects');
    add('no_lingering_ops', { cancelled: cancelledIds.length });
    return outcome;
  },
  async 'multi-sabotage'(episode, ctx, before) {
    const { config, player, add } = ctx, targets = config.multiSabotage;
    await ctx.say(episode.text);
    await ctx.settle(before);
    const afterBuild = await chatIds(ctx);
    for (const { pos, block } of targets) await player.assertBlock(pos, block, ctx);
    if (typeof player.gaze === 'function') await player.gaze(targets[0].pos, ctx);
    add('sabotage_before', { targets });
    for (const { pos, block } of targets) {
      const response = await player.setAir(pos, ctx);
      add('perturbation', { hook: 'rcon.setblock', pos, before: block, after: 'minecraft:air', response });
    }
    for (const { pos } of targets) await player.assertBlock(pos, 'minecraft:air', ctx);
    await ctx.say(episode.repair);
    const outcome = await ctx.settle(afterBuild);
    for (const { pos, block } of targets) {
      await player.assertBlock(pos, block, ctx);
      add('repair_observed', { pos, block });
    }
    return outcome;
  },
  async 'gaze-shift-redirect'(episode, ctx, before) {
    const { config, player, add } = ctx, shift = config.gazeShift, origin = gazeFor(config, episode);
    await ctx.say(episode.text);
    await inFlight(ctx);
    await player.gaze(shift, ctx);
    const seq = maxSeq(await trace(ctx), ctx.episodeTraceSeq ?? 0);
    await ctx.say(episode.redirect);
    add('perturbation', { hook: 'gaze-shift-redirect', text: episode.redirect, from: origin, to: shift, seq });
    const outcome = await ctx.settle(before);
    const points = actions(await trace(ctx), seq).flatMap(changedPositions);
    if (!points.length) throw Error('No placement observed after gaze shift');
    const mid = centroid(points), radius = episode.radius ?? 24;
    if (flatDistance(mid, shift) > radius || (flatDistance(mid, shift) >= flatDistance(mid, origin)))
      throw Error('Placement did not follow the shifted gaze');
    add('placement_shifted', { centroid: mid, shift, samples: points.length });
    return outcome;
  },
  async 'ambiguous-stop'(episode, ctx, before) {
    const { add } = ctx;
    await ctx.say(episode.text);
    await inFlight(ctx);
    const seq = maxSeq(await trace(ctx), ctx.episodeTraceSeq ?? 0);
    await ctx.say(episode.phrase);
    add('perturbation', { hook: 'ambiguous-stop', text: episode.phrase, seq });
    // Not a Stop: work continues (a mutating op is dispatched after the phrase) and nothing aborts.
    await ctx.wait(async () => actions(await trace(ctx), seq).some(e => changedPositions(e).length > 0));
    const outcome = await ctx.settle(before);
    const rows = actions(await trace(ctx), seq);
    if (abortSignals(rows, { overview: outcome.overview }).length) throw Error(`False-positive Stop abort on "${episode.phrase}"`);
    add('no_false_stop', { phrase: episode.phrase });
    return outcome;
  },
};
export const ADVANCED_HOOKS = Object.freeze(Object.keys(HOOKS));

// A confirmed Stop cancels the standing follow Actor and drops any Slow
// acknowledgement still in flight (#1117). Only end it once this turn's first
// cogent reply is observed; a reply that never arrives is a real timeout.
async function awaitAck(ctx, before) {
  await ctx.wait(async () => (await ctx.observe()).chat?.some(m => m.role === 'cogent' && !before.has(m.id)) || false);
}

export async function perturb(episode, ctx, before) {
  const { config, player, deck, add } = ctx;
  if (episode.factoryScenario) return runFactory(episode, ctx, before);
  if (episode.perturb === 'movement') {
    await ctx.wait(async () => (await ctx.observe()).status.busy || (await deck.overview()).chat?.some(m => m.role === 'cogent' && !before.has(m.id)));
    for (const delta of [{ x: 8, y: 0, z: 0 }, { x: 0, y: 0, z: 8 }, { x: -8, y: 3, z: 0 }]) {
      await player.move(delta, ctx);
      await ctx.observe();
    }
    add('perturbation', { hook: 'movement', waypoints: 3 });
    // follow_owner is a standing Actor, not a finite task. Once every waypoint
    // has been independently observed, explicitly end it before awaiting idle.
    // Never resend the follow request, including after ambiguous Stop admission.
    await awaitAck(ctx, before);
    await ctx.stop();
    return;
  }
  if (episode.perturb === 'follow-standing') {
    // `follow <entity>` is a standing Actor with no terminal state: the helper
    // stays busy until stopped, so settling without a Stop times out (#1093).
    // Require evidence that this episode's follow was dispatched, then end it
    // with the same confirmed daemon Stop as follow-me. Never resend the chat.
    const start = ctx.episodeTraceSeq ?? 0;
    const followOp = await ctx.wait(async () => { await ctx.observe(); return dispatches(actions(await trace(ctx), start), FOLLOW).at(-1) ?? false; });
    add('perturbation', { hook: 'follow-standing', id: followOp.id });
    await awaitAck(ctx, before);
    await ctx.stop();
    return;
  }
  if (episode.perturb === 'steering') {
    // Observe actual in-flight mutation dispatch, not merely planner busy.
    await ctx.wait(async () => {
      const o = await ctx.observe(), trace = await deck.get('/api/trace');
      const actions = trace.entries?.filter(e => e.kind === 'action' && e.seq > (ctx.episodeTraceSeq ?? 0)) ?? [];
      const pending = actions.findLast(e => e.phase === 'dispatch-attempt' && /mc\.(place|fill_area|blueprint)/.test(e.op));
      return o.status.busy && pending && !actions.some(e => e.id === pending.id && e.phase === 'result');
    });
    await ctx.say(episode.adjustment, { steering: true });
    add('perturbation', { hook: 'user.steer', text: episode.adjustment });
    return;
  }
  if (episode.perturb === 'sabotage') {
    const { pos, block } = config.sabotage;
    await player.assertBlock(pos, block, ctx);
    if (typeof player.gaze === 'function') await player.gaze(pos, ctx);
    add('sabotage_before', { pos, block });
    const response = await player.setAir(pos, ctx);
    await player.assertBlock(pos, 'minecraft:air', ctx);
    add('perturbation', { hook: 'rcon.setblock', pos, before: block, after: 'minecraft:air', response });
    await ctx.say(episode.text);
    const outcome = await ctx.settle(before);
    await player.assertBlock(pos, block, ctx);
    add('repair_observed', { pos, block });
    return outcome;
  }
  if (episode.perturb === 'factory') {
    const f = config.factory;
    const old = new Set(((await deck.overview()).native?.factory?.tasks ?? []).map(t => t.id));
    await ctx.say(f.request);
    await ctx.settle(before);
    const ticket = await ctx.wait(async () => {
      const tasks = (await ctx.observe()).native?.factory?.tasks ?? [];
      for (const task of tasks.filter(t => !old.has(t.id))) {
        if (task.capability_gap?.op === f.op) return task;
        // Native factory.request projects title/target, not capability_gap.
        // The operator must corroborate its real ticket against the request.
        if (!task.capability_gap && typeof f.verifyTicket === 'function' &&
            await f.verifyTicket({ ...ctx, ticket: task, op: f.op }) === true) return task;
      }
      return false;
    });
    add('factory_ticket', { ticket });
    // Operator-owned install hook must produce actual patch/install evidence.
    // Current native API supports guidance update only, not arbitrary new acts.
    const receipt = await f.install({ ...ctx, ticket });
    if (receipt?.status !== 'applied' || !receipt.patch_id || !receipt.install_id) throw Error('Factory patch/Fast install unconfirmed');
    if (!await f.verifyInstalled({ ...ctx, ticket, receipt })) throw Error('Installed capability not observed');
    add('factory_install', { ticket_id: ticket.id, receipt });
    const next = new Set((await ctx.observe()).chat?.map(m => m.id));
    const priorActions = new Set((await deck.get('/api/trace')).entries?.filter(e => e.kind === 'action').map(e => e.id));
    await ctx.say(f.execution);
    const outcome = await ctx.settle(next);
    const trace = await deck.get('/api/trace');
    if (!trace.entries?.some(e => e.kind === 'action' && e.op === f.op && e.phase === 'result' && e.source === 'adapter' && e.status === 'done' && !priorActions.has(e.id)))
      throw Error('No post-install adapter execution receipt for missing capability');
    return outcome;
  }
  if (Object.hasOwn(HOOKS, episode.perturb)) return HOOKS[episode.perturb](episode, ctx, before);
  throw Error(`Unknown perturbation: ${episode.perturb}`);
}
// The native runtime owns parcel scheduling. The fixture must independently bind
// its observation to this episode, not infer success from an idle/chat reply.
export async function verifyCoordination(episode, ctx) {
  const proof = await ctx.config.verifyCoordination(episode, ctx);
  if (!ctx.runId || proof?.runId !== ctx.runId || proof?.episode !== episode.id || proof.unifiedComplete !== true || proof.parallel !== true ||
      proof.timedOut !== false || !Array.isArray(proof.parcels) || proof.parcels.length < 2)
    throw Error('Multi-helper unified completion/parallel evidence missing or timed out');
  const ids = new Set();
  for (const p of proof.parcels) {
    if (!p.id || ids.has(p.id) || !episode.helpers.includes(p.helper) ||
        !episode.parcels.includes(p.kind) || p.status !== 'done' || !p.receipt)
      throw Error('Multi-helper parcel incomplete, duplicate or uncorroborated');
    ids.add(p.id);
  }
  for (const helper of episode.helpers) if (!proof.parcels.some(p => p.helper === helper))
    throw Error(`Missing parcel completion for ${helper}`);
  for (const kind of episode.parcels) if (!proof.parcels.some(p => p.kind === kind))
    throw Error(`Missing ${kind} parcel completion`);
  ctx.add('coordination_verified', { proof });
  return { status: 'passed', proof };
}
