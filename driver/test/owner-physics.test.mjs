import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import mineflayer from 'mineflayer';
import {joinOwner} from '../src/owner.mjs';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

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
    await joinOwner({port:25665, endClientTicks:false});
    await joinOwner({port:25665, username:'Scale0000', physicsEnabled:false, viewDistance:2, endClientTicks:false});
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

test('translated owner opts into tick-end framing without disabling physics or changing packets', async () => {
  const original = mineflayer.createBot;
  const calls = [];
  const options = [];
  mineflayer.createBot = o => {
    options.push(o);
    const bot = new EventEmitter();
    bot._client = {write(name, params) { calls.push([name, params]); return 'written'; }};
    queueMicrotask(() => bot.emit('spawn'));
    return bot;
  };
  try {
    const normal = await joinOwner({port:25665, endClientTicks:false});
    normal.bot._client.write('position', {x:1,y:78,z:2});
    assert.deepEqual(calls.splice(0), [['position', {x:1,y:78,z:2}]]);
    const translated = await joinOwner({port:25865, endClientTicks:true});
    assert.equal(options[1].physicsEnabled, true);
    for (const name of ['position', 'position_look', 'look', 'flying']) {
      const params = {x:3,y:78,z:4,onGround:true};
      assert.equal(translated.bot._client.write(name, params), 'written');
      assert.deepEqual(calls.splice(0), [[name, params], ['tick_end', {}]]);
    }
    translated.bot.entities = {7:{height:0.6}};
    translated.bot._client.write('use_entity', {target:7,mouse:0,hand:0,sneaking:false});
    assert.deepEqual(calls.splice(0), [['use_entity',{target:7,mouse:2,hand:0,sneaking:false,x:0,y:0.3,z:0}]]);
    const explicit={target:7,mouse:0,hand:0,location:{x:0.1,y:0.2,z:0.3}};
    translated.bot._client.write('use_entity',explicit);
    assert.deepEqual(calls.splice(0), [['use_entity',{...explicit,mouse:2,x:0.1,y:0.2,z:0.3}]]);
    assert.equal(explicit.mouse,0,'caller input remains unchanged');
    for(const params of [{target:99,mouse:0,hand:0},{target:7,mouse:1},{target:7,mouse:2,x:0,y:0,z:0}]) {
      translated.bot._client.write('use_entity',params);
      assert.deepEqual(calls.splice(0),[['use_entity',params]]);
    }
    translated.bot._client.write('teleport_confirm', {teleportId:7});
    assert.deepEqual(calls, [['teleport_confirm', {teleportId:7}]]);
  } finally { mineflayer.createBot = original; }
});

test('Fabric config frames primary and secondary owners through the same factory', async () => {
  const original = mineflayer.createBot, priorConfig = process.env.CRAFTMAX_CONFIG;
  const directory=mkdtempSync(join(tmpdir(),'owner-framing-'));
  const configFile=join(directory,'config.json');
  writeFileSync(configFile,JSON.stringify({minecraft:{port:25865,end_client_ticks:true}}));
  const options = [], calls = [];
  mineflayer.createBot = o => {
    options.push(o);
    const bot = new EventEmitter();
    bot._client = {write(name, params) { calls.push([o.username, name, params]); }};
    queueMicrotask(() => bot.emit('spawn'));
    return bot;
  };
  try {
    process.env.CRAFTMAX_CONFIG = configFile;
    const {owner} = await import('../conformance/fixture.mjs?owner-config-regression');
    for (const username of ['Owner', 'Stranger', 'OpeningPeer']) {
      const o = await owner({username});
      o.bot._client.write('position', {x:0,y:78,z:0});
      assert.deepEqual(calls.splice(0), [[username,'position',{x:0,y:78,z:0}], [username,'tick_end',{}]]);
    }
    assert.deepEqual(options.map(o => o.username), ['Owner','Stranger','OpeningPeer']);
    assert(options.every(o => o.physicsEnabled));
  } finally {
    mineflayer.createBot = original;
    rmSync(directory,{recursive:true,force:true});
    if (priorConfig === undefined) delete process.env.CRAFTMAX_CONFIG;
    else process.env.CRAFTMAX_CONFIG = priorConfig;
  }
});
