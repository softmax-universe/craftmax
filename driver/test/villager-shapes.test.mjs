import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionSchema, opKind, validateParams, validateEvent, validateResult, validateMessage } from '../src/schema.mjs';

const say = () => ({ body: 'h_villager', deadline_s: 3, args: {
  villager: 'h_villager', player: 'p_clicker', click: 'opaque-click', text: 'Welcome.',
} });
const clicked = () => ({ seq: 1, at: 0, body: 'h_villager', data: {
  player: 'p_clicker', data_class: 'minor', villager: 'h_villager', quest_state: {}, click: 'opaque-click',
} });
const checkSay = (p) => validateParams('villager.say', p).ok;
const checkClick = (p) => validateEvent('villager.clicked', p).ok;
const done = () => ({ status: 'done', code: 'shown', note: '', evidence: { shown: 'Welcome.', moderation: 'passed' } });

test('villager.say is instant with mc.reply-compatible done evidence', () => {
  assert.equal(opKind('villager.say'), 'instant');
  assert.deepEqual(actionSchema('villager.say').$defs.done, actionSchema('mc.reply').$defs.done);
  assert.equal(checkSay(say()), true);
  assert.equal(validateResult('villager.say', done()).ok, true);
  const r = done(); r.evidence.moderation = 'rewritten';
  assert.equal(validateResult('villager.say', r).ok, true);
  for (const field of ['shown', 'moderation']) {
    const r = done(); delete r.evidence[field];
    assert.equal(validateResult('villager.say', r).ok, false, field);
  }
  for (const evidence of [{ shown: 'ok', moderation: 'dropped' }, { shown: 'x'.repeat(1001), moderation: 'passed' }, { shown: 'ok', moderation: 'passed', click: 'extra' }]) {
    assert.equal(validateResult('villager.say', { ...done(), evidence }).ok, false);
  }
});

test('all villager envelope and payload fields are required', () => {
  for (const [factory, validate, payload] of [[say, checkSay, 'args'], [clicked, checkClick, 'data']]) {
    const original = factory();
    for (const field of Object.keys(original)) {
      const p = factory(); delete p[field]; assert.equal(validate(p), false, `missing ${field}`);
    }
    for (const field of Object.keys(original[payload])) {
      const p = factory(); delete p[payload][field]; assert.equal(validate(p), false, `missing ${payload}.${field}`);
    }
    const p = factory(); p.extra = true; assert.equal(validate(p), false);
    const q = factory(); q[payload].extra = true; assert.equal(validate(q), false);
  }
});

test('click token bounds are identical on event and action and permit opaque strings', () => {
  for (const [factory, validate, key] of [[say, checkSay, 'args'], [clicked, checkClick, 'data']]) {
    for (const [token, expected] of [['', false], ['x', true], ['x'.repeat(128), true], ['x'.repeat(129), false], ['opaque / token:+?', true], [null, false], [1, false], [{}, false]]) {
      const p = factory(); p[key].click = token; assert.equal(validate(p), expected, JSON.stringify(token));
    }
  }
});

test('villager IDs, player IDs and data class use shared bounded definitions', () => {
  for (const [factory, validate, key] of [[say, checkSay, 'args'], [clicked, checkClick, 'data']]) {
    for (const field of ['body', 'villager', 'player']) {
      const prefix = field === 'player' ? 'p_' : 'h_';
      for (const [id, expected] of [[prefix + 'x'.repeat(70), true], [prefix + 'x'.repeat(71), false], [prefix, false], ['wrong', false], [42, false], [(field === 'player' ? 'h_' : 'p_') + 'wrong', false]]) {
        const p = factory(); if (field === 'body') p.body = id; else p[key][field] = id;
        assert.equal(validate(p), expected, `${field}: ${id}`);
      }
    }
  }
  for (const [data_class, expected] of [['minor', true], ['adult', true], ['unknown', false], [null, false]]) {
    const p = clicked(); p.data.data_class = data_class; assert.equal(checkClick(p), expected);
  }
});

test('villager text and action deadline retain standard bounds', () => {
  for (const [text, expected] of [['', false], ['x', true], ['x'.repeat(1000), true], ['x'.repeat(1001), false], [null, false]]) {
    const p = say(); p.args.text = text; assert.equal(checkSay(p), expected);
  }
  for (const [deadline_s, expected] of [[0, false], [1, true], [60, true], [61, false], [1.5, false]]) {
    const p = say(); p.deadline_s = deadline_s; assert.equal(checkSay(p), expected);
  }
});

test('villager click quest state is an opaque object with at most 32 properties', () => {
  for (const [quest_state, expected] of [[{}, true], [{ nested: { arbitrary: [null, true, 1, { text: 'opaque' }] } }, true], [Object.fromEntries(Array.from({ length: 32 }, (_, i) => [`q${i}`, null])), true], [Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`q${i}`, null])), false], [[], false], [null, false], ['state', false]]) {
    const p = clicked(); p.data.quest_state = quest_state; assert.equal(checkClick(p), expected);
  }
  for (const field of ['owner_pos', 'looking_at', 'region', 'text']) {
    const p = clicked(); p.data[field] = null; assert.equal(checkClick(p), false, field);
  }
  for (const [field, value] of [['seq', 0], ['seq', 1.5], ['at', -1], ['at', 1.5]]) {
    const p = clicked(); p[field] = value; assert.equal(checkClick(p), false);
  }
});

test('too_late is a normal rejected result, not a JSON-RPC error or done code', () => {
  const result = { status: 'rejected', code: 'too_late', note: '', evidence: {} };
  assert.equal(validateMessage('to_runtime', { jsonrpc: '2.0', id: 'v-1', result }, { op: 'villager.say' }).ok, true);
  for (const status of ['done', 'failed', 'cancelled', 'timed_out']) {
    assert.equal(validateResult('villager.say', { ...result, status }).ok, false, status);
  }
  const p = say(); delete p.args.click;
  assert.equal(validateMessage('to_adapter', { jsonrpc: '2.0', id: 'v-1', method: 'villager.say', params: p }).code, 'bad_args');
});

test('cross-field equality and click lifetime are handler checks, not schema claims', () => {
  const p = say(); p.args.villager = 'h_other';
  assert.equal(checkSay(p), true, 'handler must refuse mismatch before delivery');
  const e = clicked(); e.data.villager = 'h_other';
  assert.equal(checkClick(e), true, 'publisher must ensure matching identity');
  const first = say(), second = say(); second.args.click = 'independent-click';
  assert.equal(checkSay(first), true); assert.equal(checkSay(second), true);
  // Shape validation has no session/clock/consumption state. Adapter tests must
  // prove independent same-player clicks, single use, expiry and replacement.
});
