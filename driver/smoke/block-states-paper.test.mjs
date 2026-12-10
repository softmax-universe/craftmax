// Paper-only BlockData extension; not part of portable endpoint conformance.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from '../conformance/fixture.mjs';
import {setHand, result, blockViews, inventory, setBlock} from '../conformance/blocks-fixture.mjs';
const target = {x:4, y:78, z:0};

test('Paper explicit block states validate before effects and queries retain canonical properties', async t => {
  const f = await fixture(t);
  // The survival palette remains unchanged: logs prove placement without widening it.
  await setHand(f, 'minecraft:oak_log', 1);
  result(await f.c.act('mc.place', f.body, { ...target, block: 'minecraft:oak_log', face: 'top', state: '[axis=x]' }), 'done', 'placed');
  assert.match(await f.r.run('execute if block 4 78 0 minecraft:oak_log[axis=x]'), /Test passed/);
  await blockViews(f, target, 'minecraft:oak_log');
  await inventory(f, []);
  await setBlock(f, target, 'minecraft:air');
  for (const state of ['[facing=up]', '[bogus=true]', '[facing=north,facing=south]', 'minecraft:stone']) {
    result(await f.c.act('mc.place', f.body, { ...target, block: 'minecraft:oak_stairs', state }), 'rejected', 'bad_args');
    await blockViews(f, target, 'minecraft:air');
    await inventory(f, []);
  }
  for (const state of ['oak_stairs[facing=east,half=top,shape=inner_left]',
    'oak_door[facing=west,half=upper,open=true]', 'oak_trapdoor[facing=east,half=top,open=true]',
    'red_bed[facing=south,part=head]']) {
    // Operator fixture seeds a single cell, never simulates an action receipt.
    await f.r.run(`setblock 4 78 0 minecraft:${state}`);
    const response = await f.c.act('mc.query', f.body, { what: 'nearest_blocks' });
    const block = result(response, 'done', 'queried').blocks.find(b => b.pos.x === 4 && b.pos.y === 78 && b.pos.z === 0);
    assert.equal(block?.block, `minecraft:${state.split('[')[0]}`);
    const properties = state.split('[')[1].slice(0, -1).split(',');
    for (const property of properties) assert.ok(block.state.includes(property), JSON.stringify(block));
    assert.match(await f.r.run(`execute if block 4 78 0 ${block.state}`), /Test passed/);
  }
  assert.deepEqual(f.c.violations, []);
});

