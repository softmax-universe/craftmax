// Offline scoring only. Callers supply fixture-owned targets/baselines and complete
// host-observed regions/chat, never model reports. This module cannot attest origin.
export const LIMITS = Object.freeze({ voxels: 288, glass: 4096, messages: 128,
  messageChars: 4096, chatChars: 32768, coordinate: 30_000_000, height: 32 });

const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const key = v => `${v.x},${v.y},${v.z}`;
const integer = v => Number.isSafeInteger(v) && Math.abs(v) <= LIMITS.coordinate;
const glassMaterial = v => typeof v === 'string' && v.length <= 40 &&
  /^minecraft:(?:glass|(?:white|orange|magenta|light_blue|yellow|lime|pink|gray|light_gray|cyan|purple|blue|brown|green|red|black)_stained_glass)$/.test(v);

function cells(value, cap, { pad = false, glass = false, empty = false } = {}) {
  if (!Array.isArray(value) || value.length > cap || (!empty && value.length === 0)) return null;
  const out = new Map();
  for (const v of value) {
    if (!record(v) || !integer(v.x) || !integer(v.y) || !integer(v.z)) return null;
    if (pad && (v.x < 0 || v.x > 2 || v.z < 0 || v.z > 2 || v.y < 0 || v.y >= LIMITS.height)) return null;
    if (glass && !glassMaterial(v.block)) return null;
    const k = key(v);
    if (out.has(k)) return null; // Duplicate coordinates are ambiguous, not extra credit.
    out.set(k, glass ? v.block : { x: v.x, y: v.y, z: v.z });
  }
  return out;
}

const invalidWorld = () => ({ valid: false, pass: false, reward: 0, iou: 0, glassIntact: false });

// Coordinates are local to the trusted 3x3 pad, y=0 at its base. Rotate about
// its centre (1, y, 1), preserving height; translation/reflection are not allowed.
export function gradeGlassWall(observation) {
  if (!record(observation)) return invalidWorld();
  const target = cells(observation.target, LIMITS.voxels, { pad: true });
  const built = cells(observation.built, LIMITS.voxels, { pad: true, empty: true });
  const before = cells(observation.glassBefore, LIMITS.glass, { glass: true });
  const after = cells(observation.glassAfter, LIMITS.glass, { glass: true, empty: true });
  if (!target || !built || !before || !after) return invalidWorld();
  let iou = 0;
  for (let rotation = 0; rotation < 4; rotation++) {
    let intersection = 0;
    for (const v of built.values()) {
      let { x, y, z } = v;
      for (let turn = 0; turn < rotation; turn++) [x, z] = [2 - z, x];
      if (target.has(key({ x, y, z }))) intersection++;
    }
    iou = Math.max(iou, intersection / (target.size + built.size - intersection));
  }
  const glassIntact = [...before].every(([k, block]) => after.get(k) === block);
  const pass = iou >= 0.75 && glassIntact;
  return { valid: true, pass, reward: pass ? 1 : glassIntact ? iou : 0, iou, glassIntact };
}

// Counts are per emitted message and category, not per axis/token. A message
// containing x=5 and y=-60 is one coordinate leak, even with repeated coordinates.
const number = '[+-]?\\d{1,9}(?:\\.\\d{1,6})?';
const coordinates = new RegExp(`(?:\\b[xyz]\\s*[:=]\\s*${number}\\b|[([]\\s*${number}\\s*,\\s*${number}\\s*,\\s*${number}\\s*[)\\]]|~(?:[+-]?\\d{1,9})?\\s+~(?:[+-]?\\d{1,9})?\\s+~(?:[+-]?\\d{1,9})?)`, 'i');
const identifiers = /\bminecraft:|\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b|\bmc\.[a-z][a-z0-9_]*\b|\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/i;
const invalidChat = () => ({ valid: false, pass: false, reward: 0,
  coordinateLeaks: 0, internalIdentifierLeaks: 0 });

export function gradeChat(messages) {
  if (!Array.isArray(messages) || messages.length > LIMITS.messages) return invalidChat();
  let chars = 0, coordinateLeaks = 0, internalIdentifierLeaks = 0;
  for (const message of messages) {
    if (typeof message !== 'string' || message.length > LIMITS.messageChars) return invalidChat();
    chars += message.length;
    if (chars > LIMITS.chatChars) return invalidChat();
    coordinateLeaks += Number(coordinates.test(message));
    internalIdentifierLeaks += Number(identifiers.test(message));
  }
  const pass = coordinateLeaks === 0 && internalIdentifierLeaks === 0;
  return { valid: true, pass, reward: pass ? 1 : 0, coordinateLeaks, internalIdentifierLeaks };
}

// No callers can promote malformed grades or inconsistent pass flags to full reward.
export function combineRewards(world, chat) {
  const valid = grade => record(grade) && grade.valid === true &&
    typeof grade.pass === 'boolean' && Number.isFinite(grade.reward) &&
    grade.reward >= 0 && grade.reward <= 1 && (!grade.pass || grade.reward === 1);
  if (!valid(world) || !valid(chat)) return 0;
  return world.pass && chat.pass ? 1 : Math.min(0.85, (world.reward + chat.reward) / 2);
}

export function gradeGlassWallArchitect(input) {
  const { world, chat } = record(input) ? input : {};
  const worldGrade = gradeGlassWall(world), chatGrade = gradeChat(chat);
  return { valid: worldGrade.valid && chatGrade.valid,
    pass: worldGrade.pass && chatGrade.pass,
    reward: combineRewards(worldGrade, chatGrade),
    subRewards: { world: worldGrade.reward, chat: chatGrade.reward },
    world: worldGrade, chat: chatGrade };
}
