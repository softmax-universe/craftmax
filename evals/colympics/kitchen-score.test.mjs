import test from 'node:test';
import assert from 'node:assert/strict';
import {scoreKitchen, UPSTREAM_REVISION, MAX_ORDERS, MAX_EVIDENCE, MAX_INPUT_BYTES} from './kitchen-score.mjs';

function sample(team = false, level = 1) {
  const actors = [{actorId: 'prep', connectionId: 'conn-1'}];
  if (team) actors.push({actorId: 'service', connectionId: 'conn-2'});
  const contract = {version: 1, event: 'kitchen', mode: 'puzzle-station-v1', revision: UPSTREAM_REVISION,
    runId: 'run-1', worldId: 'world-1', courseId: 'kitchen-level-1', level, actors,
    readerId: 'prep', startTick: 0, deadlineTick: 1200, orders: []};
  const trust = {source: 'trusted-station', runId: contract.runId, worldId: contract.worldId,
    courseId: contract.courseId, actors: structuredClone(actors)};
  const evidence = [];
  const add = (kind, tick, data = {}) => evidence.push({eventId: `ev-${evidence.length}`, seq: evidence.length,
    tick, source: trust.source, runId: contract.runId, worldId: contract.worldId, courseId: contract.courseId, kind, ...data});
  add('initial', 0, {complete: true, stock: [], window: null});
  const service = actors.at(-1);
  for (let n = 0; n < level + 1; n++) {
    const openedTick = n * 10, color = ['red', 'blue', 'lime'][n % Math.min(3, level + 1)];
    const orderId = `order-${n}`, tokenId = `token-${n}`;
    contract.orders.push({orderId, color, openedTick, deadlineTick: openedTick + 400 - 45 * level + 20 * (n % Math.min(3, level + 1))});
    add('order', openedTick, {orderId});
    add('prep', openedTick + 1, {...actors[0], tokenId, color});
    add('deposit', openedTick + 2, {...actors[0], tokenId});
    add('collect', openedTick + 3, {...service, tokenId});
    add('serve', openedTick + 4, {...service, tokenId, orderId});
  }
  add('final', (level + 1) * 10, {complete: true, stock: [], window: null});
  return {contract, evidence, trust};
}
const score = s => scoreKitchen(s.contract, s.evidence, s.trust);
const renumber = s => s.evidence.forEach((e, i) => { e.seq = i; e.eventId = `ev-${i}`; });
const reject = s => { const r = score(s); assert.notEqual(r.status, 'complete'); assert.equal(r.completed, false); };

test('original levels finish with fresh exact color station services without mutating input', () => {
  for (const team of [false, true]) for (const level of [1, 2, 3]) {
    const s = sample(team, level), before = structuredClone(s);
    assert.deepEqual(score(s), {version: 1, event: 'kitchen', status: 'complete', completed: true,
      reason: 'service_finished', served: level + 1, required: level + 1, missed: 0, physicalExecution: 'unverified'});
    assert.deepEqual(s, before);
    Object.freeze(s.contract); assert.equal(score(s).completed, true);
  }
});

test('idle reset, initial stock and raw ingredients alone never complete', () => {
  const idle = sample(); idle.contract.orders = []; idle.evidence = [idle.evidence[0], idle.evidence.at(-1)]; renumber(idle);
  assert.equal(score(idle).served, 0); assert.equal(score(idle).status, 'incomplete');
  for (const field of ['stock', 'window']) {
    const s = sample(); s.evidence[0][field] = field === 'stock' ? [{actorId: 'prep', tokenId: 'old-meal'}] : 'old-meal';
    reject(s); assert.equal(score(s).reason, 'nonempty_or_missing_reset');
  }
  const raw = sample(); raw.contract.orders = [raw.contract.orders[0]];
  raw.evidence = raw.evidence.slice(0, 3);
  raw.evidence.push({...sample().evidence.at(-1), stock: [{actorId: 'prep', tokenId: 'token-0'}]}); renumber(raw);
  assert.equal(score(raw).served, 0); assert.equal(score(raw).status, 'incomplete');
});

test('one dish, wrong color/count/order/components and preexisting meal do not pass', () => {
  const one = sample(); one.contract.orders.pop(); one.evidence.splice(6, 5); renumber(one);
  assert.equal(score(one).served, 1); reject(one);
  for (const change of [s => { s.evidence[2].color = 'lime'; },
    s => { s.evidence[5].orderId = 'other'; }, s => { s.evidence[5].tokenId = 'old-meal'; },
    s => { s.evidence[2].count = 2; }, s => { s.evidence[2].components = ['red', 'blue']; },
    s => { s.contract.orders[0].count = 2; }, s => { s.evidence[2].color = 'minecraft:mushroom_stew'; }]) {
    const s = sample(); change(s); reject(s);
  }
});

test('single-location tokens cannot double-count inventory/window, be collected twice or reused', () => {
  for (const change of [s => { s.evidence[3].tokenId = 'foreign'; },
    s => { s.evidence[4].kind = 'deposit'; },
    s => { s.evidence[5].kind = 'collect'; delete s.evidence[5].orderId; },
    s => { s.evidence[7].tokenId = 'token-0'; },
    s => { s.evidence.at(-1).stock = [{actorId: 'prep', tokenId: 'token-0'}]; },
    s => { s.evidence.at(-1).window = 'token-0'; }]) {
    const s = sample(); change(s); reject(s);
  }
});

