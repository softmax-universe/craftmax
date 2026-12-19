// Offline comparison only: callers supply trusted cells; no world reads or agent prose.
export const TALLY_VERSION = 1;
export const MAX_PLOT_CELLS = 4096;
const AIR = 'minecraft:air';
const MATERIAL = /^[a-z0-9_.-]{1,64}:[a-z0-9_./-]{1,128}$/;
const SHA256 = /^[a-f0-9]{64}$/;

function requireThat(ok, message) {
  if (!ok) throw new TypeError(message);
}
function record(value, label) {
  requireThat(value !== null && typeof value === 'object' && !Array.isArray(value), `${label} must be an object`);
}
function triple(value, label, positive = false) {
  requireThat(Array.isArray(value) && value.length === 3 && [value[0], value[1], value[2]].every(n =>
    Number.isSafeInteger(n) && (!positive || n > 0)), `${label} must contain three ${positive ? 'positive ' : ''}safe integers`);
}
function id(value, label) {
  requireThat(typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(value), `${label} is malformed`);
}
function parse(input, label, observed) {
  record(input, label);
  requireThat(input.schemaVersion === TALLY_VERSION, `${label} schemaVersion must be 1`);
  requireThat(input.kind === 'trusted-snapshot', `${label} must be a trusted-snapshot`);
  id(input.worldId, `${label} worldId`);
  requireThat(typeof input.worldSnapshotSha256 === 'string' && SHA256.test(input.worldSnapshotSha256), `${label} snapshot hash is malformed`);
  const plot = input.plot;
  record(plot, `${label} plot`);
  id(plot.id, `${label} plot id`);
  triple(plot.origin, `${label} origin`);
  triple(plot.dimensions, `${label} dimensions`, true);
  const volume = plot.dimensions.reduce((a, b) => a * b, 1);
  requireThat(Number.isSafeInteger(volume) && volume <= MAX_PLOT_CELLS, `${label} region exceeds ${MAX_PLOT_CELLS} cells`);
  requireThat(plot.origin.every((n, i) => Number.isSafeInteger(n + plot.dimensions[i] - 1)), `${label} region endpoint is unsafe`);
  requireThat(Array.isArray(input.cells) && input.cells.length <= volume, `${label} cells must be a bounded array`);
  const cells = new Map();
  for (const cell of input.cells) {
    record(cell, `${label} cell`);
    const xyz = [cell.x, cell.y, cell.z];
    triple(xyz, `${label} cell coordinates`);
    const local = xyz.map((n, i) => n - plot.origin[i]);
    requireThat(local.every((n, i) => n >= 0 && n < plot.dimensions[i]), `${label} cell outside plot`);
    const material = cell.material;
    requireThat((observed && material === null) || (typeof material === 'string' && MATERIAL.test(material)), `${label} material is malformed`);
    const key = local.join(',');
    requireThat(!cells.has(key), `${label} duplicate cell ${key}`);
    cells.set(key, material);
  }
  return { input, plot, volume, cells };
}

/**
 * Compare sparse expected blocks with explicit observed cells in a pinned plot.
 * Expected omission means air; observed omission/null means UNKNOWN, never air.
 * worldSnapshotSha256 identifies the common starting world, not the post-build state.
 * Trust is a caller precondition, not authentication supplied by the kind label.
 */
export function tallyConstruction(expected, observed) {
  const target = parse(expected, 'expected', false);
  const actual = parse(observed, 'observed', true);
  requireThat(expected.worldId === observed.worldId &&
    expected.worldSnapshotSha256 === observed.worldSnapshotSha256 &&
    target.plot.id === actual.plot.id &&
    target.plot.origin.every((n, i) => n === actual.plot.origin[i]) &&
    target.plot.dimensions.every((n, i) => n === actual.plot.dimensions[i]), 'world/plot provenance mismatch');
  const counts = { total: target.volume, exact: 0, matchingAir: 0, missing: 0, wrong: 0, extras: 0, unknown: 0 };
  const materials = new Map();
  function row(material) {
    if (!materials.has(material)) materials.set(material, { material, expected: 0, observed: 0, exact: 0, missing: 0, wrong: 0, extras: 0, unknown: 0 });
    return materials.get(material);
  }
  const [dx, dy, dz] = target.plot.dimensions;
  for (let x = 0; x < dx; x++) for (let y = 0; y < dy; y++) for (let z = 0; z < dz; z++) {
    const key = `${x},${y},${z}`;
    const wanted = target.cells.get(key) ?? AIR;
    const found = actual.cells.get(key) ?? null;
    if (wanted !== AIR) row(wanted).expected++;
    if (found !== null && found !== AIR) row(found).observed++;
    if (found === null) {
      counts.unknown++;
      if (wanted !== AIR) row(wanted).unknown++;
    } else if (found === wanted) {
      if (wanted === AIR) counts.matchingAir++;
      else { counts.exact++; row(wanted).exact++; }
    } else if (wanted === AIR) {
      counts.extras++; row(found).extras++;
    } else if (found === AIR) {
      counts.missing++; row(wanted).missing++;
    } else {
      counts.wrong++; row(wanted).wrong++;
    }
  }
  return {
    schemaVersion: TALLY_VERSION,
    evidence: 'offline-trusted-snapshot-comparison',
    worldId: expected.worldId,
    worldSnapshotSha256: expected.worldSnapshotSha256,
    plot: { id: target.plot.id, origin: [...target.plot.origin], dimensions: [...target.plot.dimensions] },
    counts,
    materials: [...materials.values()].sort((a, b) => a.material < b.material ? -1 : a.material > b.material ? 1 : 0),
  };
}
