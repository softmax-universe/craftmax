// Scenario choices, not capability waivers: every required suite still executes.
import assert from 'node:assert/strict';
import {trace} from '../kit/trace.mjs';

// Call only after BOTH independent server and owner assertions have passed.
// A receipt or suite pass alone is deliberately insufficient.
export function observedCapability(f, response, op, check) {
  assert.equal(response.result?.status, 'done');
  trace('observation', {id:response.id, body:f.body, op, check, views:['server','owner']}, [], f.c.kitConnection);
}


export function bodyProfile(data) {
  const c = data.capabilities;
  assert.ok(['allay', 'player'].includes(data.kind), 'unsupported body kind');
  assert.ok(['fly', 'walk'].includes(c.moves), 'movement must be declared');
  assert.ok(Number.isInteger(c.inventory_stacks) && c.inventory_stacks > 0 && c.inventory_stacks <= 64,
    'block/container scenarios need a positive inventory capacity');
  // Preserve old reference declarations, but never infer player loot from its kind.
  const drops = c.bare_hand_drops ?? (data.kind === 'allay' ? 'block' : undefined);
  assert.ok(['block', 'vanilla'].includes(drops), 'bare-hand drop rules must be declared for non-reference bodies');
  return { moves: c.moves, stacks: c.inventory_stacks, drops };
}

// Ground-level walking and elevated flying targets share the same arrival assertion.
export function arrivalTarget(data, {x, y, z}, flyingY) {
  return {x, y: bodyProfile(data).moves === 'fly' ? flyingY : y, z};
}

// Bare-hand expectations for the materials exercised by the shared blocks suite.
export function bareHandDrop(data, block) {
  const drops = bodyProfile(data).drops;
  assert.ok(['minecraft:dirt', 'minecraft:stone', 'minecraft:netherrack'].includes(block),
    `no conformance drop expectation for ${block}`);
  return drops === 'block' || block === 'minecraft:dirt' ? {item: block, count: 1} : null;
}
