import { evaluateFactory, factoryState, leaksTicketId } from './factory.mjs';

export function validateFactory(config, episodes) {
  for (const e of episodes.filter(e => e.factoryScenario)) {
    const f = config.factory?.[e.id];
    if (!f || typeof f.verifyTicket !== 'function') throw Error(`${e.id}: configure verifyTicket for fresh request correlation`);
    if (!e.reject && (!f.op || !f.execution || typeof f.install !== 'function' || typeof f.verifyInstalled !== 'function' || typeof f.verifyExecution !== 'function'))
      throw Error(`${e.id}: configure op, execution, install, verifyInstalled and verifyExecution`);
    if (e.shared && (!f.bodies?.Pip || !f.bodies?.Dot || f.bodies.Pip === f.bodies.Dot)) throw Error(`${e.id}: configure distinct owned Pip and Dot body IDs`);
    if (e.concurrent && (!f.buildRequest || typeof f.observeBuild !== 'function' || typeof f.verifyStatus !== 'function'))
      throw Error(`${e.id}: configure buildRequest, observeBuild and verifyStatus readback hooks`);
  }
}

// The native API does not provide arbitrary primitive promotion. Operator hooks
// perform approved installation/readback; absent support must fail, not simulate.
export async function runFactory(e, ctx, before) {
  const { deck } = ctx, f = ctx.config.factory[e.id], evidence = [];
  const add = (type, data) => { evidence.push({type,data}); ctx.add(type,data); };
  const chatIds = new Set();
  const finish = outcome => {
    const result = evaluateFactory({id:e.id,events:evidence});
    if (result.status !== 'pass') throw Error([...result.defects.map(d => d.code), ...result.missing].join('; '));
    return outcome;
  };
  const snapshot = async () => {
    const o = await ctx.observe();
    add('factory_observation', { native: o.native });
    for (const c of o.coglets ?? []) if (c.name === 'factory') add('factory_health', c);
    for (const m of o.chat ?? []) if (['cogent','assistant'].includes(m.role) && !before.has(m.id)) {
      if (!chatIds.has(m.id)) { add('chat.message',m); chatIds.add(m.id); }
      if (leaksTicketId(m.text)) throw Error('factory-ticket-id-leak: internal ticket identifier in owner chat');
    }
    return o;
  };
  const initial = await snapshot();
  const old = new Set((initial.native?.factory?.tasks ?? []).map(t => t.id));
  add('factory_baseline', { ids: [...old] });
  // Native slow_loop omits goal IDs; read the actual mission from the owned
  // runtime through the hook rather than inventing identity from a title.
  const goal = async o => f.observeBuild({ ...ctx, overview:o });
  let build;
  if (e.concurrent) {
    await ctx.say(f.buildRequest);
    build = await ctx.wait(async () => {
      const o = await snapshot(), g = await goal(o);
      // Use actual active goal identity and changed-block receipts, not busy alone.
      const trace = await deck.get('/api/trace');
      return g?.id && g.active === true && trace.entries?.some(r => r.seq > ctx.episodeTraceSeq && r.kind === 'action' && r.source === 'adapter' && r.phase === 'result' && /mc\.(place|fill_area|blueprint)/.test(r.op)) ? g : false;
    });
    add('factory_build', { phase:'before', id:build.id, active:true, progress: build.progress });
  }
  await ctx.say(e.text);
  const ticket = await ctx.wait(async () => {
    const o = await snapshot();
    for (const t of o.native?.factory?.tasks ?? []) if (!old.has(t.id) && await f.verifyTicket({ ...ctx, ticket:t, request:e.text }) === true) return t;
    return false;
  });
  add('factory_ticket', { ticket });
  if (e.concurrent) {
    const seen = new Set((await snapshot()).chat?.map(m => m.id));
    await ctx.say("what's the status of my requests?");
    await ctx.wait(async () => {
      const o = await snapshot(), g = await goal(o), t = o.native?.factory?.tasks?.find(t => t.id === ticket.id);
      const reply = o.chat?.findLast(m => m.role === 'cogent' && !seen.has(m.id));
      const ticketStatus = factoryState(t?.state ?? t?.status) === 'installed' ? 'ready' : 'waiting for factory';
      if (g?.id !== build.id || g.active !== true) throw Error('factory-build-interrupted: original build no longer active');
      // Fast provenance must be observed, not inferred from response speed.
      if (!reply || !/build|building/i.test(reply.text ?? '') ||
          !(ticketStatus === 'ready' ? /ready/i : /waiting for factory/i).test(reply.text ?? '') ||
          await f.verifyStatus({ ...ctx, overview:o, build:g, ticket:t, reply }) !== true) return false;
      add('factory_status', { build_id:g.id, ticket_id:t.id, ticket_status:ticketStatus, build_active:true, source:'fast', accurate:true, reply_id:reply.id });
      return true;
    });
    await ctx.wait(async () => {
      const g = await goal(await snapshot());
      if (g?.id !== build.id || g.active !== true) throw Error('factory-build-interrupted');
      if (!(g.progress > build.progress)) return false;
      add('factory_build', { phase:'after', id:g.id, active:true, progress:g.progress });
      return true;
    });
  }
  if (e.reject) {
    await ctx.wait(async () => {
      const o = await snapshot(), t = o.native?.factory?.tasks?.find(t => t.id === ticket.id);
      if (factoryState(t?.state ?? t?.status) !== 'rejected') return false;
      const health = o.coglets?.find(c => c.name === 'factory');
      if (!health || health.health !== 'healthy' || health.errors > 0) throw Error('factory-rejection-health');
      const reply = o.chat?.findLast(m => m.role === 'cogent' && !before.has(m.id));
      return reply && /cannot|can['’]t|unable|not supported|impossible/i.test(reply.text ?? '') ? true : false;
    });
    const outcome = await ctx.settle(before);
    await snapshot();
    return finish(outcome);
  }
  await snapshot();
  const receipt = await f.install({ ...ctx, observe:snapshot, ticket });
  if (receipt?.status !== 'applied' || !receipt.patch_id || !receipt.install_id) throw Error('factory-install: patch/install not confirmed');
  const artifact = await f.verifyInstalled({ ...ctx, ticket, receipt });
  if (!/^memory\/skills\//.test(artifact?.path ?? '') || !artifact?.skill || !artifact?.digest) throw Error('factory-install: memory/skills artifact readback missing');
  await ctx.wait(async () => {
    const t = (await snapshot()).native?.factory?.tasks?.find(t => t.id === ticket.id);
    return factoryState(t?.state ?? t?.status) === 'installed';
  });
  add('factory_install', { ticket_id:ticket.id, receipt, artifact });
  const execute = async (bodyName, text) => {
    const start = new Set((await deck.get('/api/trace')).entries?.map(r => r.id));
    const chat = new Set((await snapshot()).chat?.map(m => m.id));
    await ctx.say(text);
    const outcome = await ctx.settle(chat);
    await snapshot();
    const trace = await deck.get('/api/trace');
    const result = trace.entries?.findLast(r => r.kind === 'action' && r.phase === 'result' && r.source === 'adapter' && r.status === 'done' &&
      r.op === f.op && !start.has(r.id) && r.body === (f.bodies?.[bodyName] ?? ctx.body));
    if (!result || await f.verifyExecution({ ...ctx, artifact, entry:result, bodyName }) !== true) throw Error('factory-execution: no fresh skill-bound adapter result');
    add('factory_execution', { skill:artifact.skill, digest:artifact.digest, bodyName, receipt:result });
    return outcome;
  };
  let outcome = await execute('Pip', f.execution);
  if (e.reuse) {
    const ids = new Set((await snapshot()).native?.factory?.tasks?.map(t => t.id));
    add('factory_repeat', {});
    outcome = await execute('Pip', e.text);
    if ((await snapshot()).native?.factory?.tasks?.some(t => !ids.has(t.id))) throw Error('factory-duplicate-ticket');
  }
  if (e.shared) outcome = await execute('Dot', `Dot, ${f.execution}`);
  return finish(outcome);
}
