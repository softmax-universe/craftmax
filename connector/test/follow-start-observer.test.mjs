// behavior: transport.follow-start-observer-isolation
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Connector } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

const observation = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.mc.state.json', import.meta.url))).message;
const stopped = { status: 'done', code: 'stopped', note: '', evidence: { cancelled: null } };
const followed = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/result.done.mc.follow.json', import.meta.url))).message.result;

for (const throwingDiagnostic of [false, true]) {
  const label = throwingDiagnostic ? 'follow-start and diagnostic observers' : 'follow-start observer';

  test(`throwing ${label} keeps the endpoint, routes and pending requests`, { timeout: 3000 }, async t => {
    const e = await endpoint(t, { hold: true, bodies: [bodyId(1), bodyId(2)], ops: ['mc.follow', 'mc.stop'] });
    let clock = 0;
    const c = new Connector({ servers: [e.config], minIntervalMs: 1, now: () => clock });
    t.after(() => c.stop()); c.start(); await until(() => c.routes.size === 2);
    const statuses = [], notifications = [], outcomes = [], starts = [];
    c.on('status', event => {
      statuses.push(event);
      if (throwingDiagnostic && event.state === 'follow-start-observer-failed') throw Error('diagnostic-private-detail');
    });
    c.on('notification', event => notifications.push(event.message));
    c.on('action-outcome', event => outcomes.push(event));
    const act = (...args) => { clock += 1000; return c.act(...args); };
    const reply = (index, result) => e.latest.send(JSON.stringify({ jsonrpc: '2.0', id: e.applications[index].id, result }));

    const following = act('mc.follow', bodyId(1), { dist: 3, seconds: 5 },
      { onStarted: start => { starts.push(start); throw Error('observer-private-detail'); } });
    const sibling = act('mc.stop', bodyId(2));
    await until(() => e.applications.length === 2);
    const id = e.applications[0].id;

    const observe = () => {
      const message = structuredClone(observation);
      Object.assign(message.params, { body: bodyId(1), seq: ++e.latest.seq, at: Date.now() });
      message.params.data.task = id;
      e.latest.send(JSON.stringify(message));
      return message;
    };
    const sent = [observe(), observe()];
    await until(() => notifications.filter(m => m.method === 'mc.state').length === 2 || !c.routes.size);

    assert.equal(c.health()[0].ready, true);
    assert.equal(c.health()[0].generation, 1);
    assert.equal(c.health()[0].pending, 2);
    assert.equal(c.routes.size, 2);
    assert.deepEqual(notifications.filter(m => m.method === 'mc.state'), sent);
    assert.deepEqual(starts, [{ id, source: 'observation', status: 'started', body: bodyId(1), state: sent[0].params }]);
    assert.equal(outcomes.length, 0, 'a start observation settles nothing');

    reply(0, followed);
    reply(1, stopped);
    assert.deepEqual(await following, { id, source: 'adapter', result: followed });
    assert.deepEqual(await sibling, { id: e.applications[1].id, source: 'adapter', result: stopped });

    assert.equal(outcomes.length, 2);
    assert.equal(c.health()[0].pending, 0);
    assert.equal(c.health()[0].ready, true);
    assert.equal(e.connections, 1);
    assert.equal(e.applications.length, 2, 'nothing is replayed');
    assert.deepEqual(statuses.filter(x => x.state !== 'ready'), [{ server: 'a', state: 'follow-start-observer-failed' }]);
    assert.ok(!JSON.stringify(statuses).includes('private-detail'));
  });
}
