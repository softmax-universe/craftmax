import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mockPlanner } from './planner.mjs';
import { FakeWorld } from './world.mjs';

const request = (round, receipts = []) => ({ kind: 'llm.complete', correlation_id: 'turn', payload: {
  purpose: 'native-minecraft-plan', prompt: JSON.stringify({ round,
    owner_request: 'Build 2 houses with stone brick walls, oak floors and no roofs', adapter_receipts_json: receipts }) } });

test('new quantified request plans all houses despite retained historical receipts', async () => {
  const world = new FakeWorld(), planner = mockPlanner(world);
  const old = JSON.stringify({ superseded: true, op: 'mc.fill_area', outcome: { source: 'adapter', result: { status: 'done', code: 'area_filled' } } });
  const receipts = [old];
  for (let round = 1; round <= 11; round++) {
    const decision = (await planner.dispatch(request(round, receipts))).payload.reply;
    if (round === 11) { assert.equal(decision.action, null); assert.equal(decision.disposition, 'done'); break; }
    assert.equal(decision.action?.skill, 'fill_area', `round ${round} must continue the requested houses`);
    const result = world.respond({ method: 'mc.fill_area', params: { args: JSON.parse(decision.action.args_json) } });
    receipts.push(JSON.stringify({ op: 'mc.fill_area', outcome: { source: 'adapter', result } }));
  }
  assert.equal(world.count('minecraft:oak_planks'), 50);
  assert.equal(world.count('minecraft:stone_bricks'), 96);
});
