import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, readFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runPolicy, atomicJSON } from '../policy.mjs';
import { fileFactoryTicket, dedupeKey, refreshFactoryTickets } from '../../../connector/ticket-sink.mjs';
import { advertisedOperations } from '../capabilities.mjs';
import { config, FixtureAide } from './fixture.mjs';
import { fixtureProvider } from '../synthesizer.mjs';

async function setup(t, command) {
  const dir = await mkdtemp(join(tmpdir(), 'cg2-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const taskFile = join(dir, 'command.json'), dataDir = join(dir, 'data'), synthesizedDir = join(dir, 'skills');
  await writeFile(taskFile, JSON.stringify(command));
  return { dir, taskFile, dataDir, synthesizedDir, config: { ...config, intervalMs: 1 }, once: true, io: new FixtureAide() };
}
const request = (id, text) => ({ id, text, requester: config.owner });
const gap = { kind: 'missing_capability', missingOps: ['mc.trade'], targetRepo: 'softmax-universe/craftmax' };
const source = `export default { id:'cg-two-marker', description:'Visit marker', requiredOps:['mc.goto'], phrases:['visit cg marker'], step(obs,mem) {
  if (obs.act) { if (obs.act.status === 'done' && obs.own.pos.x === 7 && obs.own.pos.z === 3) return {done:true}; return {failed:'arrival not evidenced'}; }
  return {act:{kind:'goto',x:7,y:64,z:3,tag:'visit'}};
} };`;
const simulator = async () => ({ io: new FixtureAide(), config: structuredClone(config), verify: ({ io }) => io.position.x === 7 && io.position.z === 3 });
const json = async file => JSON.parse(await readFile(file, 'utf8'));

test('legacy webhook configuration does not disable ordinary skill execution', async t => {
  const s = await setup(t, request('legacy', 'gather wood 4'));
  s.config.factory = { sink: { type: 'webhook', url: 'https://fixture.invalid/intake' } };
  assert.equal((await runPolicy(s)).done, true);
  await assert.rejects(readFile(join(s.dataDir, 'pending-tickets.json')), { code: 'ENOENT' });
  assert.ok(s.io.calls.some(c => c.method === 'act'));
});

test('CG-2 matched path executes existing skill and restart never replays', async t => {
  const s = await setup(t, request('matched', 'gather wood 4'));
  let generated = 0; s.provider = async () => { generated++; throw new Error('not expected'); };
  assert.equal((await runPolicy(s)).done, true);
  assert.equal(generated, 0);
  const acts = s.io.calls.filter(c => c.method === 'act').length;
  assert.equal((await runPolicy(s)).done, true);
  assert.equal(s.io.calls.filter(c => c.method === 'act').length, acts);
  assert.equal((await json(join(s.dataDir, 'requests.json'))).entries.matched.gap.kind, 'matched');
});

test('CG-2 missing_skill sim-verifies, hot-loads and executes immediately and after restart', async t => {
  const s = await setup(t, request('synth', 'visit cg marker'));
  let simulations = 0, generations = 0;
  s.provider = async () => { generations++; return source; };
  s.simulator = async () => { simulations++; return simulator(); };
  assert.equal((await runPolicy(s)).done, true);
  assert.equal(simulations, 1); assert.equal(generations, 1); assert.equal(s.io.position.x, 7);
  assert.match(await readFile(join(s.synthesizedDir, 'cg-two-marker.mjs'), 'utf8'), /cg-two-marker/);
  await writeFile(s.taskFile, JSON.stringify(request('recalled', 'visit cg marker')));
  s.io.position.x = 0;
  assert.equal((await runPolicy(s)).done, true);
  assert.equal(generations, 1); assert.equal(s.io.position.z, 3);
});

test('CG-2 compound separators refuse before provider, ticket, or act', async t => {
  for (const separator of [';', '\n', '\r', '\r\n', '\u2028', '\u2029', '. ', '! ']) {
    const s = await setup(t, request('compound', `visit a marker${separator}return to the gate`));
    let generated = 0;
    s.provider = async () => { generated++; return source; };
    await assert.rejects(runPolicy(s), /control/);
    assert.equal(generated, 0);
    assert.equal(s.io.calls.filter(c => ['act', 'chat'].includes(c.method)).length, 0);
    for (const name of ['requests.json', 'pending-tickets.json', 'factory-tickets.jsonl']) {
      await assert.rejects(readFile(join(s.dataDir, name)), {code:'ENOENT'});
    }
  }
});

test('CG-2 default simulation refuses vacuous completion and files a gap, never live acts', async t => {
  const s = await setup(t, {...request('vacuous', 'visit the marker'), requiredOps:['mc.goto']});
  s.provider = fixtureProvider([source.replace(/step\(obs,mem\) \{[\s\S]*$/, 'step(obs,mem) { return {done:true}; } };')]);
  const result = await runPolicy(s);
  assert.equal(result.status, 'ticketed');
  assert.equal(result.gap.failures[0].stage, 'simulation');
  assert.equal(s.io.calls.filter(c => c.method === 'act').length, 0);
  await assert.rejects(readFile(join(s.synthesizedDir, 'cg-two-marker.mjs')), {code:'ENOENT'});
});

test('CG-2 failed synthesis files once with failures, notifies, and never acts', async t => {
  const s = await setup(t, request('failure', 'invent a dance'));
  s.provider = fixtureProvider(['process.exit()']);
  const result = await runPolicy(s);
  assert.equal(result.status, 'ticketed'); assert.equal(result.ticket.gap_kind, 'synthesis_failed');
  assert.equal(result.ticket.gap.attempts, 2);
  assert.ok(s.io.calls.find(c => c.method === 'chat').text.includes(result.ticket.id));
  await writeFile(s.taskFile, JSON.stringify(request('failure-two', 'invent a dance')));
  assert.equal((await runPolicy(s)).ticket.duplicate, true);
  assert.equal((await readFile(join(s.dataDir, 'factory-tickets.jsonl'), 'utf8')).trim().split('\n').length, 1);
  assert.equal(s.io.calls.filter(c => c.method === 'act').length, 0);
});

test('CG-2 missing capability duplicate suppression and live refresh wakeup without restart', async t => {
  const s = await setup(t, request('trade-one', 'trade with villagers'));
  s.once = false;
  s.config.factory = { capabilityMappings: { 'mc.trade': 'fixture_trade' } };
  const controller = new AbortController(); s.signal = controller.signal;
  const timer = setTimeout(() => controller.abort(), 3000); t.after(() => clearTimeout(timer));
  const chat = s.io.chat.bind(s.io);
  let ticketReplies = 0;
  s.io.chat = async text => {
    await chat(text);
    if (text.includes('Factory ticket')) {
      ticketReplies++;
      if (ticketReplies === 1) await writeFile(s.taskFile, JSON.stringify(request('trade-two', 'trade with villagers')));
      else s.io.reg.apps[0].actuators.push({ name: 'fixture_trade', args: { type: 'object' } });
    }
    if (text.includes('capability ready')) controller.abort();
  };
  await runPolicy(s);
  assert.equal(ticketReplies, 2);
  const records = (await json(join(s.dataDir, 'pending-tickets.json'))).tickets;
  assert.equal(records.length, 1); assert.equal(records[0].status, 'resolved'); assert.equal(records[0].notified, true);
  const chats = s.io.calls.filter(c => c.method === 'chat');
  assert.equal(chats.filter(c => c.text.includes('capability ready')).length, 1);
  assert.ok(chats.every(c => c.text.includes(records[0].id)));
  assert.equal(s.io.calls.filter(c => c.method === 'act').length, 0);
  s.once = true; delete s.signal;
  await runPolicy(s);
  assert.equal(s.io.calls.filter(c => c.method === 'chat').length, 3);
});

test('CG-2 pending tickets survive restart, require every missing op and do not auto-replay', async t => {
  const s = await setup(t, { ...request('compose', 'perform equestrian trading'), requiredOps: ['mc.trade', 'mc.ride'] });
  s.config.factory = { capabilityMappings: { 'mc.trade': 'fixture_trade', 'mc.ride': 'fixture_ride' } };
  const filed = await runPolicy(s);
  assert.deepEqual(filed.gap.missingOps, ['mc.ride', 'mc.trade']);
  s.io.reg.apps[0].actuators.push({ name: 'fixture_trade', args: {} });
  await runPolicy(s);
  assert.equal((await json(join(s.dataDir, 'pending-tickets.json'))).tickets[0].status, 'pending');
  s.io.reg.apps[0].actuators.push({ name: 'fixture_ride', args: {} });
  await runPolicy(s);
  assert.equal((await json(join(s.dataDir, 'pending-tickets.json'))).tickets[0].status, 'resolved');
  assert.equal(s.io.calls.filter(c => c.method === 'act').length, 0);
});

test('CG-2 discovery requires explicit unambiguous connected mappings, not inferred aliases', () => {
  const io = new FixtureAide(); io.reg.apps[0].actuators.push({ name: 'mc_trade', args: {} });
  assert.ok(!advertisedOperations(io.reg, config).includes('mc.trade'));
  const mapped = { ...config, factory: { capabilityMappings: { 'mc.trade': 'mc_trade' } } };
  assert.ok(advertisedOperations(io.reg, mapped).includes('mc.trade'));
  io.reg.apps[0].actuators.push({ name: 'mc_trade' });
  assert.ok(!advertisedOperations(io.reg, mapped).includes('mc.trade'));
  io.reg.apps[0].sensors.push({ name: config.survival });
  assert.ok(!advertisedOperations(io.reg, mapped).includes('mc.survival'));
  io.reg.apps[0].connected = false;
  assert.throws(() => advertisedOperations(io.reg, mapped), /connected/);
});

test('CG-2 structured stop uses mc.stop only, not prose follow requirements', async t => {
  const s = await setup(t, { id: 'stop', skill: 'follow-friend', params: { stop: true } });
  s.io.reg.apps[0].actuators = s.io.reg.apps[0].actuators.filter(a => a.name === config.operations['mc.stop']);
  assert.equal((await runPolicy(s)).done, true);
  assert.equal(s.io.calls.filter(c => c.method === 'act')[0].name, config.operations['mc.stop']);
});

test('CG-2 owner/control fences run before provider, ticket or act', async t => {
  const s = await setup(t, request('auth', 'trade'));
  let calls = 0; s.provider = async () => { calls++; return source; };
  for (const command of [{ ...request('other', 'trade'), requester: 'p_other' }, request('stop', 'stop following'), request('no', 'do not trade'), request('negative', 'no gathering wood'), request('and', 'gather wood and go to 1 64 0'), request('then', 'gather wood then go to 1 64 0'), request('unknown-compound', 'trade with villagers and ride a horse'), request('or', 'gather wood or mine stone'), request('avoid', 'avoid gathering wood'), request('invalid', 'gather wood 999999')]) {
    await writeFile(s.taskFile, JSON.stringify(command));
    await assert.rejects(runPolicy(s), /owner|control|malformed/);
  }
  assert.equal(calls, 0); assert.equal(s.io.calls.filter(c => ['act', 'chat'].includes(c.method)).length, 0);
});

test('CG-2 switching from a running skill to ticket-only request supersedes durable checkpoint', async t => {
  const s = await setup(t, request('ticket', 'trade'));
  await mkdir(join(s.dataDir, 'tasks'), { recursive: true });
  await atomicJSON(join(s.dataDir, 'current.json'), { id: 'old' });
  await atomicJSON(join(s.dataDir, 'tasks', 'old.json'), { status: 'running' });
  await runPolicy(s);
  assert.equal((await json(join(s.dataDir, 'tasks', 'old.json'))).status, 'superseded');
});

test('CG-2 request identity and interrupted preparation fail closed', async t => {
  const s = await setup(t, request('__proto__', 'trade'));
  assert.equal((await runPolicy(s)).status, 'ticketed');
  await assert.rejects(runPolicy({ ...s, config: { ...s.config, owner: 'p_other' } }), /identity changed/);
  const state = await json(join(s.dataDir, 'requests.json')); state.entries.__proto__.status = 'preparing';
  await atomicJSON(join(s.dataDir, 'requests.json'), state);
  await assert.rejects(runPolicy(s), /interrupted request/);
});

test('Factory keys canonicalize operation order and prose without command IDs', () => {
  assert.notEqual(dedupeKey({ kind: 'synthesis_failed' }, 'mark x -1'), dedupeKey({ kind: 'synthesis_failed' }, 'mark x 1'));
  assert.equal(dedupeKey(gap, request('a', 'trade')), 'craftmax:gap:mc.trade');
  assert.equal(dedupeKey({ ...gap, missingOps: ['mc.trade', 'mc.ride', 'mc.trade'] }, ''), dedupeKey({ ...gap, missingOps: ['mc.ride', 'mc.trade'] }, ''));
  assert.equal(dedupeKey({ kind: 'synthesis_failed' }, request('a', 'Build A Dance!')), dedupeKey({ kind: 'synthesis_failed' }, request('b', 'build a dance')));
  assert.equal(dedupeKey({ kind: 'synthesis_failed' }, { id: 'a', skill: 'go-to', params: { x: 1, z: 2 }, requiredOps: ['mc.stop'] }), dedupeKey({ kind: 'synthesis_failed' }, { id: 'b', skill: 'go-to', params: { z: 2, x: 1 }, requiredOps: ['mc.stop'] }));
});

test('CG-2 unavailable saved skill does not block unrelated ticketing or capability wakeup', async t => {
  const s = await setup(t, request('trade', 'trade'));
  await mkdir(s.synthesizedDir);
  await writeFile(join(s.synthesizedDir, 'cg-two-marker.mjs'), source);
  s.io.reg.apps[0].actuators = s.io.reg.apps[0].actuators.filter(a => a.name !== config.operations['mc.goto']);
  assert.equal((await runPolicy(s)).status, 'ticketed');
  await writeFile(s.taskFile, JSON.stringify(request('unavailable', 'visit cg marker')));
  const result = await runPolicy(s);
  assert.equal(result.gap.kind, 'missing_capability');
  assert.deepEqual(result.gap.missingOps, ['mc.goto']);
  s.io.reg.apps[0].actuators.push({ name: config.operations['mc.goto'], args: {} });
  await runPolicy(s);
  assert.ok(s.io.calls.some(c => c.method === 'chat' && c.text.includes('capability ready: mc.goto')));
  assert.equal(s.io.calls.filter(c => c.method === 'act').length, 0);
});

test('Factory webhook includes structured payload/idempotency, persists receipt and suppresses delivery after restart', async t => {
  const s = await setup(t, request('a', 'trade')), stateFile = join(s.dir, 'pending.json');
  let calls = 0;
  const options = { gap, request: 'trade', advertisedOps: ['mc.goto'], worldSummary: { body: config.body }, stateFile, sink: { kind: 'webhook', url: 'https://factory.invalid/intake' }, fetchImpl: async (url, opts) => {
    calls++; assert.equal(opts.method, 'POST'); assert.equal(new Headers(opts.headers).get('Idempotency-Key'), createHash('sha256').update('craftmax:gap:mc.trade').digest('hex'));
    assert.equal(JSON.parse(opts.body).gap_kind, 'missing_capability');
    return Response.json({ ticket_id: 'factory-123', url: 'https://factory.invalid/123', status: 'created' });
  } };
  assert.equal((await fileFactoryTicket(options)).id, 'factory-123');
  assert.equal((await fileFactoryTicket(options)).duplicate, true); assert.equal(calls, 1);
});

test('Factory github sink creates issue with canonical key and configured target', async t => {
  const s = await setup(t, request('a', 'trade'));
  const previous = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = 'synthetic-fixture-token';
  t.after(() => { if (previous === undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN = previous; });
  const ticket = await fileFactoryTicket({ gap: { ...gap, targetRepo: 'fixture/craftmax' }, request: 'trade', stateFile: join(s.dir, 'github.json'), sink: { kind: 'github', repo: 'fixture/craftmax' }, fetchImpl: async (url, opts) => {
    if (!opts.method) {
      assert.equal(url, 'https://api.github.com/repos/fixture/craftmax/issues?state=all&per_page=100&page=1');
      return Response.json([]);
    }
    assert.equal(url, 'https://api.github.com/repos/fixture/craftmax/issues');
    assert.equal(opts.headers.Authorization, 'Bearer synthetic-fixture-token');
    assert.match(JSON.parse(opts.body).title, /craftmax:gap:mc.trade/);
    return Response.json({ number: 42, html_url: 'https://github.invalid/42' });
  } });
  assert.equal(ticket.id, '42'); assert.equal(ticket.url, 'https://github.invalid/42');
});

test('Factory lost reply retains unknown delivery and never retries non-idempotent sink', async t => {
  const s = await setup(t, request('a', 'trade'));
  let calls = 0;
  const options = { gap, request: 'trade', stateFile: join(s.dir, 'unknown.json'), sink: { kind: 'webhook', url: 'https://fixture.invalid' }, fetchImpl: async () => { calls++; throw new Error('lost reply'); } };
  await assert.rejects(fileFactoryTicket(options), /outcome may be uncertain/);
  await assert.rejects(fileFactoryTicket(options), /outcome unknown/); assert.equal(calls, 1);
});

test('Factory resolution notification retries after chat failure without re-submitting ticket', async t => {
  const s = await setup(t, request('a', 'trade')), stateFile = join(s.dir, 'retry.json');
  await fileFactoryTicket({ gap, request: 'trade', stateFile, sink: { type: 'file', path: join(s.dir, 'tickets.jsonl') } });
  const options = { stateFile, advertisedOps: ['mc.trade'] };
  await assert.rejects(refreshFactoryTickets({ ...options, notify: async () => { throw new Error('chat unavailable'); } }), /unavailable/);
  assert.equal((await json(stateFile)).tickets[0].status, 'resolved');
  let notified = 0;
  await refreshFactoryTickets({ ...options, notify: async () => { notified++; } });
  await refreshFactoryTickets({ ...options, notify: async () => { notified++; } });
  assert.equal(notified, 1);
});
