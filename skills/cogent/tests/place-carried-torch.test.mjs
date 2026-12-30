// Offline pure-policy/contract proof; no Paper, runner IO, or live inference.
import test from 'node:test';
import assert from 'node:assert/strict';
import { policy } from '../place-carried-torch.js';
import { translate } from '../adapter.mjs';
import { contract, validateContract } from '../schema.mjs';
import { skills, loadPhraseIndex } from '../library.mjs';
import { expandSchema } from './fixture.mjs';

function observation() {
  const config = { app: 'fixture', body: 'h_fixture', owner: 'p_owner', operations: { 'mc.torch': 'fixture_torch' } };
  return {
    config, app: config.app, body: config.body, connected: true,
    registry: { apps: [{ app: { id: config.app }, connected: true, unchecked: [],
      actuators: [{ name: 'fixture_torch', args: expandSchema(contract('ops/mc.torch.json'), 'ops/mc.torch.json') }] }] },
    owner: { player: config.owner, online: true, stop_epoch: 'stop1', presence_epoch: 'presence1' },
    task: { id: 'torch1', params: {} }, now: 1000, observedAt: 1000, sequence: 1,
    own: { pos: { x: 0, y: 64, z: 0 }, hp: 20 }, claim: null,
    truncated: false, bodyTask: null, items: { 'minecraft:torch': 1 }, act: null,
  };
}
function next(o) { o.sequence++; o.observedAt++; o.now++; return o; }
function reply(o, m, evidence = { placed: false }) {
  next(o); o.act = { tag: m.tag, status: 'done', code: 'lit', note: '', evidence };
}

