// Pure Node composition with an injected committed transport, not native/Paper proof.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { NativeProduct } from '../native-product.mjs';
function fixture(t, { handle }) {
  const connector = new EventEmitter();
  connector.routes = new Map([['h_pip', { server: 'paper', generation: 1 }]]);
  connector.act = () => { throw Error('unexpected body action'); };
  const host = { boot: async () => ({ coworld: true }), close() {},
    event: async (guest, event) => handle({ guest, event }) };
  const product = new NativeProduct({ connector, server: 'paper', body: 'h_pip', owner: 'p_owner',
    modelPort: { dispatch() { throw Error('unexpected model call'); } }, createHost: () => host });
  const notify = (method, data) => connector.emit('notification', { server: 'paper',
    message: { method, params: { body: 'h_pip', data } } });
  notify('body.appeared', { owner: { player: 'p_owner', online: true } });
  t.after(() => product.close());
  return { product, notify };
}
test('native coworld transport consumes real state/receipts and retires stalled skills', async t => {
  const memory = { revision: 0, skills: new Map(), writes: [] };
  const f = fixture(t, { handle({ guest, event }) {
    if (guest !== 'coworld') return;
    const p = event.payload;
    if (p.method === 'memory.write') {
      assert.equal(p.expected_revision, memory.revision);
      memory.writes.push(p.write);
      if (p.write.kind === 'skill') memory.skills.set(p.write.skill.id, p.write.skill);
      return { memory_reply: { revision: ++memory.revision } };
    }
    return { memory_reply: { revision: memory.revision, value: p.query.kind === 'safety'
      ? { coworld: 'craftmax', revision: memory.revision, world: {}, set_aside: [] }
      : [...memory.skills.values()] } };
  } });
  f.product.host.boot = async () => ({ coworld: true });
  await f.product.boot();
  assert.ok(memory.skills.has('build-palette'));
  assert.ok(memory.skills.has('gather-wood'));
  for (const name of ['cow', 'castle-tower', 'tree']) assert.equal(memory.skills.get(name)?.data.kind, 'blueprint');
  assert.ok(memory.skills.has('creative-build'));
  f.notify('mc.state', { owner: { player: 'p_owner', online: true }, near: [
    { pos: { x: 1, y: 64, z: 1 }, block: 'minecraft:stone' }] });
  await f.product.flushMemory();
  assert.ok(memory.writes.some(w => w.kind === 'world'));
  await f.product.rememberReceipt('mc.place', {}, { id: 'action-' + 'a'.repeat(32), source: 'adapter', result: {
    status: 'done', evidence: { changed: [{ pos: { x: 1, y: 64, z: 1 }, to: 'minecraft:stone' }] } } });
  assert.ok(memory.writes.some(w => w.kind === 'agent_block'));
  await f.product.rememberReceipt('mc.place', {}, { source: 'local', result: { code: 'stall_detected' } });
  assert.deepEqual(f.product.coworldMemory.setAside, []);
  assert.ok(!memory.writes.some(w => w.kind === 'set_aside'));
  await f.product.rememberReceipt('mc.creative-build', {}, { source: 'local', result: { code: 'stall_detected' } });
  assert.equal(f.product.coworldMemory.setAside[0].skill_id, 'creative-build');
  assert.ok(memory.writes.some(w => w.kind === 'set_aside'));
});
