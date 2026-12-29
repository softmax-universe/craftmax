import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeCargo, SOURCE_REVISION, MAX_FRAMES } from './cargo-score.mjs';

const clone = structuredClone;
// Fixture builder specifies expected post-tap state, not a second replay engine.
function capture(level = 1, count = 1) {
  const trusted = { schema: 'cargo-capture/v1', sourceRevision: SOURCE_REVISION,
    sourceId: 'server', worldId: 'world', courseId: 'match-level', connectionId: 'observer',
    level, complete: true, lastSeq: 0, lastAge: 0,
    actors: Array.from({ length: count }, (_, i) => ({ actorId: `p${i}`, connectionId: `c${i}` })) };
  const floor = [{ x: 4 + level, y: 95, z: 2, material: 'GOLD_BLOCK' }];
  if (level >= 2) floor.push({ x: 1, y: 95, z: 0, material: 'EMERALD_BLOCK' });
  if (level === 3) floor.push({ x: 4, y: 95, z: 1, material: 'BLUE_ICE' });
  const base = { sourceId: 'server', worldId: 'world', courseId: 'match-level', connectionId: 'observer', level, floor };
  const players = trusted.actors.map(a => ({ ...a, x: 0, z: 0 }));
  const evidence = { frames: [{ ...base, seq: 0, age: 0, players: clone(players),
    crate: { x: 3, y: 96, z: 1, material: 'BARREL' }, moves: 9 + 2 * level, tap: null }] };
  function tap(actor, px, pz, nx, nz, spent = true, gap = 1, others = {}) {
    const prev = evidence.frames.at(-1);
    players[actor].x = px; players[actor].z = pz;
    for (const [id, pos] of Object.entries(others)) Object.assign(players[Number(id)], pos);
    evidence.frames.push({ ...base, seq: prev.seq + 1, age: prev.age + gap, players: clone(players),
      tap: { ...trusted.actors[actor], x: prev.crate.x, y: 96, z: prev.crate.z },
      crate: { x: nx, y: 96, z: nz, material: 'BARREL' }, moves: prev.moves - Number(spent) });
    trusted.lastSeq++; trusted.lastAge += gap;
    return api;
  }
  const api = { evidence, trusted, tap, grade() { return gradeCargo(this.evidence, this.trusted); } };
  return api;
}
function solved() { return capture().tap(0, 2, 1, 4, 1).tap(0, 3, 1, 5, 1).tap(0, 5, 0, 5, 2); }
function status(c, expected) { assert.equal(c.grade().status, expected, JSON.stringify(c.grade())); }