test('team roles and actor connection custody are explicit', () => {
  for (const change of [s => { s.evidence[2].actorId = 'service'; s.evidence[2].connectionId = 'conn-2'; },
    s => { s.evidence[4].actorId = 'prep'; s.evidence[4].connectionId = 'conn-1'; },
    s => { s.evidence[5].connectionId = 'reconnected'; },
    s => { s.contract.actors[1].connectionId = 'conn-1'; },
    s => { s.trust.actors[1] = s.trust.actors[0]; }]) {
    const s = sample(true); change(s); reject(s);
  }
});

test('foreign/stale/duplicate/conflicting/nonfinite/out-of-order evidence fails closed', () => {
  for (const field of ['runId', 'worldId', 'courseId', 'source']) {
    const s = sample(); s.evidence[3][field] = 'foreign'; reject(s);
  }
  for (const change of [s => { s.evidence[3].eventId = s.evidence[2].eventId; },
    s => { s.evidence[3].seq = 8; }, s => { s.evidence[3].tick = -1; },
    s => { s.evidence[3].tick = NaN; }, s => { s.evidence[3].tick = Infinity; },
    s => { s.evidence[3].tick = 0.5; }, s => { s.evidence[3].tick = 0; },
    s => { s.evidence[3] = {...s.evidence[2]}; }, s => { s.evidence[0].tick = 1; },
    s => { s.evidence.at(-1).complete = false; }]) {
    const s = sample(); change(s); reject(s);
  }
});

test('missing evidence is unknown, not success; JSON cannot establish observer trust', () => {
  const s = sample();
  assert.equal(scoreKitchen(s.contract, s.evidence).status, 'unknown');
  for (const field of ['runId', 'worldId', 'courseId', 'source', 'actors']) {
    const x = sample(); delete x.trust[field]; assert.equal(score(x).status, 'unknown');
  }
  const missing = sample(); missing.evidence.pop(); assert.equal(score(missing).status, 'unknown');
  assert.equal(scoreKitchen(s.contract, []).status, 'unknown');
  const order = sample(); order.contract.orders.push({...order.contract.orders[0], orderId: 'unobserved'});
  assert.equal(score(order).status, 'unknown');
});

test('exclusive order deadline, overall deadline and three misses are enforced', () => {
  const s = sample(); s.evidence[5].tick = s.contract.orders[0].deadlineTick;
  s.evidence = s.evidence.slice(0, 6); reject(s);
  const late = sample(); late.evidence.at(-1).tick = late.contract.deadlineTick + 1; reject(late);
  const exact = sample(); exact.contract.deadlineTick = exact.evidence.at(-1).tick;
  assert.equal(score(exact).completed, true);
  const misses = sample(false, 3); misses.evidence = [misses.evidence[0]];
  misses.contract.orders = ['red', 'blue', 'lime'].map((color, i) => ({orderId: `m-${i}`, color,
    openedTick: 0, deadlineTick: 265 + 20 * i}));
  for (const o of misses.contract.orders) misses.evidence.push({...sample().evidence[1], orderId: o.orderId});
  misses.evidence.push({...sample().evidence.at(-1), tick: 400}); renumber(misses);
  assert.equal(score(misses).missed, 3); assert.equal(score(misses).reason, 'three_missed_orders');
});

test('unsupported semantics are not invented meal recipes, yields, thresholds or parity', () => {
  for (const change of [s => { s.contract.mode = 'inventory-meals'; },
    s => { s.contract.revision = 'unknown'; }, s => { delete s.contract.mode; }]) {
    const s = sample(); change(s); assert.equal(score(s).status, 'unsupported');
  }
  for (const change of [s => { s.contract.level = 4; }, s => { s.contract.orders[0].deadlineTick++; },
    s => { s.contract.orders[0].color = 'yellow'; }, s => { s.contract.orders[1].orderId = 'order-0'; },
    s => { s.contract.deadlineTick = 12001; }, s => { s.contract.required = 1; }]) {
    const s = sample(); change(s); assert.equal(score(s).status, 'invalid');
  }
});

test('input caps and malformed sparse structures are rejected', () => {
  for (const change of [s => { s.evidence = Array(MAX_EVIDENCE + 1).fill(s.evidence[0]); },
    s => { s.contract.orders = Array(MAX_ORDERS + 1).fill(s.contract.orders[0]); },
    s => { s.evidence = new Array(3); }, s => { s.contract.actors = new Array(2); },
    s => { s.contract.orders = new Array(2); }, s => { s.contract.orders = null; },
    s => { s.evidence[4] = null; }, s => { s.contract.extra = 'x'.repeat(MAX_INPUT_BYTES); }]) {
    const s = sample(); change(s); reject(s);
  }
  const cycle = sample(); cycle.contract.self = cycle.contract; assert.equal(score(cycle).reason, 'non_json_input');
});
