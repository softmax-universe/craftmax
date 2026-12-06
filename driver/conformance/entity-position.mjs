import assert from 'node:assert/strict';

// RCON SNBT doubles can use signed scientific exponents (including E-4 near zero).
export function entityPosition(text) {
  const number = '-?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[Ee][+-]?\\d+)?';
  const match = text.match(new RegExp(`\\[(${number})d, (${number})d, (${number})d\\]`));
  assert.ok(match, text);
  return {x: Number(match[1]), y: Number(match[2]), z: Number(match[3])};
}
