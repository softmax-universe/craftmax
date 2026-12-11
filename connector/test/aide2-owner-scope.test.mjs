import test from 'node:test';
import assert from 'node:assert/strict';
import { event, example, setup } from './aide2-fixture.mjs';
import { bodyId, until } from './endpoint.mjs';

const owner = example('body.appeared').params.data.owner.player;
const foreign = 'p_foreign';
const hellos = relay => relay.messages.filter(message => message.method === 'hello');

for (const chatOwner of [owner, undefined]) {
  test(`heard subscription respects speaker scope (${chatOwner ?? 'unpinned'})`, async t => {
    const { e, r, b } = await setup(t, { bridge: { chatOwner, chatBody: chatOwner ? bodyId(1) : undefined } });
    assert.ok((await r.request('subscribe', { sensor: 'mc_heard', interval_ms: 50 })).result);
    for (const player of [foreign, owner]) event(e, 'mc.heard', p => { p.data.player = player; });
    const heard = () => r.messages.filter(m => m.method === 'sense' && m.params.sensor === 'mc_heard')
      .flatMap(m => m.params.events.map(e => e.data.player));
    // The owner event follows the delegated speaker on the same adapter socket.
    await until(() => heard().includes(owner));
    assert.deepEqual(heard(), chatOwner ? [owner] : [foreign, owner]);
    if (chatOwner) await until(() => r.messages.some(m => m.method === 'chat.send'));
    assert.deepEqual(r.messages.filter(m => m.method === 'chat.send').map(m => m.params.context.owner),
      chatOwner ? [owner] : []);
    assert.equal(b.grounding.latest.has(bodyId(1)), Boolean(chatOwner));
  });
}

test('owner catalog ignores foreign route changes and follows authoritative owner transfers', async t => {
  const { e, r, b } = await setup(t);
  const baseline = hellos(r).length;
  r.holdHello = true;
  const roster = player => event(e, 'body.appeared', p => {
    p.body = bodyId(2);
    p.data.owner.player = player;
    p.data.capabilities.creative = true;
    p.data.capabilities.ops.push('mc.collect', 'mc.clear_area', 'mc.preview');
  });
  const state = player => event(e, 'mc.state', p => {
    p.body = bodyId(2);
    p.data.owner.player = player;
  });
  const names = () => hellos(r).at(-1).params.actuators.map(a => a.name);
  const extra = ['mc_collect', 'mc_clear', 'mc_build'];
  const assertUnchanged = async () => {
    // The state on body 1 acts as an ordering barrier for the preceding roster event.
    const { params: { seq } } = event(e, 'mc.state');
    await until(() => b.states.get(bodyId(1))?.seq === seq);
    assert.equal(b.ready, true);
    assert.equal(hellos(r).length, baseline);
    for (const name of extra) assert.ok(!names().includes(name), name);
  };
  roster(foreign);
  await assertUnchanged();
  event(e, 'body.gone', p => { p.body = bodyId(2); });
  await assertUnchanged();
  roster(foreign);
  await assertUnchanged();

  state(owner);
  await until(() => hellos(r).length === baseline + 1);
  assert.equal(b.ready, false);
  for (const name of extra) assert.ok(names().includes(name), name);
  r.hello(hellos(r).at(-1));
  await until(() => b.ready);

  state(foreign);
  await until(() => hellos(r).length === baseline + 2);
  assert.equal(b.ready, false);
  for (const name of extra) assert.ok(!names().includes(name), name);
  r.hello(hellos(r).at(-1));
  await until(() => b.ready);
  assert.ok((await r.request('act', { actuator: 'mc_stop', args: { body: bodyId(2) } })).error);
  assert.equal(e.applications.length, 0);
});

test('unpinned catalog includes capabilities from another owner', async t => {
  const { e, r, b } = await setup(t, { bridge: { chatOwner: undefined } });
  event(e, 'body.appeared', p => {
    p.body = bodyId(2);
    p.data.owner.player = foreign;
    p.data.capabilities.ops.push('mc.collect');
  });
  await until(() => b.ready && hellos(r).at(-1).params.actuators.some(a => a.name === 'mc_collect'));
});

for (const [name, chatOwner, transfer] of [
  ['unchanged owner', owner, false],
  ['transferred owner', owner, true],
  ['unpinned owner transfer', undefined, true],
]) {
  test(`held inventory query respects publication scope (${name})`, async t => {
    const { e, r, b } = await setup(t, { bridge: { chatOwner } });
    const body = bodyId(1);
    e.hold = true;
    const pending = r.request('pull', { sensor: 'mc_query', args: { body, deadline_s: 10, args: { what: 'inventory' } } });
    await until(() => e.applications.length === 1);
    const [query] = e.applications;
    assert.equal(query.method, 'mc.query');
    if (transfer) {
      event(e, 'mc.state', p => { p.data.owner.player = foreign; });
      await until(() => b.owners.get(body) === foreign && b.ready);
    }
    const inventory = [{ item: 'minecraft:diamond', count: 3 }];
    e.latest.send(JSON.stringify({ jsonrpc: '2.0', id: query.id, result: {
      status: 'done', code: 'queried', note: '', evidence: { what: 'inventory', inventory },
    } }));
    const reply = await pending;
    if (chatOwner && transfer) {
      assert.equal(reply.error?.data.code, 'not_found');
      assert.equal(reply.result, undefined);
    } else {
      assert.equal(reply.result?.value.source, 'adapter');
      assert.deepEqual(reply.result.value.result.evidence.inventory, inventory);
    }
  });
}