test('standalone policy is absent from registry and phrase recall', () => {
  assert.equal(skills['place-carried-torch'], undefined);
  assert.equal(loadPhraseIndex().some(x => x.skill === 'place-carried-torch'), false);
});
for (const force of [undefined, false, true]) test(`one bounded canonical torch intent, force=${force}`, () => {
  const o = observation(), m = {};
  if (force !== undefined) o.task.params.force = force;
  const output = policy(o, m);
  assert.deepEqual(output.act, { kind: 'torch', force: force ?? false, timeout: 10, tag: 'torch1:1:torch' });
  const { op, payload } = translate(output.act, o.config);
  assert.equal(op, 'mc.torch');
  assert.deepEqual(payload.args, { force: force ?? false });
  validateContract(payload, 'ops/mc.torch.json');
  reply(o, m);
  const done = policy(o, m);
  assert.equal(done.done, true);
  assert.equal(done.receipt.evidence.placed, false);
  for (let i = 0; i < 20; i++) assert.deepEqual(policy(next(o), m), done);
});
for (const evidence of [{ placed: false }, { placed: false, pos: { x: 1, y: 64, z: 0 } }, { placed: true, pos: { x: 1, y: 64, z: 0 } }]) test(`preserves canonical lit evidence ${JSON.stringify(evidence)}`, () => {
  const o = observation(), m = {}; policy(o, m); reply(o, m, evidence);
  o.items = {}; // Receipt consumption does not require remaining stock.
  const done = policy(o, m);
  assert.equal(done.done, true); assert.deepEqual(done.receipt.evidence, evidence);
  assert.deepEqual(o.items, {}); // Never invent inventory deltas.
});
const guards = {
  'wrong body': o => o.body = 'h_other',
  'wrong app': o => o.app = 'other',
  'disconnected': o => o.connected = false,
  'wrong owner': o => o.owner.player = 'p_other',
  'legacy owner': o => delete o.owner.player,
  'offline owner': o => o.owner.online = false,
  'missing Stop epoch': o => delete o.owner.stop_epoch,
  'missing presence epoch': o => delete o.owner.presence_epoch,
  'stale': o => o.now += 5001,
  'future': o => o.now--,
  'missing clock': o => delete o.now,
  'truncated': o => o.truncated = true,
  'dead': o => o.own.hp = 0,
  'busy': o => o.bodyTask = 'a_other',
  'legacy claim': o => delete o.claim,
  'outside claim': o => o.claim = { min: { x: 1, y: 64, z: 0 }, max: { x: 2, y: 64, z: 0 } },
  'no torch': o => o.items = { 'minecraft:coal': 64, 'minecraft:stick': 64 },
  'soul torch only': o => o.items = { 'minecraft:soul_torch': 1 },
  'invalid count': o => o.items['minecraft:torch'] = 0.5,
  'no mapping': o => o.config.operations = {},
  'revoked capability': o => o.registry.apps[0].actuators = [],
  'ambiguous app': o => o.registry.apps.push(structuredClone(o.registry.apps[0])),
  'disconnected registration': o => o.registry.apps[0].connected = false,
  'unchecked registration': o => o.registry.apps[0].unchecked = ['unsafe'],
  'incompatible schema': o => o.registry.apps[0].actuators[0].args = { type: 'string' },
  'coordinates': o => o.task.params.x = 1,
  'craft request': o => o.task.params.craft = true,
  'invalid force': o => o.task.params.force = 'yes',
  'unbounded timeout': o => o.task.params.timeout = 61,
};
for (const [name, mutate] of Object.entries(guards)) test(`admission refuses ${name} and retires`, () => {
  const o = observation(), m = {}; mutate(o);
  const failed = policy(o, m);
  assert.ok(failed.failed, name); assert.equal(failed.act, undefined); assert.equal(m.sent, undefined);
  assert.deepEqual(policy(observation(), m), failed);
});
for (const [name, mutate] of Object.entries({
  Stop: o => o.owner.stop_epoch = 'stop2',
  'owner loss': o => o.owner.online = false,
  'coalesced loss/rejoin': o => o.owner.presence_epoch = 'presence2',
  'owner replacement': o => o.owner.player = 'p_other',
  'body replacement': o => o.body = 'h_other',
  'claim replacement': o => o.claim = { min: { x: 0, y: 64, z: 0 }, max: { x: 1, y: 64, z: 0 } },
  'task replacement': o => o.task.id = 'other',
  'intent replacement': o => o.task.params.force = true,
  'stale sequence': o => o.sequence--,
  'timestamp regression': o => o.observedAt -= 2,
})) test(`${name} after dispatch permanently retires even with lit receipt`, () => {
  const o = observation(), m = {}; policy(o, m); reply(o, m); mutate(o);
  const failed = policy(o, m); assert.ok(failed.failed); assert.equal(failed.act, undefined);
  assert.deepEqual(policy(next(observation()), m), failed);
});
for (const receipt of [null, { tag: 'wrong' }, { status: 'done', code: 'lit', note: '', evidence: { placed: true } },
  { status: 'done', code: 'lit', note: '', evidence: {} }, { status: 'done', code: 'arrived', note: '', evidence: { placed: false } }]) test(`unknown/malformed receipt never replays ${JSON.stringify(receipt)}`, () => {
  const o = observation(), m = {}; policy(o, m); next(o);
  o.act = receipt && { tag: m.tag, ...receipt };
  const failed = policy(o, m); assert.match(failed.failed, /outcome_unknown/);
  const restored = structuredClone(m); reply(o, restored);
  assert.deepEqual(policy(o, restored), failed);
});
for (const [status, code] of [['rejected', 'not_in_claim'], ['rejected', 'unsupported'], ['rejected', 'no_item'], ['rejected', 'blocked'], ['failed', 'interrupted'], ['timed_out', 'deadline'], ['cancelled', 'stopped']]) test(`preserves ${status}/${code} without fallback`, () => {
  const o = observation(), m = {}; policy(o, m); next(o);
  o.act = { tag: m.tag, status, code, note: 'native refusal', evidence: {} };
  const failed = policy(o, m);
  assert.equal(failed.failed, `${code}: native refusal`); assert.deepEqual(failed.receipt, o.act);
  assert.deepEqual(policy(next(o), structuredClone(m)), failed);
});
test('persisted sent intent without receipt does not emit again after restart', () => {
  const o = observation(), m = {}; policy(o, m);
  const restored = JSON.parse(JSON.stringify(m));
  assert.match(policy(next(o), restored).failed, /outcome_unknown/);
});
