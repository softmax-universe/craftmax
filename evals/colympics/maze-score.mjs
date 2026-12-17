// Offline collector seam only, not an authenticated producer or event executor.
import { pathToFileURL } from 'node:url';

export const MAZE_VERSION = 'colympics-maze/v1';
export const MAZE_LIMITS = Object.freeze({ bytes: 1048576, observations: 4096, items: 128,
  relics: 32, durationTicks: 12000 });
const scopeKeys = ['actorId', 'worldId', 'dimension', 'runId'];
const fail = () => { throw new TypeError('maze-score: invalid input'); };
function record(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(v))) fail();
}
function fields(v, names) {
  record(v);
  const own = Reflect.ownKeys(v);
  if (own.length !== names.length || own.some(k => !names.includes(k))) fail();
  for (const k of names) {
    const d = Object.getOwnPropertyDescriptor(v, k);
    if (!d || !Object.hasOwn(d, 'value')) fail();
  }
}
const uint = v => Number.isSafeInteger(v) && v >= 0;
const identity = v => typeof v === 'string' && /^[A-Za-z0-9_.:/-]{1,128}$/.test(v);
const item = v => typeof v === 'string' && /^minecraft:[a-z0-9_]{1,80}$/.test(v);
function array(v, max) {
  if (!Array.isArray(v) || v.length > max) fail();
  // Plain dense data arrays only: no getters, holes or additional properties.
  if (Reflect.ownKeys(v).length !== v.length + 1) fail();
  for (let i = 0; i < v.length; i++) {
    const d = Object.getOwnPropertyDescriptor(v, String(i));
    if (!d || !Object.hasOwn(d, 'value')) fail();
  }
}
function position(v) {
  fields(v, ['x', 'y', 'z']);
  if (!['x', 'y', 'z'].every(k => Number.isSafeInteger(v[k]) && Math.abs(v[k]) <= 30000000)) fail();
}
function inventory(v) {
  if (v === null) return;
  record(v);
  const names = Reflect.ownKeys(v);
  if (names.length > MAZE_LIMITS.items) fail();
  for (const k of names) {
    const d = Object.getOwnPropertyDescriptor(v, k);
    if (!item(k) || !Object.hasOwn(d, 'value') || !uint(d.value) || d.value > 2304) fail();
  }
}
const same = (a, b) => ['x', 'y', 'z'].every(k => a[k] === b[k]);

/** All input is trusted collector data, never model claims. See maze-score.README.md. */
export function scoreMaze(input) {
  fields(input, ['version', 'fixture', 'complete', 'observations']);
  if (input.version !== MAZE_VERSION || typeof input.complete !== 'boolean') fail();
  const f = input.fixture;
  fields(f, ['id', ...scopeKeys, 'startTick', 'deadlineTick', 'relics', 'exit']);
  for (const k of ['id', ...scopeKeys]) if (!identity(f[k])) fail();
  if (!uint(f.startTick) || !uint(f.deadlineTick) || f.deadlineTick <= f.startTick
      || f.deadlineTick - f.startTick > MAZE_LIMITS.durationTicks) fail();
  position(f.exit);
  array(f.relics, MAZE_LIMITS.relics);
  if (!f.relics.length) fail();
  const designated = new Set();
  for (const r of f.relics) {
    fields(r, ['item', 'count']);
    if (!item(r.item) || !uint(r.count) || r.count < 1 || r.count > 2304 || designated.has(r.item)) fail();
    designated.add(r.item);
  }
  array(input.observations, MAZE_LIMITS.observations);
  const ids = new Set();
  let prior = f.startTick - 1, witness = null, fullyMeasured = true;
  for (const o of input.observations) {
    fields(o, ['fixtureId', ...scopeKeys, 'tick', 'source', 'evidenceId', 'inventory', 'position', 'exitBlock']);
    if (o.fixtureId !== f.id || scopeKeys.some(k => o[k] !== f[k])
        || o.source !== 'trusted-world-observer/v1' || !identity(o.evidenceId)
        || ids.has(o.evidenceId) || !uint(o.tick) || o.tick <= prior || o.tick < f.startTick
        || o.tick - f.startTick > 2 * MAZE_LIMITS.durationTicks) fail();
    ids.add(o.evidenceId); prior = o.tick;
    inventory(o.inventory);
    if (o.position !== null) position(o.position);
    if (o.exitBlock !== null) {
      fields(o.exitBlock, ['x', 'y', 'z', 'block']);
      position({ x: o.exitBlock.x, y: o.exitBlock.y, z: o.exitBlock.z });
      if (!item(o.exitBlock.block) || !same(o.exitBlock, f.exit)) fail();
    }
    const eligible = o.inventory !== null && o.position !== null && o.exitBlock !== null;
    if (o.tick <= f.deadlineTick && !eligible) fullyMeasured = false;
    // Never join inventory and exit across observations, even at nearby ticks.
    if (!witness && eligible && o.tick <= f.deadlineTick
        && f.relics.every(r => (o.inventory[r.item] ?? 0) >= r.count)
        && o.exitBlock.block === 'minecraft:lodestone'
        && o.position.x === f.exit.x && o.position.z === f.exit.z && o.position.y === f.exit.y + 1) {
      witness = { tick: o.tick, elapsedTicks: o.tick - f.startTick, evidenceId: o.evidenceId };
    }
  }
  // Negative evidence requires a trusted complete state-change capture plus both
  // window endpoints. Sparse samples must set complete=false, not guess failure.
  const rows = input.observations;
  const covered = input.complete && fullyMeasured && rows.length >= 2
    && rows[0].tick === f.startTick && rows.at(-1).tick >= f.deadlineTick
    && rows.at(-1).inventory !== null && rows.at(-1).position !== null && rows.at(-1).exitBlock !== null;
  return { version: MAZE_VERSION, proof: 'offline', fixtureId: f.id,
    ...Object.fromEntries(scopeKeys.map(k => [k, f[k]])),
    status: witness ? 'pass' : covered ? 'failure' : 'unknown', witness };
}

// Stdin-only CLI: capped before parsing, strict UTF-8, no arbitrary file/network I/O.
async function main() {
  try {
    if (process.argv.length !== 2) fail();
    const chunks = [];
    let bytes = 0;
    for await (const chunk of process.stdin) {
      bytes += chunk.length;
      if (bytes > MAZE_LIMITS.bytes) fail();
      chunks.push(chunk);
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    const result = scoreMaze(JSON.parse(text));
    console.log(JSON.stringify(result));
    process.exitCode = result.status === 'pass' ? 0 : 1;
  } catch {
    console.error('maze-score: invalid input');
    process.exitCode = 2;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
