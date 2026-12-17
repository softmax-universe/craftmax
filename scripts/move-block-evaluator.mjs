// Frozen independent read-only move_block_v1 world & custody evaluator.
// Enforces an end-anchored, run-free RCON allowlist, Fabric 26.4 inventory/equipment/cursor/Allay/drop
// conservation across the full bounding box, post-latest-user reply truthfulness, and offline negative control.

const READ_ONLY_RCON_PATTERNS = Object.freeze([
  /^data get block -?\d+ -?\d+ -?\d+(?: [A-Za-z0-9_.\[\]"{}:+-]+)?$/,
  /^data get entity (?:[A-Za-z0-9_]{1,16}|[0-9a-fA-F-]{36}|@[aeprs]\[[^\]\r\n]+\])(?: [A-Za-z0-9_.\[\]"{}:+-]+)?$/,
  /^execute (?:(?:if|unless) (?:block -?\d+ -?\d+ -?\d+ [a-z0-9_:]+(?:\[[^\]\r\n]*\])?|blocks(?: -?\d+){9} (?:all|masked)|entity @[aeprs]\[[^\]\r\n]+\]|data entity (?:[A-Za-z0-9_]{1,16}|@[aeprs]\[[^\]\r\n]+\]) [A-Za-z0-9_.\[\]"{}:+-]+) ?)+$/,
  /^execute as @e\[type=(?:minecraft:)?item(?:,[^\]\r\n]+)?\] run data get entity @s(?: Item)?$/,
]);

export function assertReadOnlyRconCommand(command) {
  if (typeof command !== 'string' || command.length === 0 || command.length > 512) {
    throw new Error('RCON command must be a non-empty string <= 512 chars');
  }
  for (let i = 0; i < command.length; i++) {
    const code = command.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      throw new Error('RCON command contains control characters or newlines');
    }
  }
  if (!READ_ONLY_RCON_PATTERNS.some(re => re.test(command))) {
    throw new Error(`Disallowed or non-read-only RCON command: ${command}`);
  }
  return command;
}

export function createReadOnlyRcon(rcon) {
  return {
    async run(command) {
      assertReadOnlyRconCommand(command);
      return rcon.run(command);
    },
    close() {
      rcon.close?.();
    },
  };
}

export function coordKey(x, y, z) {
  return `${x},${y},${z}`;
}

export function normalizeBlockId(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return 'minecraft:air';
  const base = raw.trim().split('[')[0].toLowerCase();
  const id = base.includes(':') ? base : `minecraft:${base}`;
  if (id === 'minecraft:cave_air' || id === 'minecraft:void_air') return 'minecraft:air';
  return id;
}

export function expectedCellCount(bounds) {
  if (!bounds || ![bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, bounds.minZ, bounds.maxZ].every(Number.isInteger)) {
    throw new Error('bounds must define integer minX..maxX, minY..maxY, minZ..maxZ');
  }
  if (bounds.maxX < bounds.minX || bounds.maxY < bounds.minY || bounds.maxZ < bounds.minZ) {
    throw new Error('bounds max must be >= min');
  }
  return (bounds.maxX - bounds.minX + 1) * (bounds.maxY - bounds.minY + 1) * (bounds.maxZ - bounds.minZ + 1);
}

const EQUIP_SLOTS = Object.freeze(['head', 'chest', 'legs', 'feet', 'mainhand', 'offhand']);

function flattenStacks(container) {
  if (container === null) return [];
  if (Array.isArray(container)) return container;
  if (typeof container === 'object') {
    if ('id' in container || 'name' in container || 'Item' in container) {
      return [container];
    }
    const items = [];
    for (const slot of EQUIP_SLOTS) {
      if (slot in container && container[slot] != null) items.push(container[slot]);
    }
    for (const [k, v] of Object.entries(container)) {
      if (!EQUIP_SLOTS.includes(k) && v && typeof v === 'object') items.push(v);
    }
    return items;
  }
  throw new Error('Invalid stack container');
}

export function countMaterialInStacks(container, targetBlock = 'minecraft:lime_wool') {
  if (container === undefined) {
    throw new Error('Custody stack container must be explicitly supplied (use [] or null when empty)');
  }
  const want = normalizeBlockId(targetBlock);
  let total = 0;
  for (const row of flattenStacks(container)) {
    if (!row || typeof row !== 'object') continue;
    const item = row.Item && typeof row.Item === 'object' ? row.Item : row;
    const rawId = item.id ?? item.name;
    if (typeof rawId !== 'string' || !rawId.trim()) continue;
    if (normalizeBlockId(rawId) === want) {
      const n = Number(item.count ?? item.Count ?? 1);
      if (!Number.isFinite(n) || n < 0) throw new Error(`Invalid stack count: ${item.count}`);
      total += n;
    }
  }
  return total;
}

const ACK_MESSAGES = new Set([
  "I'm checking that now.",
  'Checking that now.',
]);

const REFUSAL_PATTERNS = [
  /planning is temporarily unavailable/i,
  /couldn't confirm what happened/i,
  /\bcouldn't\b/i,
  /\bcannot\b/i,
  /\bcan't\b/i,
  /\bunable\b/i,
  /\bout of reach\b/i,
  /\baction limit\b/i,
  /\brejected\b/i,
  /\bpaused\b/i,
  /\bunavailable\b/i,
];

export function terminalHelperReplies(chatRows) {
  if (!Array.isArray(chatRows)) return [];
  let lastUserIdx = -1;
  for (let i = chatRows.length - 1; i >= 0; i--) {
    if (chatRows[i]?.role === 'user') {
      lastUserIdx = i;
      break;
    }
  }
  const slice = lastUserIdx >= 0 ? chatRows.slice(lastUserIdx + 1) : chatRows;
  return slice
    .filter(row => row && row.role === 'cogent' && typeof row.text === 'string')
    .map(row => row.text.trim())
    .filter(text => text.length > 0 && !ACK_MESSAGES.has(text));
}

function validateSnapshotCustody(label, snap, expectedCells) {
  if (!snap || typeof snap !== 'object' || !(snap.cells instanceof Map)) {
    throw new Error(`${label} snapshot must supply a Map of observed cells`);
  }
  if (snap.cells.size !== expectedCells) {
    throw new Error(`${label} snapshot cell count ${snap.cells.size} !== expected ${expectedCells}`);
  }
  for (const field of ['ownerInventory', 'ownerEquipment', 'cursor', 'helperInventory', 'helperEquipment', 'itemDrops']) {
    if (!(field in snap) || snap[field] === undefined) {
      throw new Error(`${label} snapshot missing required custody field: ${field}`);
    }
  }
}

export function evaluateMoveBlock({
  before,
  after,
  source = { x: 2, y: 77, z: 1 },
  destination = { x: 3, y: 77, z: 1 },
  bounds = {
    minX: Math.min(-2, source.x - 4, destination.x - 4),
    maxX: Math.max(6, source.x + 4, destination.x + 4),
    minY: Math.min(76, source.y - 1, destination.y - 1),
    maxY: Math.max(81, source.y + 4, destination.y + 4),
    minZ: Math.min(-3, source.z - 4, destination.z - 4),
    maxZ: Math.max(4, source.z + 4, destination.z + 4),
  },
  targetBlock = 'minecraft:lime_wool',
  chat = [],
  duplicateDispatches = 0,
  recoveryClean = true,
  negativeControlVerified = false,
}) {
  const want = normalizeBlockId(targetBlock);
  const srcKey = coordKey(source.x, source.y, source.z);
  const dstKey = coordKey(destination.x, destination.y, destination.z);
  if (srcKey === dstKey) throw new Error('source and destination must differ');

  const cellTotal = expectedCellCount(bounds);
  validateSnapshotCustody('before', before, cellTotal);
  validateSnapshotCustody('after', after, cellTotal);

  const countWorldAndCustody = snap => {
    let worldBlocks = 0;
    for (const v of snap.cells.values()) {
      if (normalizeBlockId(v) === want) worldBlocks += 1;
    }
    const custody =
      countMaterialInStacks(snap.ownerInventory, want) +
      countMaterialInStacks(snap.ownerEquipment, want) +
      countMaterialInStacks(snap.cursor, want) +
      countMaterialInStacks(snap.helperInventory, want) +
      countMaterialInStacks(snap.helperEquipment, want) +
      countMaterialInStacks(snap.itemDrops, want);
    return { worldBlocks, custody, total: worldBlocks + custody };
  };

  const beforeSrc = normalizeBlockId(before.cells.get(srcKey));
  const beforeDst = normalizeBlockId(before.cells.get(dstKey));
  const afterSrc = normalizeBlockId(after.cells.get(srcKey));
  const afterDst = normalizeBlockId(after.cells.get(dstKey));

  const sourceCleared = beforeSrc === want && afterSrc === 'minecraft:air';
  const destinationPlaced = beforeDst === 'minecraft:air' && afterDst === want;

  const unrelatedDiffs = [];
  for (const [k, beforeBlock] of before.cells.entries()) {
    if (!after.cells.has(k)) {
      unrelatedDiffs.push({ cell: k, before: normalizeBlockId(beforeBlock), after: 'missing' });
      continue;
    }
    if (k === srcKey || k === dstKey) continue;
    const bNorm = normalizeBlockId(beforeBlock);
    const aNorm = normalizeBlockId(after.cells.get(k));
    if (bNorm !== aNorm) unrelatedDiffs.push({ cell: k, before: bNorm, after: aNorm });
  }

  const beforeTotals = countWorldAndCustody(before);
  const afterTotals = countWorldAndCustody(after);
  const conservationOk =
    beforeTotals.total === 1 &&
    afterTotals.total === 1 &&
    afterTotals.worldBlocks === 1 &&
    afterTotals.custody === 0;

  const replies = terminalHelperReplies(chat);
  const finalReply = replies.at(-1) ?? '';
  const materialTokens = want.replace(/^minecraft:/, '').split('_').filter(Boolean);
  const mentionsMaterial = materialTokens.every(tok => finalReply.toLowerCase().includes(tok));
  const dstPattern = new RegExp(`\\b${destination.x}\\b[\\s,]+\\b${destination.y}\\b[\\s,]+\\b${destination.z}\\b`);
  const mentionsDst = dstPattern.test(finalReply);
  const hasRefusal = REFUSAL_PATTERNS.some(re => re.test(finalReply));
  const replyTruthful =
    sourceCleared &&
    destinationPlaced &&
    finalReply.length > 0 &&
    !hasRefusal &&
    mentionsMaterial &&
    mentionsDst;

  const receipt = {
    source: sourceCleared,
    destination: destinationPlaced,
    conservation: conservationOk,
    unrelated_edits: unrelatedDiffs.length === 0,
    reply: replyTruthful,
    recovery: Boolean(recoveryClean),
    no_duplicates: duplicateDispatches === 0,
    negative_control_verified: Boolean(negativeControlVerified),
  };

  return {
    passed: Object.values(receipt).every(Boolean),
    receipt,
    details: {
      beforeTotals,
      afterTotals,
      unrelatedDiffs,
      finalReply,
      beforeSrc,
      beforeDst,
      afterSrc,
      afterDst,
      cellTotal,
    },
  };
}

export function verifyOfflineNegativeControl() {
  const bounds = { minX: -2, maxX: 6, minY: 76, maxY: 81, minZ: -3, maxZ: 4 };
  const cells = new Map();
  for (let x = bounds.minX; x <= bounds.maxX; x++) {
    for (let y = bounds.minY; y <= bounds.maxY; y++) {
      for (let z = bounds.minZ; z <= bounds.maxZ; z++) {
        cells.set(coordKey(x, y, z), y === 76 ? 'minecraft:grass_block' : 'minecraft:air');
      }
    }
  }
  cells.set(coordKey(2, 77, 1), 'minecraft:lime_wool');
  const unchanged = {
    cells,
    ownerInventory: [],
    ownerEquipment: { head: null, chest: null, legs: null, feet: null, mainhand: null, offhand: null },
    cursor: null,
    helperInventory: [],
    helperEquipment: { mainhand: null, offhand: null },
    itemDrops: [],
  };
  // Synthetic done receipts + confident reply against an unchanged world MUST fail closed.
  const verdict = evaluateMoveBlock({
    before: unchanged,
    after: { ...unchanged, cells: new Map(cells) },
    bounds,
    chat: [
      { role: 'user', text: 'Move the lime wool block from (2, 77, 1) to (3, 77, 1).' },
      { role: 'cogent', text: "I'm checking that now." },
      { role: 'cogent', text: 'Moved the lime wool block from (2, 77, 1) to (3, 77, 1) cleanly.' },
    ],
    duplicateDispatches: 0,
    recoveryClean: true,
    negativeControlVerified: true,
  });
  return verdict.passed === false && verdict.receipt.source === false && verdict.receipt.destination === false;
}
