import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initialHaulMemory, haulStep } from '../core/haul.js';
import { createModelPort, recordedBackend, recordingKey } from '../model-port/index.js';

const body = 'allay-haul';
const from = { x: 0, y: 64, z: 0 };
const to = { x: 12, y: 64, z: 0 };
const stone = 'minecraft:stone';
const dirt = 'minecraft:dirt';
const clone = v => JSON.parse(JSON.stringify(v));
const start = (params = {}, id = 'haul-1') => ({ kind: 'job.start', body,
  payload: { id, kind: 'haul', params: { from, to, ...params } } });
const done = (a, code, evidence = {}) => ({ kind: 'mc.result', body, correlation_id: a.correlation_id,
  payload: { status: 'done', code, evidence: clone(evidence) } });
function freeze(v) {
  if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); }
  return v;
}
function twice(event, memory) {
  const e = JSON.stringify(event), m = JSON.stringify(memory);
  freeze(event); freeze(memory);
  const a = haulStep(event, memory), b = haulStep(event, memory);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(event), e);
  assert.equal(JSON.stringify(memory), m);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  return a;
}
function tally(world) {
  const result = {};
  for (const s of [...world.source, ...world.destination, ...world.drops, ...(world.hand ? [world.hand] : [])]) {
    result[s.item] = (result[s.item] ?? 0) + s.count;
  }
  return Object.fromEntries(Object.entries(result).filter(([, n]) => n).sort());
}
const total = stacks => stacks.reduce((n, s) => n + s.count, 0);
const stacks = (n = 10) => Array.from({ length: n }, (_, slot) => ({ slot,
  item: ['minecraft:stone', 'minecraft:dirt', 'minecraft:oak_log', 'minecraft:diamond'][slot % 4], count: 64 }));

