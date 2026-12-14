import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceHudSmoke, assertNoHudErrors, subtitle } from './voice-hud.mjs';

function stack({ fail = false, render = true } = {}) {
  let posted = false;
  return {
    async post(path, value) {
      assert.equal(path, '/api/voice/hud');
      assert.equal(value.state, 'final');
      assert.equal(value.text, 'Destroy this tree.');
      posted = true;
      return { status: 200, data: { accepted: true } };
    },
    async get(path) {
      assert.equal(path, '/api/trace');
      return { entries: posted && fail ? [{ seq: 1, kind: 'error', message: 'HUD sync failed; check RCON' }]
        : posted && render ? [{ seq: 1, kind: 'hud', source: 'voice', text: subtitle }] : [] };
    },
    async overview() { return { status: { hud: render && posted ? subtitle : '' } }; },
  };
}
test('HUD smoke waits for the successful transport projection', async () => { await voiceHudSmoke(stack()); });
test('HTTP acceptance does not hide a failed RCON send', async () => {
  await assert.rejects(voiceHudSmoke(stack({ fail: true })), /zero errors/);
});
test('HTTP acceptance without a rendered subtitle fails', async () => {
  await assert.rejects(voiceHudSmoke(stack({ render: false }), 1), /timed out/);
});
test('stale HUD/overview cannot satisfy a new subtitle send', async () => {
  const stale = stack();
  stale.get = async () => ({ entries: [{ seq: 7, kind: 'hud', source: 'voice', text: subtitle }] });
  await assert.rejects(voiceHudSmoke(stale, 1), /timed out/);
});
test('HUD trace scan includes non-action errors', () => {
  assert.throws(() => assertNoHudErrors({ entries: [{ kind: 'error', message: 'HUD sync failed' }] }), /zero errors/);
});
