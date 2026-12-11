import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { bindFsfBody } from '../fsf-body.mjs';
import { Connector } from '../../../connector/index.mjs';
import { endpoint, until, bodyId } from '../../../connector/test/endpoint.mjs';

const body = bodyId(1);
async function fixture(t, options = {}) {
  const e = await endpoint(t, { hold: true });
  const connector = new Connector({ servers: [e.config], ...options });
  const bridge = bindFsfBody({ connector, body });
  t.after(() => { bridge.close(); connector.stop(); });
  connector.start();
  await until(() => connector.routes.has(body), 700);
  return { e, connector, bridge };
}
test('real Connector preempts Slow, reserves Stop, and grants Fast only after receipt', {timeout:1900}, async t => {
  const { e, bridge } = await fixture(t);
  const slow = bridge.acquire('slow');
  const action = bridge.act(slow, 'mc.goto', {x:12,y:80,z:8});
  await until(() => e.applications.length === 1, 700);
  const pause = bridge.pause(slow);
  assert.equal(bridge.pause(slow), pause);
  assert.throws(() => bridge.act(slow, 'mc.stop'), /revoked/);
  assert.throws(() => bridge.acquire('fast'), /busy/);
  await until(() => e.applications.length === 2, 700);
  e.respond(e.latest, e.applications[1]);
  assert.equal((await pause).paused, true);
  const fast = bridge.acquire('fast');
  assert.throws(() => bridge.act(slow, 'mc.stop'), /revoked/);
  assert.equal(fast.loop, 'fast');
  e.respond(e.latest, e.applications[0]);
  await action;
  assert.throws(() => bridge.acquire('factory'), /fast or slow/);
});
test('reentrant Connector log preemption fences the previous action at final send', {timeout:1900}, async t => {
  let revoke = () => {}, armed = false, pause;
  const { e, bridge } = await fixture(t, { log: entry => {
    if (armed && entry.message.method === 'mc.stop') { armed = false; revoke(); }
  }});
  const slow = bridge.acquire('slow');
  revoke = () => { pause = bridge.pause(slow); };
  armed = true;
  const denied = await bridge.act(slow, 'mc.stop');
  assert.equal(denied.source, 'local');
  assert.equal(denied.result.code, 'host_action_superseded');
  await until(() => e.applications.length === 1, 700);
  e.respond(e.latest, e.applications[0]);
  assert.equal((await pause).paused, true);
  assert.equal(e.applications.length, 1);
});
test('same-connection route ABA while Stop is held cannot release successor', {timeout:1900}, async t => {
  const { e, connector, bridge } = await fixture(t);
  const slow = bridge.acquire('slow');
  const pause = bridge.pause(slow);
  await until(() => e.applications.length === 1, 700);
  const oldRoute = connector.routes.get(body);
  e.gone(e.latest, body); e.announce(e.latest, body);
  await until(() => connector.routes.get(body) && connector.routes.get(body) !== oldRoute, 700);
  const successor = bridge.acquire('fast');
  e.respond(e.latest, e.applications[0]);
  assert.equal((await pause).paused, false);
  assert.throws(() => bridge.act(slow, 'mc.stop'), /revoked/);
  assert.equal(successor.loop, 'fast');
});
test('final clock hook cannot send a revoked action or Stop', {timeout:1900}, async t => {
  for (const op of ['mc.goto', 'mc.stop']) {
    let armed = false, trigger = false, invalidate = () => {}, pause;
    const {e, bridge} = await fixture(t, {
      log: entry => { if (trigger && entry.message.method === op) {trigger=false; armed=true;} },
      now: () => { if (armed) {armed=false; invalidate();} return performance.now(); },
    });
    const slow = bridge.acquire('slow');
    trigger = true;
    if (op === 'mc.goto') {
      invalidate = () => { pause = bridge.pause(slow); };
      const denied = await bridge.act(slow, op, {x:12,y:80,z:8});
      assert.equal(denied.result.code, 'host_action_superseded');
      await until(() => e.applications.length === 1, 700);
      assert.equal(e.applications[0].method, 'mc.stop');
      e.respond(e.latest, e.applications[0]);
      assert.equal((await pause).paused, true);
    } else {
      invalidate = () => bridge.close();
      const denied = await bridge.pause(slow);
      assert.equal(denied.paused, false);
      assert.equal(denied.outcome.result.code, 'host_action_superseded');
      assert.equal(e.applications.length, 0);
    }
  }
});

function localFixture(result) {
  const connector = new EventEmitter();
  connector.routes = new Map([[body, {server:'a',generation:1}]]);
  connector.act = async () => result;
  return { connector, bridge: bindFsfBody({connector, body}) };
}
test('local, protocol, refused and wrong-code Stop results never acknowledge pause', async () => {
  for (const result of [
    {source:'local',result:{status:'done',code:'stopped'}},
    {source:'protocol',error:{}},
    {source:'adapter',result:{status:'rejected',code:'rate_limited'}},
    {source:'adapter',result:{status:'done',code:'other'}},
  ]) {
    const { bridge } = localFixture(result);
    const slow = bridge.acquire('slow');
    assert.equal((await bridge.pause(slow)).paused, false);
    assert.throws(() => bridge.acquire('fast'), /unconfirmed/);
    bridge.close();
  }
});
test('owner Stop and disconnect revoke held pause; close is final and removes listeners', async () => {
  for (const event of ['notification','transport-closed']) {
    const { connector, bridge } = localFixture({source:'adapter',result:{status:'done',code:'stopped'}});
    const slow = bridge.acquire('slow');
    const pause = bridge.pause(slow);
    connector.emit(event, event === 'notification' ? {server:'a',message:{method:'body.stopped',params:{body}}} : {server:'a',generation:1});
    assert.equal((await pause).paused, false);
    assert.throws(() => bridge.acquire('fast'), /unconfirmed/);
    bridge.close();
    assert.throws(() => bridge.acquire('slow'), /unavailable/);
    assert.equal(connector.listenerCount('notification'), 0);
    assert.equal(connector.listenerCount('transport-closed'), 0);
  }
});
