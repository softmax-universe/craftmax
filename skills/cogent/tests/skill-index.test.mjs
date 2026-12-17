import test from 'node:test';
import assert from 'node:assert/strict';
import { skillIndex, retrieveSkills } from '../skill-index.mjs';
import { skills } from '../library.mjs';
import { ALL_OPERATIONS } from '../adapter.mjs';
import { createLLMProvider, synthesizeSkill } from '../synthesizer.mjs';
import { advertisedOperations, advertisedReadOperations, skillAvailability } from '../capabilities.mjs';
import { SurvivalAide, fullConfig } from './survival-fixture.mjs';
import { FixtureAide, config } from './fixture.mjs';

test('production synthesis distinguishes container read sensors from action mappings', async () => {
  for (const sensor of [false, true]) for (const actuator of [false, true]) {
    const io = new FixtureAide();
    const cfg = { ...config, operations: { ...config.operations, ...(actuator ? { 'mc.view_container': 'fixture_view_container' } : {}) } };
    if (!sensor) io.reg.apps[0].sensors = io.reg.apps[0].sensors.filter(s => s.name !== config.container);
    if (actuator) io.reg.apps[0].actuators.push({ name: 'fixture_view_container', args: { type: 'object' } });
    let input;
    await synthesizeSkill({ request: { text: 'haul sort chest source destination items category' },
      advertisedOps: advertisedOperations(io.reg, cfg), advertisedReads: advertisedReadOperations(io.reg, cfg), maxAttempts: 1,
      provider: async value => { input = value; throw new Error('stop'); } });
    assert.equal(input.relevantSkills.some(e => e.id === 'haul'), sensor);
    assert.equal(input.relevantSkills.some(e => e.id === 'sort-chests'), actuator);
  }
});

test('production retrieval never recommends descent strategies unrepresentable by canonical capabilities', async () => {
  const io = new SurvivalAide();
  const advertisedOps = advertisedOperations(io.reg, fullConfig);
  assert.ok(advertisedOps.includes('mc.explore'));
  let input;
  await synthesizeSkill({ request: { text: 'mine down safely descend delve diamond pickaxe iron' }, advertisedOps, maxAttempts: 1,
    provider: async value => { input = value; throw new Error('stop before generation'); } });
  for (const id of ['mine-down-safely', 'delve']) {
    assert.equal(skillAvailability(id, { registry: io.reg, config: fullConfig }).supported, false);
    assert.equal(input.relevantSkills.some(entry => entry.id === id), false, `recommended incompatible ${id}`);
    assert.ok(skillIndex().some(entry => entry.id === id), 'incompatible strategies remain indexed');
  }
  assert.equal(skillAvailability('mine-iron', { registry: io.reg, config: fullConfig }).supported, true);
  assert.ok(input.relevantSkills.some(entry => entry.id === 'mine-iron'), 'retain compatible mixed strategies');
});

test('every shipped skill has one-line indexed metadata and capability requirements', () => {
  const entries = skillIndex();
  assert.deepEqual(entries.map(e => e.id), Object.keys(skills).sort());
  assert.equal(entries.length, 26);
  const sorting = retrieveSkills('sort category destination chests', { advertisedOps: ['mc.goto', 'mc.view_container', 'mc.take', 'mc.store'] });
  assert.equal(sorting[0].id, 'sort-chests');
  assert.deepEqual(sorting[0].requiredOps, ['mc.goto', 'mc.store', 'mc.take', 'mc.view_container']);
  assert.equal(retrieveSkills('sort chests', { advertisedOps: ['mc.goto', 'mc.take', 'mc.store'] }).some(e => e.id === 'sort-chests'), false);
  for (const entry of entries) {
    assert.ok(entry.description.length > 10);
    assert.ok(!entry.description.includes('\n'));
    assert.ok(entry.requiredOps.every(op => op.startsWith('mc.')));
    if (entry.id === 'mark-worksite') assert.deepEqual(entry.requiredOps, []);
    else assert.ok(entry.requiredOps.length);
  }
});

test('retrieval ranks relevant skills, filters body capabilities, caps and orders deterministically', () => {
  const options = { advertisedOps: [...ALL_OPERATIONS, 'mc.view_container'], advertisedReads: ['mc.view_container'], limit: 2 };
  const result = retrieveSkills('haul item count from source chest to destination chest', options);
  assert.equal(result[0].id, 'haul');
  assert.ok(result.length <= 2);
  assert.deepEqual(result, retrieveSkills('haul item count from source chest to destination chest', options));
  assert.deepEqual(retrieveSkills('haul chest', { advertisedOps: [] }), []);
  assert.ok(!retrieveSkills('haul chest', { advertisedOps: ['mc.goto', 'mc.store'] }).some(e => e.id === 'haul'));
  assert.deepEqual(retrieveSkills('qzxv', options), []);
  assert.deepEqual(retrieveSkills('', options), []);
  assert.throws(() => retrieveSkills('haul', { limit: 100 }));
  assert.throws(() => retrieveSkills('x'.repeat(4097)));
});

