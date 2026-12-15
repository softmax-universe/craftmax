// Pure Node lifecycle proof: injected host, not live Paper/native execution.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { test } from 'node:test';
import { nativeDeck } from '../native-deck.mjs';

const body = 'h_pip', owner = 'p_owner';
const original = { name: 'Pip', owner: { player: owner, online: true, away_work: 'off', data_class: 'minor' } };

for (const change of ['class', 'away']) test(`discovered helper recovers initial selection after startup ${change} reannouncement`, { timeout: 3000 }, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'startup-metadata-'));
  const connector = new EventEmitter(), errors = [], events = [], calls = [], statuses = [];
  const boot = Promise.withResolvers(), cleanup = Promise.withResolvers();
  const route = { server: 'paper', generation: 1 };
  connector.routes = new Map([[body, route]]);
  connector.act = async (op, target, _args, options) => {
    assert.equal(options.admit()(), true);
    calls.push([op, target]);
    return { source: 'adapter', result: { status: 'done', code: 'stopped' } };
  };
  let boots = 0, closes = 0;
  const deck = await nativeDeck({ env: { LLM_MODEL: 'test' }, directory, connector, owner,
    sidecar: { thread: 'startup', view: {}, projectPresence() {},
      emit(type, data) { if (type === 'state.update') statuses.push(data.status); },
      error(error) { errors.push(error.message); } },
    modelPort: { dispatch() { assert.fail('unexpected inference'); } },
    createHost: () => {
      const attempt = ++boots;
      return { async boot() { if (attempt === 1) await boot.promise; }, trace: () => [],
        async close() { closes++; if (attempt === 1) await cleanup.promise; },
        async event(_guest, event) { events.push([attempt, event.kind, event.payload]); } };
    },
  });
  t.after(async () => {
    boot.resolve(); cleanup.resolve(); await deck.close();
    rmSync(directory, { recursive: true, force: true });
  });
  let seq = 0;
  const announce = data => connector.emit('notification', { server: 'paper', message: {
    method: 'body.appeared', params: { body, seq: ++seq, data } } });
  announce(original);
  await tick();
  assert.equal(boots, 1);
  const stale = deck.products.get(body);
  const updated = structuredClone(original);
  if (change === 'class') updated.owner.data_class = 'adult';
  else updated.owner.away_work = 'on';
  announce(updated);
  await tick();
  assert.equal(stale.closed, true, 'changed metadata retires the startup host immediately');
  assert.equal(boots, 1, 'successor waits for predecessor boot and journal close');
  boot.resolve();
  await tick();
  assert.equal(boots, 1, 'held cleanup prevents overlapping journal owners');
  cleanup.resolve();
  for (let i = 0; i < 20 && !statuses.at(-1)?.connected; i++) await tick();
  assert.equal(boots, 2);
  assert.equal(closes, 1);
  assert.equal(statuses.at(-1).connected, true);
  assert.equal(statuses.at(-1).body, body);
  assert.equal(deck.products.get(body).playProfile, change === 'class' ? 'survival' : 'public-minor');
  assert.deepEqual(events.filter(([, kind]) => kind === 'user.request'), [], 'startup never replays chat');
  assert.equal((await deck.controls.chat('Fresh turn')).accepted, true);
  await tick();
  assert.deepEqual(calls, [['mc.stop', body]], 'recovery retains the physical Stop gate');
  assert.deepEqual(events.filter(([, kind]) => kind === 'user.request').map(([attempt, , payload]) => [attempt, payload.intent]), [[2, 'Fresh turn']]);
  assert.deepEqual(errors, ['Turn ended: no_progress']);
});
