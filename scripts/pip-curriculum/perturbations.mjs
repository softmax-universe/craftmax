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
  if (episodes.some(e => e.check === 'multi-helper') && typeof config.verifyCoordination !== 'function')
    throw Error('L6 needs verifyCoordination: fresh parcel/helper receipts and independent unified world verification');
  validateFactory(config, episodes);
  if (episodes.some(e => e.perturb === 'factory' && !e.factoryScenario)) {
    const f = config.factory;
    if (!f?.request || !f.execution || !f.op || typeof f.verifyInstalled !== 'function' || typeof f.install !== 'function')
      throw Error('L5 needs factory request, op, execution, install and verifyInstalled hooks; unsupported promotion cannot be faked');
  }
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