test('source level1 solve, spare moves and initial idle', () => {
  assert.deepEqual(solved().grade(), { status: 'success', solved: true, reason: 'crate reached gold', pushes: 3, moves: 8 });
  status(capture(), 'incomplete');
});
test('completion prose and inventory/receipt claims cannot solve', () => {
  const c = capture(); c.evidence.completed = true; c.evidence.receipt = 'Cargo delivered';
  status(c, 'incomplete'); c.evidence.frames[0].crate = { x: 5, y: 96, z: 2, material: 'BARREL' };
  status(c, 'invalid');
});
test('wrong target, forged final target, budget and material rejected', () => {
  status(capture().tap(0, 2, 1, 4, 1).tap(0, 4, 0, 4, 2), 'incomplete');
  for (const mutate of [c => c.evidence.frames.at(-1).crate.x = 6,
    c => c.evidence.frames.at(-1).moves = 7, c => c.evidence.frames.at(-1).crate.material = 'CHEST']) {
    const c = solved(); mutate(c); status(c, 'invalid');
  }
});
test('nonadjacent, diagonal, wrong tap Y and out-of-bounds attempts are no-ops', () => {
  status(capture().tap(0, 0, 1, 3, 1, false), 'incomplete');
  status(capture().tap(0, 2, 0, 3, 1, false), 'incomplete');
  const y = capture().tap(0, 2, 1, 3, 1, false); y.evidence.frames[1].tap.y = 97; status(y, 'incomplete');
  const edge = capture().tap(0, 4, 1, 2, 1).tap(0, 3, 1, 1, 1).tap(0, 2, 1, 1, 1, false);
  status(edge, 'incomplete');
  status(capture().tap(0, 0, 1, 4, 1), 'invalid');
});
test('budget exhaustion and solving exactly on last move (goal checked first)', () => {
  const fail = capture();
  for (let i = 0; i < 11; i++) fail.tap(0, i % 2 ? 5 : 2, 1, i % 2 ? 3 : 4, 1);
  status(fail, 'failed');
  const win = capture();
  for (let i = 0; i < 8; i++) win.tap(0, i % 2 ? 5 : 2, 1, i % 2 ? 3 : 4, 1);
  win.tap(0, 2, 1, 4, 1).tap(0, 3, 1, 5, 1).tap(0, 5, 0, 5, 2);
  status(win, 'success'); assert.equal(win.grade().moves, 0);
  fail.tap(0, 3, 1, 5, 1); status(fail, 'invalid');
});
test('heavy pushes require distinct actors same direction within inclusive 20 ticks', () => {
  const c = capture(2, 2).tap(0, 2, 1, 3, 1, false).tap(1, 2, 1, 4, 1, true, 20);
  assert.equal(c.grade().pushes, 1); status(c, 'incomplete');
  for (const [actor, px, pz, gap] of [[0, 2, 1, 1], [1, 2, 1, 21], [1, 3, 0, 1]]) {
    const c = capture(2, 2).tap(0, 2, 1, 3, 1, false).tap(actor, px, pz, 3, 1, false, gap);
    status(c, 'incomplete'); assert.equal(c.grade().pushes, 0);
    c.evidence.frames[2].crate.x = 4; status(c, 'invalid');
  }
});
test('level2 full synchronized solve and solo level2 bypass', () => {
  const team = capture(2, 2);
  for (const [px,pz,nx,nz] of [[2,1,4,1],[3,1,5,1],[4,1,6,1],[6,0,6,2]]) {
    const prev = team.evidence.frames.at(-1).crate;
    team.tap(0,px,pz,prev.x,prev.z,false).tap(1,px,pz,nx,nz);
  }
  status(team, 'success');
  status(capture(2).tap(0,2,1,4,1).tap(0,3,1,5,1).tap(0,4,1,6,1).tap(0,6,0,6,2), 'success');
});
test('level3 ice slides once; goal column needs other gate holder but no heavy pair', () => {
  const c = capture(3, 2).tap(0,2,1,3,1,false).tap(1,2,1,5,1)
    .tap(0,4,1,5,1,false).tap(1,4,1,6,1)
    .tap(1,5,1,6,1,false) // no gate: no push
    .tap(1,5,1,7,1,true,1,{0:{x:1,z:0}})
    .tap(1,7,0,7,2,true,1,{0:{x:1,z:0}});
  status(c, 'success'); assert.equal(c.grade().pushes, 4);
  status(capture(3).tap(0,2,1,5,1).tap(0,4,1,6,1).tap(0,5,1,7,1).tap(0,7,0,7,2), 'success');
});
test('ice from north slides two cells and from east slides west as source', () => {
  const north = capture(3).tap(0,3,0,3,2).tap(0,2,2,4,2).tap(0,4,3,4,0);
  status(north, 'incomplete');
  const west = capture(3).tap(0,2,1,5,1).tap(0,6,1,3,1);
  status(west, 'incomplete');
});
test('foreign actor/world/connection/course, duplicates and nonfinite coordinates rejected', () => {
  const mutations = [c => c.evidence.frames[1].tap.actorId = 'outsider',
    c => c.evidence.frames[1].tap.connectionId = 'other',
    c => c.evidence.frames[1].players.push(c.evidence.frames[1].players[0]),
    c => c.trusted.actors.push(c.trusted.actors[0]),
    c => c.evidence.frames[1].players[0].x = Infinity,
    c => c.evidence.frames[1].crate.z = NaN,
    c => c.evidence.frames[1].age = 0.5,
    ...['worldId','connectionId','courseId','sourceId','level'].map(k => c => c.evidence.frames[1][k] = 'foreign')];
  for (const mutate of mutations) {
    const c = solved(); mutate(c); assert.notEqual(c.grade().status, 'success');
  }
});
test('missing, stale, partial, conflicting and unordered evidence never succeeds', () => {
  const mutations = [c => delete c.trusted, c => delete c.evidence.frames[0],
    c => c.evidence.frames.shift(), c => c.evidence.frames.pop(),
    c => delete c.evidence.frames[1].players, c => delete c.evidence.frames[1].tap,
    c => c.trusted.complete = false, c => c.evidence.frames[2].seq = 1,
    c => c.evidence.frames[2].age = 0, c => c.trusted.lastAge++,
    c => c.evidence.frames[1].crate.x = 5, c => c.evidence.frames[1].moves++,
    c => c.trusted.sourceRevision = 'other', c => delete c.evidence.frames[0].floor,
    c => c.evidence.frames[0].floor[0].material = 'STONE_BRICKS'];
  for (const mutate of mutations) { const c = solved(); mutate(c); assert.notEqual(c.grade().status,'success'); }
});
test('caps, unsupported levels and changing active rosters', () => {
  const c = capture(); c.evidence.frames = Array(MAX_FRAMES + 1).fill(c.evidence.frames[0]); status(c,'invalid');
  const level = solved(); level.trusted.level = 4; status(level,'unsupported');
  const roster = capture(2,2); roster.evidence.frames[0].players.pop(); status(roster,'unsupported');
  assert.equal(gradeCargo().status,'unknown');
});
