import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describeAllaySkillApi as describe } from '../src/allay-skill-api.mjs';
import { MAPPINGS, loadCatalog } from '../scripts/act-support.mjs';

const advertisement = (ops = ['mc.goto', 'mc.stop', 'mc.take', 'mc.store', 'mc.reply'], stacks = 1) => ({
  seq: 1, at: 0, body: 'h_allay', data: {
    kind: 'allay', name: '[AI] Pip', owner: { player: 'p_owner', data_class: 'minor' },
    pos: { x: 0, y: 64, z: 0 },
    capabilities: { moves: 'fly', inventory_stacks: stacks, ops, handoff: false, data_class: true },
  },
});
const acts = result => result.acts.map(row => row.act);
const deepFreeze = v => {
  if (v && typeof v === 'object') { Object.values(v).forEach(deepFreeze); Object.freeze(v); }
  return v;
};

test('projects only full supported mappings; transfer needs both directions', () => {
  const full = describe(advertisement());
  assert.deepEqual(acts(full), ['stop', 'walk_to', 'transfer', 'store', 'take', 'goto']);
  assert.deepEqual(full.operations.map(op => op.name), ['mc.goto', 'mc.stop', 'mc.store', 'mc.take']);
  const partial = describe(advertisement(['mc.take']));
  assert.deepEqual(acts(partial), ['take']);
  assert.deepEqual(describe(advertisement([])).operations, []);
  assert.deepEqual(describe(advertisement([])).serverOnly, []);
});

test('optional operations stay absent; raw controls, public say, player and combat stay excluded', () => {
  const all = [...new Set(MAPPINGS.flatMap(row => row.ops)), 'mc.reply', 'mc.say', 'villager.say'];
  const full = describe(advertisement(all));
  for (const row of full.acts) {
    assert.equal(MAPPINGS.find(mapping => mapping.act === row.act).support, 'allay');
  }
  for (const name of ['craft', 'collect', 'clear_area', 'explore']) {
    assert.ok(acts(full).includes(name));
    assert.ok(!acts(describe(advertisement())).includes(name));
  }
  for (const name of ['attack', 'shoot', 'say', 'reply', 'look', 'window', 'eat', 'program', 'till_sow']) {
    assert.ok(!acts(full).includes(name), name);
  }
  assert.ok(!full.operations.some(op => ['mc.attack', 'mc.eat', 'mc.say', 'mc.reply'].includes(op.name)));
});

test('flight and one-stack vs expanded inventory do not imply new executors', () => {
  const ops = ['mc.goto', 'mc.till_sow'];
  const one = describe(advertisement(ops));
  const expanded = describe(advertisement(ops, 2));
  assert.equal(one.movement, 'fly');
  assert.equal(one.capacityProfile, 'one-stack');
  assert.equal(expanded.capacityProfile, 'expanded');
  assert.ok(!acts(one).includes('till_sow'));
  assert.ok(acts(expanded).includes('till_sow'));
  assert.ok(!acts(describe(advertisement(['mc.goto'], 64))).includes('till_sow'));
  assert.match(one.acts.find(row => row.act === 'walk_to').adaptation, /3D flight/);
  assert.equal(describe(advertisement([], 0)).capacityProfile, 'zero-stack');
});

test('reply is explicitly owner-private moderated server-only non-act and advertisement gated', () => {
  const [reply] = describe(advertisement(['mc.reply'])).serverOnly;
  assert.equal(reply.name, 'mc.reply');
  assert.equal(reply.act, false);
  assert.equal(reply.audience, 'owner-private');
  assert.equal(reply.moderation, 'adapter');
  assert.equal(reply.textLimits, 'negotiated minor/adult');
  assert.equal(reply.retryRejectedText, false);
  assert.deepEqual(describe(advertisement(['mc.reply'])).acts, []);
});

test('references resolve exact canonical params, args, result envelope and done schemas', () => {
  const catalog = loadCatalog();
  const all = describe(advertisement([...Object.keys(catalog.ops)], 9));
  for (const op of [...all.operations, ...all.serverOnly]) {
    for (const field of ['params', 'args', 'result', 'done']) {
      const url = new URL(op[field].$ref);
      const path = url.pathname.replace('/craftmax/', '');
      let schema = JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
      for (const part of url.hash.slice(2).split('/').filter(Boolean)) schema = schema[part];
      assert.ok(schema, `${op.name} ${field}`);
      if (field === 'done') assert.equal(schema.properties.code.const, catalog.ops[op.name].done_code);
    }
    assert.equal(op.result.$ref, 'https://softmax.com/craftmax/spec/v0.1/result.schema.json');
  }
});

test('invalid, missing, contradictory and non-allay advertisements fail closed', () => {
  for (const input of [undefined, null, {}, [], { data: advertisement().data }]) assert.equal(describe(input), null);
  const changes = [
    a => { delete a.data.capabilities; }, a => { delete a.data.capabilities.ops; },
    a => { a.data.kind = 'golem'; }, a => { a.data.kind = 'player'; },
    a => { a.data.capabilities.moves = 'walk'; }, a => { a.body = 'bad'; },
    a => { a.data.capabilities.ops = ['mc.goto', 'mc.goto']; },
    a => { a.data.capabilities.ops = ['bad op']; },
    a => { a.data.capabilities.inventory_stacks = 65; },
    a => { a.data.capabilities.inventory_stacks = 1.5; },
    a => { a.data.capabilities.creative = 'true'; }, a => { a.data.owner.data_class = 'unknown'; },
    a => { a.data.unknown = true; }, a => { a.at = NaN; },
  ];
  for (const change of changes) { const a = advertisement(); change(a); assert.equal(describe(a), null); }
});

test('bounded inert JSON input; getters are never executed and inputs/outputs remain immutable', () => {
  let calls = 0;
  const accessor = advertisement();
  Object.defineProperty(accessor.data.capabilities, 'ops', { enumerable: true, get() { calls++; throw Error('called'); } });
  assert.equal(describe(accessor), null);
  assert.equal(calls, 0);
  const huge = advertisement(Array.from({ length: 257 }, (_, i) => `mc.op_${i}`));
  assert.equal(describe(huge), null);
  const hugeString = advertisement(); hugeString.data.name = 'a'.repeat(1025);
  assert.equal(describe(hugeString), null);
  const cyclic = advertisement(); cyclic.data.owner = cyclic;
  assert.equal(describe(cyclic), null);
  const input = deepFreeze(advertisement());
  const before = JSON.stringify(input);
  const output = describe(input);
  assert.equal(JSON.stringify(input), before);
  assert.throws(() => output.acts.push({}));
  assert.throws(() => { output.operations[0].args.$ref = 'bad'; });
  const mutable = advertisement(); const saved = describe(mutable);
  mutable.data.capabilities.ops.length = 0;
  assert.deepEqual(saved, output);
  assert.deepEqual(describe(input), output);
  assert.deepEqual(describe(advertisement([...input.data.capabilities.ops].reverse())), output);
});
