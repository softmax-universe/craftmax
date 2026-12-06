import test from 'node:test';
import assert from 'node:assert/strict';
import { MinecraftSurface, HELPER_PIN, MINECRAFT_PIN } from '../../../connector/runtime/minecraft-surface.mjs';
const owner = `coglet:${'a'.repeat(64)}`;
const executor = `coglet:${'b'.repeat(64)}`;
const binding = { type: 'helper', owner, executor, body: 'h_allay', target: 'paper' };
const assignment = (op, n = 1) => ({ request: n.toString(16).padStart(32, '0'), owner, executor,
  turn: '1'.repeat(32), call: n.toString(16).padStart(32, '0'), epoch: 1, deadline: 10000000,
  catalog: HELPER_PIN, kind: 'minecraft.helper.act', body: 'h_allay', target: 'paper',
  payload: { op, args: op === 'mc.follow' ? { player: 'p_owner', dist: 3, seconds: 3 } : { block: 'minecraft:oak_planks', x: 0, y: 64, z: 0 } } });
function surface(options = {}) {
  const calls = [];
  const client = { act: async (...args) => { calls.push(args); return { source: 'adapter', result: { status: 'done', code: 'placed', evidence: { x: 0, y: 64, z: 0 } } }; } };
  return { calls, s: new MinecraftSurface({ binding, client, now: () => 1, current: () => true, locate: () => null, helperCommands: true, ...options }) };
}
test('new immutable helper profile dispatches reviewed follow/place through Slice 1 Surface', async () => {
  const { s, calls } = surface();
  for (const [i, op] of ['mc.follow', 'mc.place'].entries()) {
    const { report } = await s.executeAssigned(assignment(op, i + 1));
    assert.equal(report.status, 'succeeded');
    assert.equal(calls[i][0], op);
    assert.equal(calls[i][1], 'h_allay');
    assert.equal(JSON.parse(report.summary).op, op);
  }
  await assert.rejects(s.executeAssigned(assignment('mc.follow')), /duplicate/);
});
test('v1 links cannot be silently upgraded; owner/body/pin remain isolated', async () => {
  const { s, calls } = surface();
  for (const patch of [{ owner: `coglet:${'f'.repeat(64)}` }, { body: 'h_golem' }, { catalog: MINECRAFT_PIN }]) {
    await assert.rejects(s.executeAssigned({ ...assignment('mc.follow'), ...patch }), /authority/);
  }
  assert.equal(calls.length, 0);
  const legacy = surface({ helperCommands: false }).s;
  await assert.rejects(legacy.executeAssigned({ ...assignment('mc.follow'), catalog: MINECRAFT_PIN }), /unsupported/);
});
test('local uncertainty never becomes a successful helper receipt', async () => {
  const { s } = surface({ client: { act: async () => ({ source: 'local', result: { status: 'done' } }) } });
  const { report } = await s.executeAssigned(assignment('mc.place'));
  assert.equal(report.status, 'failed');
  assert.equal(report.error.retryable, false);
});