// Deterministic in-memory required-act adapter, not a Paper substitute. Every
// transfer is an actual mutation with count receipts; removed chests spill items.
function simulate({ source = stacks(), params = {}, hand = null, maxTake = 64, maxStore = 64,
  capacity = 3456, fault = null } = {}) {
  const world = { source: clone(source), destination: [], drops: [], hand: clone(hand), pos: { x: -3, y: 64, z: 0 },
    sourceExists: true, destinationExists: true };
  const before = tally(world), events = [], outputs = [], emitted = [], rejectionCodes = [];
  let injected = false, modelCalls = 0, iterations = 0;
  let out = twice(start(params), initialHaulMemory(body));
  events.push(start(params)); outputs.push(JSON.stringify(out));
  const queue = [...out.actions];
  function apply(event) {
    const next = twice(event, out.memory);
    events.push(clone(event)); outputs.push(JSON.stringify(next)); out = next;
    assert.ok(next.actions.filter(a => ['mc.goto', 'mc.view_container', 'mc.take', 'mc.store'].includes(a.kind)).length <= 1);
    queue.push(...next.actions);
  }
  function reject(a, code) {
    rejectionCodes.push(code);
    return { kind: 'mc.result', body, correlation_id: a.correlation_id, payload: { status: 'rejected', code, evidence: {} } };
  }
  while (queue.length) {
    assert.ok(++iterations < 2000, 'bounded progress');
    const a = queue.shift(); emitted.push(a);
    let event;
    const inject = !injected && fault && a.kind === fault.kind;
    if (inject) injected = true;
    if (a.kind === 'mc.reply') continue;
    if (a.kind === 'llm.complete') {
      modelCalls++;
      apply({ kind: 'llm.reply', body, correlation_id: a.correlation_id, payload: { reply: { plan: [] } } });
      continue;
    }
    if (inject && fault.mode === 'reject') event = reject(a, fault.code ?? 'interrupted');
    else if (a.kind === 'mc.query') event = done(a, 'queried', { what: 'inventory', inventory: world.hand ? [world.hand] : [] });
    else if (a.kind === 'mc.stop') event = done(a, 'stopped');
    else if (a.kind === 'mc.goto') {
      world.pos = { x: a.payload.x, y: a.payload.y, z: a.payload.z };
      event = done(a, 'arrived', { pos: inject && fault.mode === 'wrong-arrival' ? { x: 99, y: 64, z: 0 } : world.pos });
    } else {
      const src = a.kind !== 'mc.store';
      const target = src ? from : to;
      const distance = (world.pos.x - target.x) ** 2 + (world.pos.y - target.y) ** 2 + (world.pos.z - target.z) ** 2;
      if (inject && fault.mode === 'vanish') {
        world.drops.push(...(src ? world.source : world.destination));
        if (src) { world.source = []; world.sourceExists = false; }
        else { world.destination = []; world.destinationExists = false; }
      }
      if (distance > 16) event = reject(a, 'out_of_reach');
      else if (!(src ? world.sourceExists : world.destinationExists)) event = reject(a, 'not_a_container');
      else if (a.kind === 'mc.view_container') event = done(a, 'container_viewed', { items: world.source.filter(s => s.count > 0) });
      else if (a.kind === 'mc.take') {
        assert.equal(world.hand, null, 'never mix preexisting hand contents');
        let left = Math.min(a.payload.count, maxTake), moved = 0;
        for (const s of world.source) if (s.item === a.payload.item) {
          const n = Math.min(left, s.count); s.count -= n; left -= n; moved += n;
        }
        if (!moved) event = reject(a, 'no_item');
        else {
          world.hand = { item: a.payload.item, count: moved };
          event = done(a, 'taken', { item: a.payload.item, count: moved, held: clone(world.hand) });
        }
      } else if (a.kind === 'mc.store') {
        assert.equal(world.hand.item, a.payload.item);
        const moved = Math.min(a.payload.count, world.hand.count, maxStore, capacity - total(world.destination));
        if (moved <= 0) event = reject(a, 'container_full');
        else {
          world.destination.push({ item: world.hand.item, count: moved });
          world.hand.count -= moved;
          if (!world.hand.count) world.hand = null;
          event = done(a, 'stored', { item: a.payload.item, count: moved, held: clone(world.hand) });
        }
      } else assert.fail(`unexpected action ${a.kind}`);
      if (inject && fault.mode === 'bad-receipt' && event.payload.status === 'done') event.payload.evidence.count++;
      if (inject && fault.mode === 'stuck') event = { kind: 'mc.stuck', body, correlation_id: a.correlation_id, payload: { reason: 'injected interruption after commit' } };
    }
    assert.deepEqual(tally(world), before, 'world+hand+drops conservation at every primitive');
    apply(event);
    // Immediate duplicate success/failure and unrelated IDs cannot consume a slot.
    const snapshot = clone(out.memory);
    assert.deepEqual(twice(event, out.memory), { actions: [], memory: snapshot });
    assert.deepEqual(twice({ ...event, correlation_id: 'old-id' }, out.memory), { actions: [], memory: snapshot });
  }
  assert.deepEqual(tally(world), before);
  if (fault) assert.ok(injected, `fault reached: ${JSON.stringify(fault)}`);
  assert.ok(modelCalls <= 1);
  const ids = emitted.map(a => a.correlation_id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(out.memory.history.every(h => h.expected));
  assert.deepEqual(emitted, out.memory.history.map(h => h.action));
  for (const h of out.memory.history) assert.equal(h.action.body, body);
  // Re-run the complete frozen event tape twice, checking every full memory.
  for (let replay = 0; replay < 2; replay++) {
    let memory = initialHaulMemory(body);
    for (let i = 0; i < events.length; i++) {
      const next = twice(events[i], memory);
      assert.equal(JSON.stringify(next), outputs[i]); memory = next.memory;
    }
    assert.deepEqual(memory, out.memory);
  }
  return { ...out, world, before, emitted, rejectionCodes, modelCalls };
}

test('T-JOB-haul: ten mixed 64-item stacks, chests 12 apart, every item accounted; zero claim/reach rejects', () => {
  const r = simulate();
  assert.equal(r.memory.job.status, 'done');
  assert.equal(r.memory.job.moved, 640);
  assert.equal(r.memory.job.total, 640);
  assert.equal(total(r.world.source), 0);
  assert.equal(total(r.world.destination), 640);
  assert.equal(r.world.hand, null);
  assert.deepEqual(r.rejectionCodes, []);
  assert.equal(r.modelCalls, 0);
  assert.ok(r.emitted.every(a => ['mc.query', 'mc.goto', 'mc.view_container', 'mc.take', 'mc.store', 'mc.reply'].includes(a.kind)));
});

test('haul: empty source and absent item complete 0/0, count is clamped to source snapshot', () => {
  for (const options of [{ source: [] }, { params: { item: 'minecraft:emerald' } }]) {
    const r = simulate(options);
    assert.equal(r.memory.job.status, 'done');
    assert.equal(r.memory.job.total, 0);
    assert.equal(r.memory.job.moved, 0);
    assert.equal(r.emitted.filter(a => a.kind === 'mc.take').length, 0);
  }
  const r = simulate({ source: [{ slot: 0, item: stone, count: 9 }], params: { count: 40 } });
  assert.equal(r.memory.job.total, 9); assert.equal(r.memory.job.moved, 9);
});

test('haul: filter/count and stable slot selection, partial take/store actual counts', () => {
  const r = simulate({ params: { item: stone, count: 73 }, maxTake: 19, maxStore: 7 });
  assert.equal(r.memory.job.status, 'done');
  assert.equal(r.memory.job.total, 73); assert.equal(r.memory.job.moved, 73);
  assert.equal(total(r.world.destination), 73);
  assert.ok(r.world.destination.every(s => s.item === stone));
  assert.equal(total(r.world.source), 567);
  assert.ok(r.emitted.filter(a => a.kind === 'mc.take').every(a => a.payload.count <= 64));
  const selected = simulate({ source: [{ slot: 4, item: dirt, count: 10 }, { slot: 0, item: stone, count: 10 }], params: { count: 12 } });
  assert.deepEqual(selected.world.destination.map(s => [s.item, s.count]), [[stone, 10], [dirt, 2]]);
});

test('haul: all preexisting held items, matching or not, are preserved without depositing or taking', () => {
  for (const item of [stone, 'minecraft:emerald']) {
    const r = simulate({ hand: { item, count: 7 }, params: { item: stone } });
    assert.equal(r.memory.job.status, 'needs-help');
    assert.deepEqual(r.world.hand, { item, count: 7 });
    assert.equal(r.memory.job.moved, 0);
    assert.equal(r.memory.job.total, null);
    assert.equal(r.modelCalls, 1);
    assert.equal(r.emitted.filter(a => ['mc.take', 'mc.store', 'mc.goto'].includes(a.kind)).length, 0);
    assert.deepEqual(r.memory.banned, [], 'successful inventory query is not banned');
    const retry=haulStep({kind:'job.start',body,payload:{id:'after-owner-cleared',kind:'haul',params:{from,to}}},r.memory);
    assert.equal(retry.actions[0].kind,'mc.query');
  }
});

test('haul: destination full after partial delivery retains remaining hand, reports exact progress', () => {
  const r = simulate({ capacity: 13 });
  assert.equal(r.memory.job.status, 'needs-help');
  assert.equal(r.memory.job.moved, 13);
  assert.equal(r.memory.job.total, 640);
  assert.equal(r.world.hand.count, 51);
  assert.equal(r.modelCalls, 1);
  assert.equal(r.rejectionCodes.at(-1), 'container_full');
  assert.ok(r.emitted.at(-1).payload.text.includes('13 / 640'));
});

test('T-JOB-conservation: 50 seeded randomized fault jobs conserve each item through frozen twice replay', () => {
  let seed = 0x50a110;
  const random = max => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) % max; };
  const faults = [
    { kind: 'mc.goto', mode: 'reject', code: 'blocked' },
    { kind: 'mc.goto', mode: 'wrong-arrival' },
    { kind: 'mc.view_container', mode: 'vanish' },
    { kind: 'mc.take', mode: 'vanish' },
    { kind: 'mc.store', mode: 'vanish' },
    { kind: 'mc.take', mode: 'reject', code: 'inventory_full' },
    { kind: 'mc.store', mode: 'reject', code: 'container_full' },
    { kind: 'mc.take', mode: 'bad-receipt' },
    { kind: 'mc.store', mode: 'bad-receipt' },
    { kind: 'mc.take', mode: 'stuck' },
  ];
  let tested = 0;
  for (let job = 0; job < 50; job++) {
    const source = stacks(1 + random(10)).map(s => ({ ...s, count: 1 + random(64) }));
    const r = simulate({ source, maxTake: 1 + random(64), maxStore: 1 + random(64),
      params: { count: 1 + random(total(source)) }, fault: faults[job % faults.length] });
    assert.equal(r.memory.job.status, 'needs-help');
    assert.equal(r.modelCalls, 1);
    assert.equal(r.memory.banned.length, 1);
    assert.deepEqual(tally(r.world), r.before);
    tested++;
  }
  assert.equal(tested, 50);
});

