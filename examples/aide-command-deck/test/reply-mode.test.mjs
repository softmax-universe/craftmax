import test from 'node:test';
import assert from 'node:assert/strict';
import { replyModeForClass } from '../run.mjs';
import { filterLine } from '../../../minds/reply-filter/index.js';

test('replyModeForClass enables blocklist-moderation only for authenticated adults', () => {
  assert.equal(replyModeForClass('adult'), 'blocklist-moderation');
  assert.equal(replyModeForClass('minor'), 'strict-allowlist');
  assert.equal(replyModeForClass(undefined), 'strict-allowlist');
  assert.equal(replyModeForClass('unknown'), 'strict-allowlist');
});

test('adult owners receive free-form Pip replies instead of the minor claim fallback', () => {
  const msg = "I'm with you now, at about x36 y89 z-86.";
  const adultRes = filterLine(msg, {
    data_class: 'adult',
    mode: replyModeForClass('adult'),
    reply_chars: { minor: 120, adult: 256 },
  }, [], 'template');
  assert.equal(adultRes.decision, 'allow');
  assert.equal(adultRes.text, msg);

  const minorRes = filterLine(msg, {
    data_class: 'minor',
    mode: replyModeForClass('minor'),
    reply_chars: { minor: 120, adult: 256 },
  }, [], 'template');
  assert.equal(minorRes.decision, 'replace');
  assert.equal(minorRes.text, 'I can help with Minecraft jobs inside your claim.');
});
