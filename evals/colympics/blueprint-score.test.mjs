import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreBlueprint, BLUEPRINT_VERSION } from './blueprint-score.mjs';

function sample(level = 2) {
  const fixture = { id: 'blueprint-1', actorId: 'pip', worldId: 'arena', dimension: 'minecraft:overworld',
    connectionId: 'connection-1', runId: 'run-1', courseId: 'course-1', level,
    origin: { x: 3, y: 96, z: 1 }, region: { width: 3, height: level, depth: 1 },
    orientation: 'original', startTick: 100, deadlineTick: 12100, plan: [] };
  const colors = ['red', 'blue', 'lime', 'yellow'];
  const initial = [], final = [];
  for (let index = 0; index < 3 * level; index++) {
    const gap = level >= 2 && index === 1;
    const color = index % Math.min(4, level + 1);
    if (!gap) fixture.plan.push({ index, color });
    const c = { x: 3 + index % 3, y: 96 + Math.floor(index / 3), z: 1, state: {} };
    initial.push({ ...c, block: gap ? 'minecraft:air' : 'minecraft:white_stained_glass' });
    final.push({ ...c, block: gap ? 'minecraft:air' : `minecraft:${colors[color]}_wool` });
  }
  const observation = (phase, cells, tick) => ({ phase, fixtureId: fixture.id,
    ...Object.fromEntries(['actorId', 'worldId', 'dimension', 'connectionId', 'runId', 'courseId'].map(k => [k, fixture[k]])),
    origin: structuredClone(fixture.origin), region: structuredClone(fixture.region), tick,
    evidenceId: `read-${phase}`, source: 'trusted-world-observer/v1', complete: true, cells });
  return { version: BLUEPRINT_VERSION, fixture,
    observations: [observation('initial', initial, 100), observation('final', final, 200)] };
}
const invalid = change => {
  const s = sample(); change(s);
  assert.throws(() => scoreBlueprint(s), { name: 'TypeError', message: 'blueprint-score: invalid input' });
};

test('all original levels complete exactly without mutating input; cell and plan order irrelevant', () => {
  for (const level of [1, 2, 3]) {
    const s = sample(level), before = structuredClone(s);
    const r = scoreBlueprint(s);
    assert.equal(r.status, 'pass'); assert.equal(r.completed, true);
    assert.equal(r.finalCorrect, 3 * level); assert.equal(r.proof, 'offline');
    assert.equal(r.physicalExecution, 'unverified'); assert.deepEqual(s, before);
    s.fixture.plan.reverse(); s.observations.forEach(o => o.cells.reverse());
    assert.deepEqual(scoreBlueprint(s), r);
  }
});

test('missing placed block, wrong material/color, swapped cells, extra block in air gap and wrong state fail', () => {
  for (const change of [s => { s.observations[1].cells[0].block = 'minecraft:air'; },
    s => { s.observations[1].cells[0].block = 'minecraft:red_concrete'; },
    s => { s.observations[1].cells[0].block = 'minecraft:yellow_wool'; },
    s => { [s.observations[1].cells[0].block, s.observations[1].cells[2].block] =
      [s.observations[1].cells[2].block, s.observations[1].cells[0].block]; },
    s => { s.observations[1].cells[1].block = 'minecraft:stone'; },
    s => { s.observations[1].cells[0].state = { facing: 'north' }; }]) {
    const s = sample(); change(s);
    assert.equal(scoreBlueprint(s).status, 'failure'); assert.equal(scoreBlueprint(s).completed, false);
  }
});

test('idle glass baseline is failure; prebuilt/foreign initial world is unknown, never progress', () => {
  const s = sample(); s.observations[1].cells = structuredClone(s.observations[0].cells);
  assert.equal(scoreBlueprint(s).status, 'failure');
  for (const change of [s => { s.observations[0].cells = structuredClone(s.observations[1].cells); },
    s => { s.observations[0].cells[0].block = 'minecraft:air'; },
    s => { s.observations[0].cells[0].state = { waterlogged: 'false' }; }]) {
    const s = sample(); change(s); assert.equal(scoreBlueprint(s).status, 'unknown');
  }
});

test('missing scans/cells, partial flags and missing plan remain unknown, never inferred air', () => {
  for (const change of [s => { s.observations = []; }, s => s.observations.pop(),
    s => s.observations[0].cells.pop(), s => s.observations[1].cells.pop(),
    s => { s.observations[1].cells = []; }, s => { s.observations[1].complete = false; },
    s => s.fixture.plan.pop()]) {
    const s = sample(); change(s); const r = scoreBlueprint(s);
    assert.equal(r.status, 'unknown'); assert.equal(r.completed, false); assert.equal(r.finalCorrect, null);
  }
});

