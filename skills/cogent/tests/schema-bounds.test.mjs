import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validate, validateContract } from '../schema.mjs';

for (const [keyword, accepted, rejected] of [
  ['exclusiveMinimum', [0.001, 1], [-1, 0, -0]],
  ['exclusiveMaximum', [-1, -0.001], [0, -0, 1]],
]) {
  test(`${keyword} enforces a strict numeric boundary including zero`, () => {
    const schema = { type: 'number', [keyword]: 0 };
    for (const value of accepted) assert.equal(validate(value, schema), value);
    for (const value of rejected) assert.throws(() => validate(value, schema), /number out of range/);
  });

  test(`${keyword} without type applies only to numbers`, () => {
    const schema = { [keyword]: 0 };
    for (const value of ['0', null, false, [], {}]) assert.equal(validate(value, schema), value);
    assert.throws(() => validate(0, schema), /number out of range/);
  });

  test(`${keyword} requires a finite numeric schema bound in every branch`, () => {
    for (const bound of [true, false, null, '0', NaN, Infinity, -Infinity]) {
      const invalid = { [keyword]: bound };
      for (const schema of [invalid, { not: invalid }, { anyOf: [true, invalid] }]) {
        assert.throws(() => validate(1, schema), new RegExp(`invalid ${keyword}`));
      }
    }
  });
}

test('inclusive and exclusive numeric bounds are all enforced together', () => {
  for (const schema of [
    { minimum: -2, exclusiveMinimum: -1, maximum: 2, exclusiveMaximum: 1 },
    { minimum: -1, exclusiveMinimum: -2, maximum: 1, exclusiveMaximum: 2 },
    { minimum: -1, exclusiveMinimum: -1, maximum: 1, exclusiveMaximum: 1 },
  ]) {
    assert.equal(validate(0, schema), 0);
    for (const value of [-2, 2]) assert.throws(() => validate(value, schema), /number out of range/);
  }
  const inclusive = { minimum: -1, exclusiveMinimum: -2, maximum: 1, exclusiveMaximum: 2 };
  const exclusive = { minimum: -2, exclusiveMinimum: -1, maximum: 2, exclusiveMaximum: 1 };
  for (const value of [-1, 1]) {
    assert.equal(validate(value, inclusive), value);
    assert.throws(() => validate(value, exclusive), /number out of range/);
  }
  assert.throws(() => validate(1, { minimum: 1, exclusiveMaximum: 1 }), /number out of range/);
});

test('exclusive numeric bounds work through references and composition', () => {
  const schema = {
    $defs: { positive: { exclusiveMinimum: 0 } },
    type: 'number',
    allOf: [{ $ref: '#/$defs/positive' }, { exclusiveMaximum: 1 }],
  };
  assert.equal(validate(0.5, schema), 0.5);
  for (const value of [0, 1]) assert.throws(() => validate(value, schema), /number out of range/);
  assert.equal(validate(0, { not: { exclusiveMinimum: 0 } }), 0);
  assert.throws(() => validate(1, { not: { exclusiveMinimum: 0 } }), /forbidden value/);
});

const fixture = file => JSON.parse(readFileSync(new URL(`../../../spec/v0.1/examples/${file}`, import.meta.url), 'utf8')).message.params;

test('canonical mc.heard owner snapshot fixture validates through external references', () => {
  const value = fixture('valid/event.mc.heard.owner-snapshot.json');
  assert.equal(validateContract(value, 'events/mc.heard.json'), value);
});

test('canonical owner snapshot yaw is [-180, 180), while pitch endpoints remain inclusive', () => {
  for (const yaw of [-180, -179.999, 0, 179.999]) {
    for (const pitch of [-90, 90]) {
      const value = fixture('valid/event.mc.heard.owner-snapshot.json');
      Object.assign(value.data.owner_snapshot, { yaw, pitch });
      assert.equal(validateContract(value, 'events/mc.heard.json'), value);
    }
  }
  for (const yaw of [-180.001, 180, 180.001]) {
    const value = fixture('valid/event.mc.heard.owner-snapshot.json');
    value.data.owner_snapshot.yaw = yaw;
    assert.throws(() => validateContract(value, 'events/mc.heard.json'), /\$\.data\.owner_snapshot\.yaw: number out of range/);
  }
  const invalid = fixture('invalid/event.mc.heard.owner-snapshot-yaw.json');
  assert.throws(() => validateContract(invalid, 'events/mc.heard.json'), /\$\.data\.owner_snapshot\.yaw: number out of range/);
});
