import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { CogletIngress } from '../coglet-ingress.mjs';

function fixture(t) {
  const connector = new EventEmitter(); connector.routes = new Map();
  const body = 'h_00000001', owner = 'p_19c2b04d';
  const ingress = new CogletIngress({connector, body, owner});
  ingress.start(); t.after(() => ingress.close());
  const emit = (method, data = {}, options = {}) => connector.emit('notification', {
    server: options.server ?? 'paper', message: {method, params: {body: options.body ?? body, data}}
  });
  const announce = (player = owner) => {
    connector.routes.set(body, {server: 'paper', generation: 1});
    emit('body.appeared', {owner: {player, online: true, stop_epoch: 'epoch-1'}});
  };
  return {connector, ingress, body, owner, emit, announce};
}

test('routes only authenticated pinned owner requests and copied world observations', t => {
  const f = fixture(t), requests = [], observations = [];
  f.ingress.on('user.request', e => requests.push(e));
  f.ingress.on('world.observation', e => observations.push(e));
  f.announce();
  f.emit('mc.heard', {player: 'p_foreign', text: 'stop'});
  f.emit('mc.heard', {player: f.owner, text: 'stop'}, {body: 'h_other'});
  f.emit('mc.heard', {player: f.owner, text: 'stop'}, {server: 'foreign'});
  f.emit('mc.heard', {player: f.owner, text: 'build a house'});
  assert.deepEqual(requests.map(e => e.intent), ['build a house']);
  assert.equal(requests[0].lease.current(), true);
  const state = {owner: {player: f.owner, online: true, stop_epoch: 'epoch-1'}, pos: {x: 1}};
  f.emit('mc.state', state); state.pos.x = 2;
  assert.equal(observations[0].state.pos.x, 1);
});

for (const cause of ['replacement', 'gone', 'stop', 'offline', 'owner', 'stop-epoch', 'disconnect', 'close']) {
  test(`captured authority expires synchronously on ${cause}`, t => {
    const f = fixture(t); f.announce(); const lease = f.ingress.capture();
    assert.equal(lease.current(), true);
    if (cause === 'replacement') f.announce();
    if (cause === 'gone') {f.connector.routes.delete(f.body); f.emit('body.gone');}
    if (cause === 'stop') f.emit('body.stopped');
    if (cause === 'offline') f.emit('mc.state', {owner: {player: f.owner, online: false}});
    if (cause === 'owner') f.emit('mc.state', {owner: {player: 'p_foreign', online: true}});
    if (cause === 'stop-epoch') f.emit('mc.state', {owner: {player: f.owner, online: true, stop_epoch: 'epoch-2'}});
    if (cause === 'disconnect') f.connector.emit('transport-closed', {server: 'paper'});
    if (cause === 'close') f.ingress.close();
    assert.equal(lease.current(), false);
    if (cause !== 'replacement') assert.equal(f.ingress.ready, false);
  });
}

test('late state and owner speech cannot recover a revoked incarnation', t => {
  const f = fixture(t); f.announce(); f.emit('body.stopped');
  f.emit('mc.state', {owner: {player: f.owner, online: true, stop_epoch: 'epoch-1'}});
  f.emit('mc.heard', {player: f.owner, text: 'advance'});
  assert.equal(f.ingress.capture(), null);
  f.announce('p_foreign'); assert.equal(f.ingress.ready, false);
  f.announce(); assert.equal(f.ingress.ready, true);
});
