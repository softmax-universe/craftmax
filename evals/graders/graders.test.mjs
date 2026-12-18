import test from 'node:test';
import assert from 'node:assert/strict';
import {countPickups, requireCraft, samePosition, gradeStoneTrial, gradeRevisions} from './index.mjs';
const b = {actor: 'h_a', connection: 'conn-1', policyRevision: 'rev-1'};
const position = {world: 'world-1', x: 1, y: 64, z: 2};
const event = (type, rest = {}) => ({...b, type, ...rest});
const trial = () => [event('pickup', {item: 'minecraft:cobblestone', count: 11, source: 'natural_stone'}),
  event('place', {block: 'minecraft:crafting_table', position}),
  event('craft', {ownTable: true, item: 'minecraft:stone_pickaxe', count: 1, position}),
  event('craft', {ownTable: true, item: 'minecraft:furnace', count: 1, position})];
test('stone trial counts trusted production, not /give or second-player stock', () => {
  assert.equal(gradeStoneTrial(trial()).passed, true);
  for (const source of ['give', 'player_drop', 'unknown']) {
    const events = trial(); events[0].source = source;
    assert.equal(gradeStoneTrial(events).passed, false);
  }
  const events = trial(); events[0].actor = 'h_other';
  assert.equal(gradeStoneTrial(events).passed, false);
  assert.equal(countPickups(events), 0);
});
test('craft requires earlier same-binding own table in the same world', () => {
  assert.equal(requireCraft(trial(), 'minecraft:furnace'), true);
  const replaced = trial(); replaced[3].ownTable = false;
  assert.equal(requireCraft(replaced, 'minecraft:furnace'), false);
  for (const field of ['actor', 'connection', 'policyRevision']) {
    const events = trial(); events[1][field] = 'foreign';
    assert.equal(requireCraft(events, 'minecraft:furnace'), false);
  }
  assert.equal(requireCraft(trial().filter(e => e.type !== 'place'), 'minecraft:furnace'), false);
  const events = trial(); events[1].position = {...position, world: 'other'};
  assert.equal(requireCraft(events, 'minecraft:furnace'), false);
  assert.equal(samePosition(position, {...position, x: 2}), false);
  assert.equal(samePosition({}, {}), false);
});
test('removed/replaced tables and craft-before-placement fail', () => {
  const events = trial(); events.splice(2, 0, event('break', {position}));
  assert.equal(requireCraft(events, 'minecraft:furnace'), false);
  assert.equal(requireCraft(trial().reverse(), 'minecraft:furnace'), false);
});
test('policy swap reports distinct grades without borrowing earlier credit', () => {
  const second = trial().map(e => ({...e, policyRevision: 'rev-2'})); second[0].count = 3;
  const grades = gradeRevisions([...trial(), ...second]);
  assert.deepEqual(grades.map(g => [g.policyRevision, g.passed, g.pickups]), [['rev-1', true, 11], ['rev-2', false, 3]]);
  assert.equal(gradeStoneTrial([...trial(), ...second]).passed, false);
  assert.equal(gradeRevisions([...trial(), ...trial().map(e => ({...e, connection: 'conn-2'}))]).length, 2);
});
test('missing binding and malformed quantities fail closed', () => {
  for (const field of ['actor', 'connection', 'policyRevision']) {
    const events = trial(); delete events[0][field];
    assert.equal(gradeStoneTrial(events).passed, false);
    assert.throws(() => gradeRevisions(events), /unbound/);
  }
  for (const count of [-1, 1.5, NaN, Infinity, '11']) {
    const events = trial(); events[0].count = count;
    assert.equal(countPickups(events), 0);
  }
});