function at(kind) {
  let out = twice(start(), initialHaulMemory(body));
  if (kind === 'mc.query') return out;
  out = twice(done(out.actions[0], 'queried', { what: 'inventory', inventory: [] }), out.memory);
  if (kind === 'mc.goto') return out;
  out = twice(done(out.actions[0], 'arrived', { pos: from }), out.memory);
  if (kind === 'mc.view_container') return out;
  out = twice(done(out.actions[0], 'container_viewed', { items: [{ slot: 0, item: stone, count: 64 }] }), out.memory);
  if (kind === 'mc.take') return out;
  out = twice(done(out.actions[0], 'taken', { item: stone, count: 64, held: { item: stone, count: 64 } }), out.memory);
  out = twice(done(out.actions[0], 'arrived', { pos: to }), out.memory);
  assert.equal(kind, 'mc.store');
  return out;
}
function failAt(kind) {
  const out = at(kind);
  return twice({ kind: 'mc.result', body, correlation_id: out.actions[0].correlation_id,
    payload: { status: 'failed', code: 'interrupted' } }, out.memory);
}

test('haul: forged arrival and malformed inventory/view/transfer evidence stop without credit', () => {
  const cases = [
    ['mc.query', 'queried', {}],
    ['mc.query', 'queried', { what: 'inventory', inventory: [{ item: stone, count: 0 }] }],
    ['mc.goto', 'arrived', {}],
    ['mc.goto', 'arrived', { pos: { ...from, x: 2 } }],
    ['mc.view_container', 'container_viewed', { items: [{ slot: 0, item: stone, count: 1 }, { slot: 0, item: dirt, count: 2 }] }],
    ['mc.take', 'taken', { item: stone, count: 65, held: { item: stone, count: 65 } }],
    ['mc.take', 'taken', { item: dirt, count: 5, held: { item: dirt, count: 5 } }],
    ['mc.take', 'taken', { item: stone, count: 5, held: null }],
    ['mc.store', 'stored', { item: stone, count: 0, held: { item: stone, count: 64 } }],
    ['mc.store', 'stored', { item: stone, count: 4, held: null }],
    ['mc.store', 'stored', { item: stone, count: 65, held: null }],
  ];
  for (const [kind, code, evidence] of cases) {
    const prior = at(kind), out = twice(done(prior.actions[0], code, evidence), prior.memory);
    assert.equal(out.memory.job.status, 'stopped');
    assert.equal(out.memory.job.moved, 0);
    assert.deepEqual(out.actions.map(a => a.kind), ['mc.stop', 'llm.complete']);
    assert.equal(out.memory.banned.length, 1);
  }
});

