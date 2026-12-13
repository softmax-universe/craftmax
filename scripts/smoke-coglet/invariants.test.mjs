// Mutant checks: the smoke gates must reject the regressions they exist to catch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootInvariants, noErrorSignals, naturalReplies, questionnaire } from './invariants.mjs';

const names = ['deck', 'product', 'fast', 'slow', 'face', 'factory', 'memory', 'model-port', 'paper', 'memory/world', 'memory/skills', 'memory/profile', 'memory/timeline', 'memory/minecraft', 'body/Pip'];
const good = () => ({ status: { play_profile: 'creative-sandbox', reply_mode: 'blocklist-moderation', connected: true, hud: '' },
  bodies: [{ name: '[AI] Pip' }], errors: [], coglets: names.map(name => ({ name, health: name.startsWith('memory/') ? 'projected' : 'healthy' })) });

test('good boot passes', () => bootInvariants(good()));
for (const [name, mutate] of Object.entries({
  'wrong play profile': o => { o.status.play_profile = 'public-minor'; },
  'wrong reply mode': o => { o.status.reply_mode = 'strict'; },
  'no Pip': o => { o.bodies = []; },
  'an error': o => { o.errors = [{ id: 1 }]; },
  'unhealthy coglet': o => { o.coglets[2].health = 'degraded'; },
  'missing projection': o => { o.coglets = o.coglets.filter(c => c.name !== 'memory/world'); },
})) test(`rejects ${name}`, () => { const o = good(); mutate(o); assert.throws(() => bootInvariants(o)); });

test('error signals', () => {
  noErrorSignals(good());
  for (const text of ['DeadlineExceeded', 'custody revoked', 'HUD sync failed']) {
    const o = good(); o.status.hud = text; assert.throws(() => noErrorSignals(o), undefined, text);
  }
});
test('replies: natural, bounded, no spam', () => {
  naturalReplies([{ text: 'On my way.' }, { text: "I'm here." }], { max: 2 });
  assert.throws(() => naturalReplies([{ text: 'Okay.' }, { text: 'Okay.' }], { max: 2 }));
  assert.throws(() => naturalReplies([{ text: 'a b' }, { text: 'c d' }, { text: 'e f' }], { max: 2 }));
  assert.throws(() => naturalReplies([{ text: 'Moving to (1, 2, 3) via mc.goto' }]));
  assert.throws(() => naturalReplies([]));
});
test('questionnaire detector', () => { assert.match('Which material do you want?', questionnaire); assert.doesNotMatch('Building a stone brick house.', questionnaire); });
