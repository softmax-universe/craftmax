// Operator-only fixture layout. Never grants an adapter mutation capability.
import assert from 'node:assert/strict';
import { bodyProfile } from './capabilities.mjs';

export function storageSlots(data) {
  const { stacks } = bodyProfile(data);
  if (data.kind === 'allay') {
    assert.equal(stacks, 1, 'reference allay fixture has one hand slot');
    return [{ command: 'weapon.mainhand', path: 'equipment.mainhand' }];
  }
  assert.equal(stacks, 36, 'player fixture requires the declared 36-slot inventory');
  // Wire/upstream order: protocol slots 9..35 (main), then 36..44 (hotbar).
  return Array.from({ length: 36 }, (_, i) => ({
    command: i < 27 ? `inventory.${i}` : `hotbar.${i - 27}`,
    path: `Inventory[{Slot:${i < 27 ? i + 9 : i - 27}b}]`,
  }));
}
export function fullInventory(data, held) {
  return storageSlots(data).map(() => structuredClone(held));
}
export function stackList(stacks) {
  return stacks.filter(Boolean).map(({ item, count }) => ({ item, count }))
    .sort((a, b) => a.item.localeCompare(b.item) || a.count - b.count);
}
export function validLayout(data, layout) {
  const slots = storageSlots(data);
  assert.equal(layout.length, slots.length, 'provide every storage slot, null for empty');
  for (const s of layout) if (s !== null) {
    assert.match(s.item, /^[a-z0-9_.-]+:[a-z0-9_./-]+$/);
    assert.ok(Number.isInteger(s.count) && s.count >= 1 && s.count <= 64);
  }
  return slots;
}
// Separate scalar paths avoid truncated whole-Inventory SNBT and nested component
// text being mistaken for the actual item id/count. Unknown responses fail closed.
export async function readStorage(r, uuid, data) {
  assert.match(uuid, /^[0-9a-f-]{36}$/i);
  const out = [];
  for (const { path } of storageSlots(data)) {
    const id = await r.run(`data get entity ${uuid} ${path}.id`);
    if (/Found no elements matching/.test(id)) continue;
    const item = id.match(/has the following entity data: "([a-z0-9_.-]+:[a-z0-9_./-]+)"$/)?.[1];
    assert.ok(item, `unrecognized item response: ${id}`);
    const text = await r.run(`data get entity ${uuid} ${path}.count`);
    const count = Number(text.match(/has the following entity data: (\d+)$/)?.[1]);
    assert.ok(Number.isInteger(count) && count > 0 && count <= 64, `unrecognized count response: ${text}`);
    out.push({ item, count });
  }
  return stackList(out);
}
export async function writeStorage(r, uuid, data, layout) {
  assert.match(uuid, /^[0-9a-f-]{36}$/i);
  const slots = validLayout(data, layout); // Validate the entire layout before any write.
  for (const [i, slot] of slots.entries()) {
    const s = layout[i];
    const reply = await r.run(`item replace entity ${uuid} ${slot.command} with ${s ? `${s.item} ${s.count}` : 'minecraft:air'}`);
    assert.match(reply, /Replaced|No changes/, reply);
  }
}
