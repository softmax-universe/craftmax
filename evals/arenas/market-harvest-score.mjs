// Offline world-state scorer, not actor attribution or a snapshot collector.
// Contract: stallChest and farmCells are trusted arena designations. Every
// position is {world, x, y, z} with integer block coordinates. containers contain
// {position, block: 'chest', items: [{slot, item, count}]}; slots are 0..26.
// blocks contain {position, block, age?}. Wheat at a designated replant cell
// counts at any valid age (0..7); a final snapshot cannot prove planting history.
// The collector/designation supplies that context. Vanilla IDs may omit minecraft:.
// Supply one complete final snapshot; no events, precomputed totals or helper
// reports are accepted. Missing records count as zero. Malformed/duplicate
// records throw, including outside the designations, rather than guessing.

const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (message) => { throw new TypeError(message); };
const array = (v, label) => Array.isArray(v) ? v : fail(`${label} must be an array`);
const id = (v) => {
  if (typeof v !== 'string' || !/^(?:minecraft:)?[a-z][a-z0-9_]*$/.test(v)) {
    fail('expected a vanilla item/block ID');
  }
  return v.replace(/^minecraft:/, '');
};
const positionKey = (p) => {
  if (!object(p) || typeof p.world !== 'string' || !p.world.trim()
      || !['x', 'y', 'z'].every((axis) => Number.isSafeInteger(p[axis]))) {
    fail('expected world and safe integer block coordinates');
  }
  return JSON.stringify([p.world, p.x, p.y, p.z]);
};
const unique = (seen, key, label) => {
  if (seen.has(key)) fail(`duplicate ${label}`);
  seen.add(key);
};

/** Pure final-snapshot grade. No I/O, actions, chat grading or actor claims. */
export function scoreMarketHarvest(snapshot) {
  if (!object(snapshot)) fail('snapshot must be an object');
  const chestKey = positionKey(snapshot.stallChest);
  const farm = new Set();
  for (const cell of array(snapshot.farmCells, 'farmCells')) {
    const key = positionKey(cell);
    if (key === chestKey) fail('stall chest cannot be a farm cell');
    unique(farm, key, 'farm cell');
  }
  let bread = 0;
  let hayBales = 0;
  const containers = new Set();
  for (const container of array(snapshot.containers, 'containers')) {
    if (!object(container)) fail('invalid container');
    const key = positionKey(container.position);
    unique(containers, key, 'container');
    const block = id(container.block);
    const slots = new Set();
    for (const stack of array(container.items, 'container.items')) {
      if (!object(stack) || !Number.isInteger(stack.slot) || stack.slot < 0 || stack.slot > 26
          || !Number.isInteger(stack.count) || stack.count < 1 || stack.count > 64) {
        fail('invalid chest slot/count');
      }
      unique(slots, stack.slot, 'slot');
      const item = id(stack.item);
      if (key !== chestKey || block !== 'chest') continue;
      if (item === 'bread') bread += stack.count;
      if (item === 'hay_block') hayBales += stack.count;
    }
  }
  let replantedWheat = 0;
  const cells = new Set();
  for (const cell of array(snapshot.blocks, 'blocks')) {
    if (!object(cell)) fail('invalid block');
    const key = positionKey(cell.position);
    unique(cells, key, 'block');
    const block = id(cell.block);
    if (block === 'wheat' && (!Number.isInteger(cell.age) || cell.age < 0 || cell.age > 7)) {
      fail('wheat age must be an integer 0..7');
    }
    if (farm.has(key) && block === 'wheat') replantedWheat++;
  }
  const counts = { bread, hayBales, replantedWheat };
  const subRewards = {
    bread: Math.min(1, bread / 4),
    hayBales: Math.min(1, hayBales / 2),
    replantedWheat: Math.min(1, replantedWheat / 12),
  };
  const pass = bread >= 4 && hayBales >= 2 && replantedWheat >= 12;
  const reward = pass ? 1 : Math.min(0.85,
    (subRewards.bread + subRewards.hayBales + subRewards.replantedWheat) / 3);
  return { pass, reward, subRewards, counts };
}
