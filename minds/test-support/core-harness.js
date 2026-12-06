import assert from 'node:assert/strict';
import { step, initialMemory } from '../core/index.js';

export const body = 'helper-pure';
export const start = (id = 'move-1', overrides = {}) => ({ kind: 'job.start', body, payload: {
  id, kind: 'move-block', params: { from: { x: 1, y: 64, z: 1 }, to: { x: 4, y: 64, z: 1 }, block: 'minecraft:stone' }, ...overrides,
} });
export function freeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
export function twice(event, memory) {
  const before = JSON.stringify({ event, memory });
  const a = step(freeze(event), freeze(memory));
  const b = step(event, memory);
  assert.deepEqual(a, b, 'step must replay identically');
  assert.equal(JSON.stringify({ event, memory }), before, 'step mutated an input');
  assert.equal(a instanceof Promise, false);
  assert.doesNotThrow(() => JSON.stringify(a));
  return a;
}
export function done(flight) {
  const { action, expected: p } = flight;
  return { kind: 'mc.result', body, correlation_id: action.correlation_id, payload: {
    status: p.status, code: p.code, note: 'recorded fixture result', evidence:
      p.goal ? { pos: structuredClone(p.goal) } : p.changed ? { changed: structuredClone(p.changed) } : {},
  } };
}
export function atPlacement() {
  let out = twice(start(), initialMemory(body));
  for (let i = 0; i < 3; i++) out = twice(done(out.memory.inFlight), out.memory);
  assert.equal(out.memory.inFlight.action.kind, 'mc.place');
  return out;
}
export function blocked() {
  const out = atPlacement();
  const event = { kind: 'mc.result', body, correlation_id: out.memory.inFlight.action.correlation_id,
    payload: { status: 'rejected', code: 'occupied', note: 'placement blocked', evidence: {} } };
  return twice(event, out.memory);
}
