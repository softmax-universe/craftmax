import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateParams, validateEvent, validateResult, eventSchema, opKind } from '../src/schema.mjs';

const pos = { x: 1, y: 64, z: 2 };
const item = { slot: 0, icon: 'minecraft:chest', label: 'Haul', job: 'haul.supplies', params: {} };
const args = { title: 'Jobs', items: [item] };
const envelope = (a) => ({ body: 'h_pip', deadline_s: 10, args: a });
const chosen = { seq: 1, at: 1, body: 'h_pip', data: {
  player: 'p_owner', data_class: 'adult', job: item.job, params: {}, owner_pos: pos, looking_at: null,
} };
const open = (a) => validateParams('menu.open', envelope(a)).ok;
const choose = (data) => validateEvent('menu.chosen', { ...chosen, data }).ok;
const withItem = (patch) => ({ ...args, items: [{ ...item, ...patch }] });
const omit = (obj, key) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));

test('menu.open is instant and requires the normal strict action envelope', () => {
  assert.equal(opKind('menu.open'), 'instant');
  assert.equal(open(args), true);
  for (const field of ['body', 'deadline_s', 'args']) {
    assert.equal(validateParams('menu.open', omit(envelope(args), field)).ok, false, field);
  }
  for (const patch of [{ deadline_s: 0 }, { deadline_s: 61 }, { deadline_s: 1.5 },
    { body: 'owner' }, { menu_id: 'extra' }, { title: 'not-flat' }]) {
    assert.equal(validateParams('menu.open', { ...envelope(args), ...patch }).ok, false);
  }
  for (const field of ['title', 'items']) assert.equal(open(omit(args, field)), false, field);
  for (const title of ['a', 'x'.repeat(120)]) assert.equal(open({ ...args, title }), true);
  for (const title of ['', 'x'.repeat(121), null, 1]) assert.equal(open({ ...args, title }), false);
  for (const items of [[], Array.from({ length: 26 }, (_, slot) => ({ ...item, slot }))]) {
    assert.equal(open({ ...args, items }), true);
  }
  for (const items of [null, {}, Array.from({ length: 27 }, (_, slot) => ({ ...item, slot: slot % 26 }))]) {
    assert.equal(open({ ...args, items }), false);
  }
  assert.equal(open({ ...args, owner: 'p_other' }), false);
});

test('job items require bounded slots, labels, resource IDs and no unknown fields', () => {
  for (const field of Object.keys(item)) assert.equal(open({ ...args, items: [omit(item, field)] }), false, field);
  for (const slot of [0, 25]) assert.equal(open(withItem({ slot })), true);
  for (const slot of [-1, 26, 0.5, '0', null]) assert.equal(open(withItem({ slot })), false);
  for (const label of ['a', 'x'.repeat(300)]) assert.equal(open(withItem({ label })), true);
  for (const label of ['', 'x'.repeat(301), null]) assert.equal(open(withItem({ label })), false);
  for (const icon of ['chest', 'Minecraft:chest', 'minecraft:chest[foo=bar]', null]) {
    assert.equal(open(withItem({ icon })), false);
  }
  assert.equal(open(withItem({ extra: true })), false);
  assert.equal(open({ ...args, items: [item, { ...item }] }), false, 'identical duplicates fail uniqueItems');
  // JSON Schema uniqueItems compares whole objects, not the slot projection.
  // Distinct entries reusing a slot MUST be rejected by adapter semantic validation.
});

for (const [name, check] of [
  ['menu.open', (job, params) => open(withItem({ job, params }))],
  ['menu.chosen', (job, params) => choose({ ...chosen.data, job, params })],
]) {
  test(`${name} shares bounded job identifiers and deliberately flat scalar params`, () => {
    for (const job of ['a', 'a'.repeat(64), 'haul_2.supplies-fast']) assert.equal(check(job, {}), true);
    for (const job of ['', 'a'.repeat(65), 'A', '1job', 'haul supplies', null, 1]) assert.equal(check(job, {}), false);
    for (const params of [{}, { s: '', b: true, f: false, n: 1.5, neg: -1, nil: null },
      { max: Number.MAX_SAFE_INTEGER, min: Number.MIN_SAFE_INTEGER },
      { s: 'x'.repeat(256) }, { ['a'.repeat(64)]: 0 }, Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`p${i}`, i]))]) {
      assert.equal(check('haul', params), true, JSON.stringify(params));
    }
    for (const params of [null, [], 'x', 1, true, { n: Infinity }, { n: -Infinity }, { n: NaN }, { n: 1e100 }, { n: 9007199254740992 }, { n: -9007199254740992 }, { nested: {} }, { nested: [] },
      { s: 'x'.repeat(257) }, { '': 1 }, { ['a'.repeat(65)]: 1 }, { 'bad key': 1 },
      { 'bad/key': 1 }, Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`p${i}`, i]))]) {
      assert.equal(check('haul', params), false, JSON.stringify(params));
    }
  });
}

test('menu.chosen has standard event framing, required owner observations and no wire menu ID', () => {
  assert.equal(validateEvent('menu.chosen', chosen).ok, true);
  for (const field of Object.keys(chosen)) assert.equal(validateEvent('menu.chosen', omit(chosen, field)).ok, false, field);
  for (const field of Object.keys(chosen.data)) assert.equal(choose(omit(chosen.data, field)), false, field);
  for (const patch of [{ player: 'owner' }, { data_class: 'unknown' }, { owner_pos: null },
    { looking_at: {} }, { menu_id: 'private' }, { slot: 0 }, { text: 'extra' }, { region: null }]) {
    assert.equal(choose({ ...chosen.data, ...patch }), false, JSON.stringify(patch));
  }
  assert.equal(choose({ ...chosen.data, looking_at: { ...pos, block: 'minecraft:dirt' },
    region: { min: pos, max: { ...pos, x: 2 } } }), true);
  assert.equal(choose({ ...chosen.data, region: { min: pos } }), false);
  const heard = eventSchema('mc.heard').properties.data.properties;
  const menu = eventSchema('menu.chosen').properties.data.properties;
  for (const field of ['player', 'data_class', 'owner_pos', 'looking_at', 'region']) {
    assert.deepEqual(menu[field], heard[field], `${field} uses the mc.heard shape`);
  }
});

test('menu.open done evidence counts only job slots and cannot leak menu contents', () => {
  const result = (evidence) => ({ status: 'done', code: 'menu_opened', note: '', evidence });
  for (const slots of [0, 1, 26]) {
    assert.equal(validateResult('menu.open', result({ slots })).ok, true);
    assert.equal(validateResult(undefined, result({ slots })).ok, true);
  }
  for (const slots of [-1, 27, 1.5, '1', null]) assert.equal(validateResult('menu.open', result({ slots })).ok, false);
  for (const evidence of [{}, { slots: 1, title: 'private' }, { slots: 1, items: [item] },
    { slots: 1, params: {} }, { slots: 1, shown: 'private' }]) {
    assert.equal(validateResult('menu.open', result(evidence)).ok, false);
  }
  assert.equal(validateResult('menu.open', { ...result({ slots: 1 }), code: 'shown' }).ok, false);
  assert.equal(validateResult('menu.open', { status: 'rejected', code: 'moderation_dropped', note: '', evidence: {} }).ok, true);
});

test('body capabilities can advertise menu.open through the generic operation-name schema', () => {
  const ex = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url)));
  ex.message.params.data.capabilities.ops.push('menu.open');
  assert.equal(validateEvent('body.appeared', ex.message.params).ok, true);
});