test('parameter-sensitive requirements filter variants rather than granting unavailable acts', () => {
  assert.equal(retrieveSkills('cook meat food', { advertisedOps: ['mc.harvest'], paramsBySkill: { 'get-food': { how: 'cook' } } }).some(e => e.id === 'get-food'), false);
  assert.equal(retrieveSkills('cook meat food', { advertisedOps: ['mc.smelt'], paramsBySkill: { 'get-food': { how: 'cook' } } })[0].id, 'get-food');
});

test('production synthesis retrieves only capability-compatible food variants', async () => {
  for (const [op, how, description] of [['mc.harvest', 'harvest', 'Harvest crops for food.'], ['mc.smelt', 'cook', 'Cook meat for food.'], ['mc.till_sow', 'sow', 'Sow seeds to grow food crops.']]) {
    let input;
    await synthesizeSkill({ request: { text: 'harvest cook sow food' }, advertisedOps: [op], maxAttempts: 1,
      provider: async value => { input = value; throw new Error('stop'); } });
    const entry = input.relevantSkills.find(e => e.id === 'get-food');
    assert.deepEqual(entry.requiredOps, [op]);
    assert.deepEqual(entry.params, { how });
    assert.equal(entry.description, description);
    assert.equal(input.relevantSkills.filter(e => e.id === 'get-food').length, 1);
  }
});

test('fetch, stop and survival sensor requirements are indexed separately', () => {
  const fetch = retrieveSkills('fetch items chest', { advertisedOps: ['mc.goto', 'mc.take'] }).find(e => e.id === 'scout-stash');
  assert.deepEqual(fetch.params, { mode: 'fetch' });
  assert.deepEqual(fetch.requiredOps, ['mc.goto', 'mc.take']);
  const stop = retrieveSkills('stop following', { advertisedOps: ['mc.stop'] }).find(e => e.id === 'follow-friend');
  assert.deepEqual(stop.params, { stop: true });
  assert.equal(retrieveSkills('eat hungry', { advertisedOps: ['mc.eat'] }).some(e => e.id === 'eat-when-hungry'), false);
  assert.equal(retrieveSkills('eat hungry', { advertisedOps: ['mc.eat', 'mc.survival'] }).some(e => e.id === 'eat-when-hungry'), true);
});

test('new library snapshots index synthesized descriptions without exposing executable code', () => {
  const library = { custom: { description: 'Collect purple crystals.', requiredOps: ['mc.collect'], policy: () => ({ done: true }) } };
  const result = retrieveSkills('purple crystals', { library, advertisedOps: ['mc.collect'] });
  assert.equal(result[0].id, 'custom');
  assert.equal(JSON.stringify(result).includes('policy'), false);
  assert.deepEqual(retrieveSkills('purple crystals', { library: {}, advertisedOps: ['mc.collect'] }), []);
});

test('production model provider receives only selected metadata, not the library', async () => {
  let captured;
  const provider = createLLMProvider({ generate: async input => { captured = input; return 'source'; } });
  const relevantSkills = retrieveSkills('gather wood logs', { advertisedOps: ['mc.collect', 'mc.goto'], limit: 1 });
  assert.equal(await provider({ request: { text: 'gather wood logs' }, advertisedOps: ['mc.collect', 'mc.goto'], attempt: 1, feedback: [], relevantSkills }), 'source');
  const prompt = JSON.parse(captured.messages[1].content);
  assert.deepEqual(prompt.relevantSkills, relevantSkills);
  assert.equal(prompt.relevantSkills.length, 1);
  assert.equal(prompt.relevantSkills[0].id, 'gather-wood');
  assert.equal(JSON.stringify(prompt).includes('policy'), false);
});

test('synthesis computes bounded relevant context from the current library before invoking the provider', async () => {
  let input;
  const result = await synthesizeSkill({ request: { text: 'gather wood logs' }, advertisedOps: ['mc.collect', 'mc.goto'], maxAttempts: 1,
    provider: async value => { input = value; throw new Error('intentional stop before generation'); } });
  assert.equal(result.kind, 'synthesis_failed');
  assert.equal(input.relevantSkills[0].id, 'gather-wood');
  assert.ok(input.relevantSkills.length <= 3);
  assert.ok(input.relevantSkills.every(entry => entry.requiredOps.every(op => input.advertisedOps.includes(op))));
  assert.equal(JSON.stringify(input.relevantSkills).includes('policy'), false);
});
