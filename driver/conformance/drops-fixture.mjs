// Vanilla dig drops are ground items, not fabricated selected-hand inventory.
import assert from 'node:assert/strict';
import { bodyProfile } from './capabilities.mjs';
import { until, serverPos } from './fixture.mjs';
import { result, inventory } from './blocks-fixture.mjs';

export async function collectDigDrop(f, at, item, before = []) {
  if (bodyProfile(f.data).drops !== 'vanilla') return;
  const initial = await serverPos(f);
  await inventory(f, before);
  const selector = `@e[type=item,x=${at.x},y=${at.y},z=${at.z},distance=..2,limit=1]`;
  assert.match(await f.r.run(`data get entity ${selector} Item.id`), new RegExp(`"${item}"$`));
  assert.match(await f.r.run(`data get entity ${selector} Item.count`), /: 1$/);
  await until(() => f.o.entities('item').some(e => e.position.distanceTo(new e.position.constructor(at.x, at.y, at.z)) < 2 && e.metadata[8]?.itemCount === 1 && e.metadata[8]?.itemId === f.o.bot.registry.itemsByName[item.replace('minecraft:', '')].id));
  const picked = result(await f.c.act('mc.pickup', f.body), 'done', 'picked_up');
  assert.equal(picked.item, item); assert.equal(picked.count, 1);
  await until(() => !f.o.entities('item').some(e => e.position.distanceTo(new e.position.constructor(at.x, at.y, at.z)) < 2));
  assert.match(await f.r.run(`data get entity ${selector} Item`), /No entity/);
  // Leave the vacated source before testing a placement into it. This is a real
  // wire movement, not an operator teleport or an invented held drop.
  result(await f.c.act('mc.goto', f.body, { x: Math.floor(initial.x), y: Math.floor(initial.y), z: Math.floor(initial.z), r: 1 }), 'done', 'arrived');
}