test('haul: stop barrier, model/stop ordering, model errors and unsupported plans never resume or retry bans', () => {
  for (const first of ['stop', 'model']) for (const payload of [{ reply: { plan: [] } }, { error: { code: 'MODEL_FAILURE' } },
    { reply: { plan: [{ kind: 'mc.take', payload: {} }] } }]) {
    const failed = failAt('mc.store');
    const stop = done(failed.memory.stop.action, 'stopped');
    const model = { kind: 'llm.reply', body, correlation_id: failed.memory.model.correlation_id, payload };
    let out = twice(first === 'stop' ? stop : model, failed.memory);
    assert.deepEqual(twice(start({}, 'new-while-barrier'), out.memory).actions, []);
    out = twice(first === 'stop' ? model : stop, out.memory);
    assert.equal(out.memory.job.status, 'needs-help');
    assert.equal(out.memory.inFlight, null); assert.equal(out.memory.stop, null); assert.equal(out.memory.model, null);
    assert.equal(out.memory.history.filter(h => h.action.kind === 'llm.complete').length, 1);
    assert.equal(out.memory.history.filter(h => h.action.kind === 'mc.reply').length, 1);
    assert.deepEqual(twice(model, out.memory).actions, []);
    assert.deepEqual(twice(stop, out.memory).actions, []);
    assert.equal(out.memory.banned.length, 1);
  }
  const failed = failAt('mc.take');
  let out = twice({ kind: 'mc.result', body, correlation_id: failed.memory.stop.action.correlation_id,
    payload: { status: 'failed', code: 'interrupted' } }, failed.memory);
  assert.ok(out.memory.stop); assert.ok(out.memory.inFlight);
  out = twice({ kind: 'llm.reply', body, correlation_id: out.memory.model.correlation_id, payload: { reply: { plan: [] } } }, out.memory);
  assert.ok(out.memory.stop);
  assert.deepEqual(twice(start({}, 'new'), out.memory).actions, []);
  assert.equal(out.memory.history.filter(h => h.action.kind === 'mc.reply').length, 1);
});

