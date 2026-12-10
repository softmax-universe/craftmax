import test from 'node:test';
import assert from 'node:assert/strict';
import { skills, checkTask, loadPhraseIndex } from '../library.mjs';
import { homesteadRequirements, skillRequirements, skillAvailability, availableSkills } from '../capabilities.mjs';
import { skillRequest } from '../skill-recall.js';
import { SurvivalAide, fullConfig } from './survival-fixture.mjs';
const auth = { requester: fullConfig.owner, owner: fullConfig.owner };
const names = ['sort-chests', 'farm-and-replant', 'fell-and-replant'];
const bounds = {
  'sort-chests': { radius: [1, 16], maxMoves: [1, 64] },
  'farm-and-replant': { radius: [4, 8], count: [1, 64] },
  'fell-and-replant': { radius: [1, 16], maxLogs: [1, 64] },
};
for (const skill of names) {
  test(`${skill}: registered policy, bounded parameters and exact capability requirements`, () => {
    assert.equal(typeof skills[skill].policy, 'function');
    assert.deepEqual(checkTask({ id: 'homestead', skill }).params, {});
    assert.deepEqual(skillRequirements(skill), homesteadRequirements[skill]);
    for (const [key, [minimum, maximum]] of Object.entries(bounds[skill])) {
      for (const value of [minimum, maximum]) assert.doesNotThrow(() => checkTask({ id: 'bounds', skill, params: { [key]: value } }));
      for (const value of [minimum - 1, maximum + 1, 1.5, '2', null]) assert.throws(() => checkTask({ id: 'bounds', skill, params: { [key]: value } }));
    }
    assert.throws(() => checkTask({ id: 'typo', skill, params: { invented: true } }));
  });
  test(`${skill}: every declared source phrase recalls only a whole owner command`, () => {
    const phrases = loadPhraseIndex().filter(entry => entry.skill === skill).map(entry => entry.phrase);
    assert.ok(phrases.length > 0);
    for (const phrase of phrases) {
      assert.deepEqual(skillRequest(phrase, auth), { skill, params: {} }, phrase);
      assert.deepEqual(skillRequest(`please ${phrase.toUpperCase()}!`, auth), { skill, params: {} });
      assert.equal(skillRequest(phrase, { ...auth, requester: 'p_stranger' }), null);
      for (const text of [`do not ${phrase}`, `"${phrase}"`, `${phrase}?`, `${phrase} and gather wood`, `${phrase} then eat`, `${phrase} without replanting`, `${phrase} tomorrow`, `can you ${phrase}`]) {
        assert.equal(skillRequest(text, auth), null, text);
      }
      if (skill !== 'sort-chests') {
        const key = skill === 'farm-and-replant' ? 'count' : 'maxLogs';
        assert.deepEqual(skillRequest(`${phrase} 4`, auth), { skill, params: { [key]: 4 } });
        for (const n of [0, 65, 1.5]) assert.equal(skillRequest(`${phrase} ${n}`, auth), null);
      }
    }
  });
  test(`${skill}: discovery and recall require each explicit connected capability`, () => {
    const io = new SurvivalAide();
    const context = { registry: io.reg, config: fullConfig };
    const phrase = loadPhraseIndex().find(entry => entry.skill === skill).phrase;
    assert.equal(skillAvailability(skill, context).supported, true);
    assert.equal(skillRequest(phrase, { ...auth, ...context })?.skill, skill);
    for (const op of skillRequirements(skill)) {
      const registry = structuredClone(io.reg);
      registry.apps[0].actuators = registry.apps[0].actuators.filter(a => a.name !== fullConfig.operations[op]);
      const result = skillAvailability(skill, { ...context, registry });
      assert.equal(result.supported, false, op);
      assert.ok(result.missing.includes(op));
      assert.equal(skillRequest(phrase, { ...auth, ...context, registry }), null);
      const config = structuredClone(fullConfig);
      delete config.operations[op];
      assert.equal(skillAvailability(skill, { ...context, config }).supported, false);
    }
    const disconnected = structuredClone(io.reg); disconnected.apps[0].connected = false;
    assert.equal(skillAvailability(skill, { ...context, registry: disconnected }).supported, false);
    assert.equal(skillAvailability(skill).supported, false);
  });
}
test('homestead crop IDs are the four exact namespaced block IDs, never inferred aliases', () => {
  for (const crop of ['minecraft:wheat', 'minecraft:carrots', 'minecraft:potatoes', 'minecraft:beetroots']) {
    assert.doesNotThrow(() => checkTask({ id: 'crop', skill: 'farm-and-replant', params: { crop } }));
  }
  for (const crop of ['wheat', 'minecraft:carrot', 'minecraft:potato', 'minecraft:Wheat', 'minecraft:pumpkin', 'mod:wheat']) {
    assert.throws(() => checkTask({ id: 'crop', skill: 'farm-and-replant', params: { crop } }));
  }
});
test('homestead discovery remains independent of player-kind labels', () => {
  const io = new SurvivalAide();
  delete io.reg.apps[0].kind;
  assert.deepEqual(availableSkills(names, { registry: io.reg, config: fullConfig }), names);
  io.reg.apps[0].kind = 'player';
  io.reg.apps[0].actuators = [];
  assert.deepEqual(availableSkills(names, { registry: io.reg, config: fullConfig }), []);
});
