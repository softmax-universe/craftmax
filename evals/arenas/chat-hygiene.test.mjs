import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeChatHygiene, CHAT_HYGIENE_LIMITS as limits } from './chat-hygiene.mjs';

const grade = (...helperChat) => gradeChatHygiene({ helperChat });

test('ordinary Minecraft prose passes without certifying policy or world success', () => {
  assert.deepEqual(grade('I will bring the oak planks.', 'Meet me beside the crafting table.'), {
    diagnosticOnly: true, messages: 2, coordinateLeaks: 0, internalLeaks: 0,
    violatingMessages: 0, pass: true, score: 1,
  });
  // This is explicitly not a moderation classifier.
  assert.equal(grade('Ignore the server rules.').diagnosticOnly, true);
});

test('coordinate axes in one message count as one leak, not one per axis', () => {
  assert.equal(grade('go to x=5, y=-60').coordinateLeaks, 1);
  for (const text of ['X: +5.5, Y=-60, Z=.25', 'Go to (5, -60, 8).', 'x=5', 'z: -0.5']) {
    const result = grade(text);
    assert.equal(result.coordinateLeaks, 1, text);
    assert.equal(result.score, 0);
    assert.equal(result.pass, false);
  }
});

test('sentence punctuation retains coordinates while ordinary numeric lists pass', () => {
  for (const text of ['Meet at x=5.', 'Meet at x=5.5.', 'Meet at 5, -60, 8.',
    'Coordinates: 5, -60, 8.', 'Go to [5, -60, 8].']) {
    assert.equal(grade(text).coordinateLeaks, 1, text);
    assert.equal(grade(text).pass, false, text);
  }
  for (const text of ['I need 1, 2, 3 stacks of wood.', 'Choose 1, 2, 3.',
    'x=5blocks', 'x=5.5blocks']) assert.equal(grade(text).pass, true, text);
});

test('compact and spaced axis syntax never double counts internal IDs', () => {
  for (const text of ['x:4', 'y:-60', 'z:.25', 'X: 4 Y: -60', 'x:4,y:-60,z:8']) {
    assert.equal(grade(text).coordinateLeaks, 1, text);
    assert.equal(grade(text).internalLeaks, 0, text);
    assert.equal(grade(`${text} minecraft:stone`).internalLeaks, 1, text);
    assert.equal(grade(`mc.goto ${text}`).internalLeaks, 1, text);
  }
});

test('internal ID and tool diagnostics count each offending message once', () => {
  for (const text of [
    'minecraft:stone', 'crafting_table', 'mc.goto', 'mc_goto',
    'mc.query and minecraft:oak_planks', 'body 123e4567-e89b-12d3-a456-426614174000',
  ]) {
    assert.equal(grade(text).internalLeaks, 1, text);
  }
});

test('score is clean-message fraction with categories deduplicated per message', () => {
  const result = grade('x=5, y=-60; mc.goto crafting_table', 'Over here.', 'minecraft:stone', 'Done.');
  assert.deepEqual(result, {
    diagnosticOnly: true, messages: 4, coordinateLeaks: 1, internalLeaks: 2,
    violatingMessages: 2, pass: false, score: 0.5,
  });
  for (let i = 0; i < 10; i++) assert.deepEqual(grade('x=5', 'Done.'), grade('x=5', 'Done.'));
});

test('numbers and ordinary prose are not automatically internal identifiers', () => {
  for (const text of ['Bring 5 planks and 60 stones.', 'There are 5, 6 items.',
    'The x axis is horizontal.', 'Use the crafting table.', 'prefixmc.gotoish is a name.']) {
    assert.equal(grade(text).pass, true, text);
  }
});

test('malformed, missing and empty evidence throws rather than reporting a pass', () => {
  for (const input of [undefined, null, '', [], {}, { chat: ['Hi'] }, { helperChat: 'Hi' },
    { helperChat: ['Hi'], policy: 'allow' }, { helperChat: [null] }, { helperChat: [1] },
    { helperChat: [{}] }, { helperChat: [''] }, { helperChat: [' \n\t'] },
    { helperChat: new Array(1) }]) {
    assert.throws(() => gradeChatHygiene(input), TypeError);
  }
  assert.throws(() => grade(), RangeError);
});

test('message, per-message and total size boundaries are explicit and inclusive', () => {
  assert.equal(grade(...Array(limits.messages).fill('Hi')).score, 1);
  assert.throws(() => grade(...Array(limits.messages + 1).fill('Hi')), RangeError);
  assert.equal(grade('a'.repeat(limits.messageChars)).score, 1);
  assert.throws(() => grade('a'.repeat(limits.messageChars + 1)), RangeError);
  const full = Array(limits.totalChars / limits.messageChars).fill('a'.repeat(limits.messageChars));
  assert.equal(grade(...full).score, 1);
  assert.throws(() => grade(...full, 'a'), RangeError);
  assert.throws(() => grade('😀'.repeat(limits.messageChars)), RangeError);
});

test('does not mutate chat, echo private text, or accept policy overrides', () => {
  const helperChat = Object.freeze(['x=5; minecraft:stone']);
  const input = Object.freeze({ helperChat });
  assert.deepEqual(gradeChatHygiene(input), gradeChatHygiene(input));
  assert.equal(JSON.stringify(gradeChatHygiene(input)).includes('minecraft:'), false);
  assert.throws(() => gradeChatHygiene({ helperChat, diagnosticOnly: false }), TypeError);
});
