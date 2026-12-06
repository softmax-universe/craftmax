import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import mineflayer from 'mineflayer';
import {joinOwner} from '../src/owner.mjs';

test('owner physics defaults on; stationary fixture explicitly opts out without replacing the client', async () => {
  const original = mineflayer.createBot;
  const options = [];
  mineflayer.createBot = o => {
    options.push(o);
    const bot = new EventEmitter();
    queueMicrotask(() => bot.emit('spawn'));
    return bot;
  };
  try {
    await joinOwner({port:25665});
    await joinOwner({port:25665, username:'Scale0000', physicsEnabled:false, viewDistance:2});
    assert.equal(options[0].physicsEnabled, true);
    assert.equal(options[1].physicsEnabled, false);
    assert.equal(options[0].viewDistance, 'far');
    assert.equal(options[1].viewDistance, 2);
    for (const o of options) {
      assert.equal(o.version, '1.21.8');
      assert.equal(o.auth, 'offline');
      assert.equal(o.hideErrors, false);
      assert.equal(o.plugins, undefined, 'observation plugins must not be disabled');
    }
  } finally { mineflayer.createBot = original; }
});
