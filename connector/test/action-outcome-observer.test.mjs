import test from 'node:test';
import assert from 'node:assert/strict';
import { Connector } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

const done = { status: 'done', code: 'stopped', note: '', evidence: { cancelled: null } };

async function fixture(t, { throwingDiagnostic }) {
  const e = await endpoint(t, { hold: true, ops: ['mc.stop'] });
  let clock = 0;
  const c = new Connector({ servers: [e.config], minIntervalMs: 1, now: () => clock });
  t.after(() => c.stop()); c.start(); await until(() => c.routes.size === 1);
  const observed = [], statuses = [];
  c.on('action-outcome', event => { observed.push(event); throw Error('observer-private-detail'); });
  c.on('status', event => {
    statuses.push(event);
    if (throwingDiagnostic && event.state === 'action-observer-failed') throw Error('diagnostic-private-detail');
  });
  const act = (op = 'mc.stop', body = bodyId(1)) => { clock += 1000; return c.act(op, body); };
  const reply = (index, payload) => e.latest.send(JSON.stringify({ jsonrpc: '2.0', id: e.applications[index].id, ...payload }));
  const failures = () => statuses.filter(x => x.state === 'action-observer-failed');
  return { c, e, act, reply, observed, statuses, failures };
}

for (const throwingDiagnostic of [false, true]) {
  const label = throwingDiagnostic ? 'action-outcome and diagnostic observers' : 'action-outcome observer';

  test(`throwing ${label} preserves adapter receipts and later dispatch`, { timeout: 3000 }, async t => {
    const { c, e, act, reply, observed, statuses, failures } = await fixture(t, { throwingDiagnostic });
    for (const [index, result] of [done, { status: 'rejected', code: 'not_in_claim', note: '', evidence: {} }].entries()) {
      const pending = act();
      await until(() => e.applications.length === index + 1);
      reply(index, { result });
      const receipt = await pending;
      const id = e.applications[index].id;
      assert.deepEqual(receipt, { id, source: 'adapter', result });
      assert.equal(c.receiptSequence(receipt), 1);
      assert.deepEqual(c.actionObservation(receipt), { op: 'mc.stop', body: bodyId(1), click: undefined });
      assert.equal(c.definitelyNotSent(receipt), false);
      assert.deepEqual(observed[index], { server: 'a', generation: 1, body: bodyId(1), op: 'mc.stop', ...receipt });
      assert.equal(c.health()[0].pending, 0);
      assert.equal(c.health()[0].ready, true);
    }
    assert.equal(e.applications.length, 2, 'nothing is replayed');
    assert.equal(observed.length, 2);
    assert.deepEqual(failures(), Array(2).fill({ server: 'a', state: 'action-observer-failed' }));
    assert.ok(!JSON.stringify(statuses).includes('private-detail'));
  });

  test(`throwing ${label} preserves protocol and local dispositions`, { timeout: 3000 }, async t => {
    const { c, e, act, reply, observed, statuses, failures } = await fixture(t, { throwingDiagnostic });
    for (const [op, body, code] of [['mc.goto', bodyId(1), 'unsupported'], ['mc.stop', bodyId(2), 'disconnected']]) {
      const refusal = await act(op, body);
      assert.equal(refusal.source, 'local');
      assert.equal(refusal.result.code, code);
      assert.equal(c.definitelyNotSent(refusal), true);
    }
    assert.equal(e.applications.length, 0);

    const error = { code: -32602, message: 'refused', data: { code: 'bad_args' } };
    const failing = act();
    await until(() => e.applications.length === 1);
    reply(0, { error });
    const protocol = await failing;
    assert.deepEqual(protocol, { id: e.applications[0].id, source: 'protocol', error });
    assert.equal(c.definitelyNotSent(protocol), false);
    assert.equal(c.health()[0].pending, 0);

    const interrupted = act();
    await until(() => e.applications.length === 2);
    c.stop();
    const lost = await interrupted;
    assert.equal(lost.source, 'local');
    assert.equal(lost.result.code, 'disconnected');
    assert.equal(c.definitelyNotSent(lost), false, 'a sent action stays uncertain');
    assert.equal(c.health()[0].pending, 0);

    assert.equal(e.applications.length, 2, 'nothing is replayed');
    assert.equal(observed.length, 4);
    assert.equal(failures().length, 4);
    assert.ok(!JSON.stringify(statuses).includes('private-detail'));
  });
}
