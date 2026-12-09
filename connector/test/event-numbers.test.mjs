import test from 'node:test';
import assert from 'node:assert/strict';
import { unpackEvent } from '../runtime/event-numbers.mjs';
const tag = value => ({ __craftmax_decimal_v1__: value });
const decimal = (mantissa = [0, 0, 195], exp = -1) => tag({ mantissa, exp });

test('decimal parsing is exact and never multiplies binary approximations', () => {
  assert.equal(unpackEvent(decimal()), 19.5);
  assert.equal(unpackEvent(decimal([0, 19333333, 333333332], -15)), 19.333333333333332);
  assert.equal(unpackEvent(decimal([0, 0, 1], -1)), 0.1);
  assert.equal(unpackEvent(decimal([0, 0, 5], -324)), 5e-324);
  assert.equal(unpackEvent(20), 20);
});

test('malformed or ambiguous markers fail closed', () => {
  for (const value of [tag(null), tag({}), { ...decimal(), extra: true },
    tag({ mantissa: [false, 0, 195], exp: -1 }), decimal([0, -1, 5]),
    decimal([0, 0, 1e9]), decimal([0, 1e8, 1]), decimal([0, 0, 0]),
    decimal([0, 0, 195], -325), decimal([0, 0, 195], 1), decimal([0, 0, 195], 1.5),
    tag({ object: [['x', 1]] }), tag({ object: [['__craftmax_decimal_v1__', 1], ['__craftmax_decimal_v1__', 2]] }),
    tag({ object: [[2, 1]] }), tag({ object: {} }), 0.1, 2**53, Infinity, undefined]) {
    assert.throws(() => unpackEvent(value));
  }
});

test('decoder refuses over-deep trees', () => {
  let value = 20;
  for (let i = 0; i < 65; i++) value = [value];
  assert.throws(() => unpackEvent(value));
});
