import test from 'node:test';
import assert from 'node:assert/strict';
import { MinecraftRunner } from '../runner.mjs';
import { MinecraftRunner as LegacyRunner } from './legacy-survival-runner.mjs';
import { translate } from '../adapter.mjs';
import { contract, validateContract } from '../schema.mjs';
import { OPTIONAL_OPERATIONS, optionalPayload, validateOptionalReceipt } from '../survival-contract.mjs';
import { FixtureAide, config, expandSchema } from './fixture.mjs';
const pos = { x: 1, y: 64, z: 2 };
const cases = [
  ['mc.craft', { item: 'minecraft:stick', count: 1 }, 'crafted', { item: 'minecraft:stick', count: 4 }],
  ['mc.smelt', { item: 'minecraft:raw_iron', count: 1 }, 'smelted', { item: 'minecraft:iron_ingot', count: 1 }],
  ['mc.attack', { mob: 'minecraft:zombie' }, 'attacked', { mob: 'minecraft:zombie', killed: false }],
  ['mc.eat', { item: 'minecraft:bread' }, 'eaten', { item: 'minecraft:bread', count: 1 }],
  ['mc.sleep', pos, 'slept', { slept: true }],
  ['mc.torch', { force: false }, 'lit', { placed: false }],
  ['mc.harvest', { crop: 'carrots', count: 2 }, 'harvested', { changed: 2, replanted: 0 }],
  ['mc.till_sow', { ...pos, seed: 'minecraft:wheat_seeds' }, 'sown', { pos, seed: 'minecraft:wheat_seeds' }],
  ['mc.explore', { seconds: 1, dir: 'east', distance: 16 }, 'explored', { pos, found: false }],
];
function runnerFor(op, args, receipt) {
  const io = new FixtureAide(), cfg = structuredClone(config);
  cfg.operations[op] = 'canonical_action';
  io.reg.apps[0].actuators.push({ name: 'canonical_action', args: expandSchema(optionalPayload(op), `ops/${op}.json`) });
  let dispatches = 0;
  io.act = async () => { dispatches++; return receipt; };
  const definition = { params: { type: 'object' }, policy: (_o, m) => m.sent ? { done: true } : (m.sent = true, { act: { kind: op.slice(3), ...args } }) };
  const options = { io, config: cfg, task: { id: 'canonical', skill: 'canonical' }, skillLibrary: { canonical: definition } };
  return { runner: new MinecraftRunner(options), options, count: () => dispatches };
}
for (const [op, args, code, evidence] of cases) test(`canonical ${op} arguments and receipt complete without replay`, async () => {
  assert.strictEqual(optionalPayload(op), contract(`ops/${op}.json`));
  const receipt = { status: 'done', code, note: '', evidence };
  const { runner, count } = runnerFor(op, args, receipt);
  assert.equal((await runner.tick()).status, 'running');
  assert.deepEqual(runner.state.last.evidence, evidence);
  assert.equal((await runner.tick()).status, 'done');
  assert.equal(count(), 1);
});
test('all imported optional operations use the canonical document, including no-placement torch', () => {
  assert.equal(cases.length, OPTIONAL_OPERATIONS.length);
  for (const [op, args, code, evidence] of cases) {
    const payload = translate({ kind: op.slice(3), ...args }, config).payload;
    validateContract(payload, `ops/${op}.json`);
    assert.doesNotThrow(() => validateOptionalReceipt({ status: 'done', code, note: '', evidence }, op, payload));
  }
  assert.doesNotThrow(() => validateOptionalReceipt({ status: 'done', code: 'lit', note: '', evidence: { placed: true, pos } }, 'mc.torch', { args: {} }));
});
for (const [op, args] of [['mc.torch', pos], ['mc.explore', { goal: 'descend', y: 16, distance: 8 }]]) test(`legacy ${op} intent is refused before checkpoint/dispatch, not reinterpreted`, async () => {
  const { runner, count } = runnerFor(op, args, {});
  assert.equal((await runner.tick()).status, 'failed');
  assert.match(runner.state.error, /unsupported/);
  assert.equal(count(), 0);
  assert.equal(runner.state.intent, undefined);
});
test('invalid canonical receipt stays unknown across restart and test dialect cannot reinterpret checkpoint', async () => {
  const { runner, options, count } = runnerFor('mc.attack', { mob: 'minecraft:zombie' }, { status: 'done', code: 'attacked', note: '', evidence: { mob: 'minecraft:zombie', killed: 'no' } });
  assert.equal((await runner.tick()).status, 'outcome_unknown');
  const restored = new MinecraftRunner({ ...options, snapshot: runner.state });
  await restored.tick(); assert.equal(count(), 1);
  assert.throws(() => new LegacyRunner({ ...options, snapshot: runner.state }), /binding changed/);
  const legacy = new LegacyRunner(options);
  assert.throws(() => new MinecraftRunner({ ...options, snapshot: legacy.state }), /binding changed/);
});