test('haul: persistent semantic bans checked before dispatch on later jobs', () => {
  let out = failAt('mc.query');
  out = twice(done(out.memory.stop.action, 'stopped'), out.memory);
  out = twice({ kind: 'llm.reply', body, correlation_id: out.memory.model.correlation_id, payload: { reply: { plan: [] } } }, out.memory);
  out = twice(start({}, 'second'), out.memory);
  assert.equal(out.memory.job.failure.reason.code, 'banned_action');
  assert.deepEqual(out.actions.map(a => a.kind), ['mc.stop', 'llm.complete']);
  assert.equal(out.memory.history.filter(h => h.action.kind === 'mc.query').length, 1);
});

test('haul: validation, wrong body, busy/duplicate jobs, state observations, stale results and body.gone', () => {
  assert.throws(() => initialHaulMemory(''), /body/);
  const memory = initialHaulMemory(body);
  for (const params of [{ from: to }, { count: 0 }, { count: 1.5 }, { item: 'stone' }, { optional: true },
    { from: { ...from, x: 0.5 } }, { to: { ...to, y: 2048 } }]) assert.deepEqual(twice(start(params), memory).actions, []);
  const other = start(); other.body = 'other';
  assert.deepEqual(twice(other, memory), { actions: [], memory });
  let out = twice({ kind: 'mc.state', body, payload: { inventory: [{ item: stone, count: 12 }] } }, memory);
  out = twice(start(), out.memory);
  assert.equal(out.actions[0].kind, 'mc.query', 'pushed state cannot replace fresh evidence');
  assert.deepEqual(twice(start({}, 'busy'), out.memory).actions, []);
  assert.deepEqual(twice({ kind: 'mc.stuck', body, correlation_id: 'stale' }, out.memory).actions, []);
  const gone = twice({ kind: 'body.gone', body }, out.memory);
  assert.equal(gone.memory.available, false);
  assert.deepEqual(twice(done(out.actions[0], 'queried', { what: 'inventory', inventory: [] }), gone.memory).actions, []);
  assert.deepEqual(twice(start({}, 'next'), gone.memory).actions, []);
  const complete = simulate({ source: [] });
  assert.deepEqual(twice(start(), complete.memory).actions, []);
});

test('haul: failure envelope dispatches through the actual recorded-reply port, no provider', async () => {
  const out = failAt('mc.store');
  const action = out.actions.find(a => a.kind === 'llm.complete');
  assert.equal(action.payload.purpose, 'haul-needs-help');
  const directory = await mkdtemp(join(process.env.TMPDIR || process.env.RUNNER_TEMP || tmpdir(), 'haul-recording-'));
  try {
    const request = action.payload;
    await writeFile(join(directory, `${recordingKey(request)}.json`), JSON.stringify({ version: 1, request, reply: { plan: [] } }));
    const port = createModelPort({ backend: recordedBackend({ directory }) });
    const reply = await port.dispatch(action);
    assert.deepEqual(reply.payload, { reply: { plan: [] } });
    const next = twice({ ...reply, body }, out.memory);
    assert.equal(next.memory.job.status, 'needs-help');
    assert.equal(next.actions[0].kind, 'mc.reply');
    assert.ok(next.memory.stop, 'model reply does not release physical slot');
  } finally { await rm(directory, { recursive: true, force: true }); }
});