test('missing plan never bypasses malformed evidence rejection', () => {
  for (const change of [s => { s.observations = null; },
    s => { s.observations = new Array(3); },
    s => { s.observations[1].tick = NaN; },
    s => { s.observations[1].evidenceId = s.observations[0].evidenceId; },
    s => s.observations.reverse(),
    s => { s.observations[1].cells[1] = { ...s.observations[1].cells[0] }; },
    s => { s.observations[1].worldId = 'foreign'; }]) {
    invalid(s => { s.fixture.plan.pop(); change(s); });
  }
  const s = sample(); s.fixture.plan.pop();
  assert.equal(scoreBlueprint(s).status, 'unknown');
});

test('unsupported contracts, rotations, translated layouts and dimensions never get invented parity', () => {
  for (const change of [s => { s.version = 'future/v2'; }, s => { s.fixture.orientation = 'rotated90'; },
    s => { s.fixture.origin.x++; }, s => { s.fixture.region.height = 1; }]) {
    const s = sample(); change(s); assert.equal(scoreBlueprint(s).status, 'unsupported');
  }
});

test('foreign actor/world/connection/course/run, origin, region and untrusted source rejected on either scan', () => {
  for (const phase of [0, 1]) {
    for (const k of ['actorId', 'worldId', 'dimension', 'connectionId', 'runId', 'courseId', 'fixtureId', 'source'])
      invalid(s => { s.observations[phase][k] = 'foreign'; });
    invalid(s => { s.observations[phase].origin.x++; });
    invalid(s => { s.observations[phase].region.width--; });
  }
});

test('stale, reversed, equal, late and duplicate evidence rejected without sorting or filtering', () => {
  for (const [phase, tick] of [[0, 99], [0, 101], [1, 99], [1, 100], [1, 12101], [1, NaN], [1, Infinity]])
    invalid(s => { s.observations[phase].tick = tick; });
  invalid(s => s.observations.reverse());
  invalid(s => { s.observations[1].evidenceId = s.observations[0].evidenceId; });
  invalid(s => { s.observations[1].phase = 'initial'; });
  invalid(s => s.observations.push(structuredClone(s.observations[1])));
  const s = sample(); s.observations[1].tick = s.fixture.deadlineTick;
  assert.equal(scoreBlueprint(s).completed, true);
});

test('duplicate/conflicting/outside/nonfinite cells and plan entries rejected', () => {
  for (const phase of [0, 1]) {
    invalid(s => s.observations[phase].cells.push({ ...s.observations[phase].cells[0] }));
    invalid(s => { s.observations[phase].cells[1] = { ...s.observations[phase].cells[0], block: 'minecraft:stone' }; });
    for (const [k, v] of [['x', 2], ['y', 99], ['z', 2], ['x', 3.5], ['y', Infinity], ['z', NaN]])
      invalid(s => { s.observations[phase].cells[0][k] = v; });
  }
  invalid(s => s.fixture.plan.push({ ...s.fixture.plan[0] }));
  invalid(s => { s.fixture.plan[0].index = 1; }); // skipped gap
  invalid(s => { s.fixture.plan[0].color = 3; }); // unavailable level-2 color
  invalid(s => { s.fixture.plan[0].color = NaN; });
});

test('caps precede allocation; sparse arrays, properties, getters and malformed schemas rejected', () => {
  for (const change of [s => { s.fixture.region.width = 1000000000; },
    s => { s.fixture.region = { width: 3, height: 3, depth: 3 }; },
    s => { s.fixture.level = 1000000000; }, s => { s.fixture.deadlineTick = 12101; },
    s => { s.fixture.plan = new Array(5); }, s => { s.observations = new Array(2); },
    s => { s.observations[1].cells = new Array(6); },
    s => { s.observations[1].cells = new Array(100000); },
    s => { s.observations[1].cells.extra = true; },
    s => { s.observations[1].cells[0].block = null; },
    s => { s.observations[1].cells[0].state = { bad: true }; },
    s => { s.fixture.actorId = 'x'.repeat(129); }, s => { s.extra = true; },
    s => { delete s.fixture.connectionId; },
    s => { Object.defineProperty(s.fixture, 'level', { get() { throw new Error('getter ran'); } }); }]) invalid(change);
});
