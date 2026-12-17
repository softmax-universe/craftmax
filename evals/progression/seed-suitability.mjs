#!/usr/bin/env node
// Offline availability only. The caller, not this file, authenticates survey sources.
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const LIMITS = Object.freeze({ bytes: 8 * 1024 * 1024, cells: 100000, surveys: 64, radius: 64 });
const RESOURCES = ['tree', 'stone', 'iron', 'diamond'];
const HEIGHTS = { 'minecraft:overworld': [-64, 319], 'minecraft:the_nether': [0, 255], 'minecraft:the_end': [0, 255] };
const fail = message => { throw new TypeError(message); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function keys(value, expected, label) {
  if (!object(value) || Object.keys(value).sort().join(',') !== [...expected].sort().join(',')) fail(`invalid ${label} fields`);
}
function text(value, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_.:/-]{1,128}$/.test(value)) fail(`invalid ${label}`);
}
function seed(value) {
  if (typeof value !== 'string' || !/^(0|-?[1-9][0-9]{0,18})$/.test(value) ||
      BigInt(value) < -(2n ** 63n) || BigInt(value) >= 2n ** 63n) fail('invalid signed 64-bit seed string');
}
function point(value, dimension) {
  keys(value, ['x', 'y', 'z'], 'point');
  const [low, high] = HEIGHTS[dimension];
  for (const axis of ['x', 'y', 'z']) {
    const n = value[axis];
    if (!Number.isSafeInteger(n) || n < (axis === 'y' ? low : -30000000) ||
        n > (axis === 'y' ? high : 30000000)) fail('coordinate out of bounds');
  }
}
const cellKey = p => `${p.x},${p.y},${p.z}`;
const inside = (p, box) => ['x', 'y', 'z'].every(a => p[a] >= box.min[a] && p[a] <= box.max[a]);
function validatePolicy(p) {
  keys(p, ['sourceRevision', 'surveySource', 'dimension', 'radii', 'splits'], 'policy');
  if (typeof p.sourceRevision !== 'string' || !/^[a-f0-9]{40}([a-f0-9]{24})?$/.test(p.sourceRevision)) fail('invalid source revision');
  text(p.surveySource, 'survey source');
  if (typeof p.dimension !== 'string' || !Object.hasOwn(HEIGHTS, p.dimension)) fail('invalid policy dimension');
  keys(p.radii, RESOURCES, 'radii');
  for (const r of RESOURCES) if (!Number.isInteger(p.radii[r]) || p.radii[r] < 0 || p.radii[r] > LIMITS.radius) fail('invalid radius');
  keys(p.splits, ['practice', 'heldOut'], 'splits');
  const membership = new Map();
  for (const split of ['practice', 'heldOut']) {
    if (!Array.isArray(p.splits[split]) || p.splits[split].length > LIMITS.surveys) fail('invalid split size');
    for (const s of p.splits[split]) {
      seed(s);
      if (membership.has(s)) fail('duplicate seed or split overlap');
      membership.set(s, split);
    }
  }
  return membership;
}
function validateSurvey(s) {
  keys(s, ['seed', 'sourceRevision', 'surveySource', 'surveyId', 'dimension', 'spawn', 'coverage', 'cells'], 'survey');
  seed(s.seed); text(s.sourceRevision, 'survey revision'); text(s.surveySource, 'survey source'); text(s.surveyId, 'survey id');
  if (typeof s.dimension !== 'string' || !Object.hasOwn(HEIGHTS, s.dimension)) fail('invalid survey dimension');
  point(s.spawn, s.dimension);
  keys(s.coverage, ['min', 'max', 'complete'], 'coverage');
  point(s.coverage.min, s.dimension); point(s.coverage.max, s.dimension);
  if (typeof s.coverage.complete !== 'boolean') fail('invalid completeness');
  let volume = 1;
  for (const axis of ['x', 'y', 'z']) {
    const width = s.coverage.max[axis] - s.coverage.min[axis] + 1;
    if (width < 1) fail('reversed coverage');
    volume *= width;
  }
  if (volume > LIMITS.cells || !Array.isArray(s.cells) || s.cells.length > LIMITS.cells) fail('oversized survey');
  const seen = new Set();
  for (const c of s.cells) {
    keys(c, ['position', 'dimension', 'resource', 'reachable'], 'cell');
    if (c.dimension !== s.dimension) fail('cell dimension mismatch');
    point(c.position, s.dimension);
    if (!inside(c.position, s.coverage)) fail('cell outside coverage');
    if (![...RESOURCES, 'other'].includes(c.resource)) fail('invalid cell resource');
    if (c.reachable !== null && typeof c.reachable !== 'boolean') fail('invalid reachability');
    const key = cellKey(c.position);
    if (seen.has(key)) fail('duplicate or conflicting cell');
    seen.add(key);
  }
  return s.coverage.complete && seen.size === volume;
}

/** Grade already-authenticated surveys against a separately trusted policy. No I/O. */
export function gradeSeedSuitability(input) {
  keys(input, ['version', 'policy', 'surveys'], 'document');
  if (input.version !== 1) fail('unsupported version');
  const p = input.policy;
  const membership = validatePolicy(p);
  if (!Array.isArray(input.surveys) || input.surveys.length > LIMITS.surveys) fail('invalid survey count');
  if (input.surveys.reduce((n, s) => n + (Array.isArray(s?.cells) ? s.cells.length : 0), 0) > LIMITS.cells) fail('oversized total cells');
  const seeds = new Set(), ids = new Set();
  const results = Array.from(input.surveys).map(s => {
    const complete = validateSurvey(s);
    if (seeds.has(s.seed) || ids.has(s.surveyId)) fail('duplicate survey seed or id');
    seeds.add(s.seed); ids.add(s.surveyId);
    const pins = [];
    if (s.sourceRevision !== p.sourceRevision) pins.push('source_revision_mismatch');
    if (s.surveySource !== p.surveySource) pins.push('survey_source_mismatch');
    if (s.dimension !== p.dimension) pins.push('dimension_mismatch');
    if (!membership.has(s.seed)) pins.push('seed_not_in_split');
    const checks = Object.fromEntries(RESOURCES.map(resource => {
      const radius = p.radii[resource];
      // A complete box must enclose the whole sphere, clipped to world limits.
      const [lowY, highY] = HEIGHTS[s.dimension];
      const covered = ['x', 'y', 'z'].every(a =>
        s.coverage.min[a] <= Math.max(a === 'y' ? lowY : -30000000, s.spawn[a] - radius) &&
        s.coverage.max[a] >= Math.min(a === 'y' ? highY : 30000000, s.spawn[a] + radius));
      if (pins.length || !complete || !covered) return [resource, {
        status: 'unknown', reason: pins.length ? 'untrusted_pins' : !complete ? 'incomplete_coverage' : 'insufficient_coverage',
      }];
      const candidates = s.cells.filter(c => c.resource === resource &&
        ['x', 'y', 'z'].reduce((n, a) => n + (c.position[a] - s.spawn[a]) ** 2, 0) <= radius ** 2);
      // Tree presence is sufficient; other resources require source-asserted reach.
      const witness = candidates.find(c => resource === 'tree' || c.reachable === true);
      if (witness) return [resource, { status: 'accepted', reason: 'available', witness: { ...witness.position } }];
      if (resource !== 'tree' && candidates.some(c => c.reachable === null))
        return [resource, { status: 'unknown', reason: 'reachability_unknown' }];
      return [resource, { status: 'rejected', reason: candidates.length ? 'not_reachable' : 'absent_within_radius' }];
    }));
    const statuses = Object.values(checks).map(c => c.status);
    const status = statuses.includes('rejected') ? 'rejected' : statuses.includes('unknown') ? 'unknown' : 'accepted';
    return { seed: s.seed, split: membership.get(s.seed) ?? null, sourceRevision: s.sourceRevision,
      surveySource: s.surveySource, surveyId: s.surveyId, dimension: s.dimension,
      spawn: { ...s.spawn }, coverage: structuredClone(s.coverage), complete, status, reasons: pins,
      checks, evidence: 'offline_trusted_survey_only', played: false };
  });
  return { version: 1, policy: structuredClone(p), results };
}

export async function readBoundedJson(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    if (!(await file.stat()).isFile()) fail('input must be a regular file');
    const buffer = Buffer.alloc(LIMITS.bytes + 1);
    let total = 0;
    while (total < buffer.length) {
      const { bytesRead } = await file.read(buffer, total, buffer.length - total, null);
      if (!bytesRead) break;
      total += bytesRead;
    }
    if (total > LIMITS.bytes) fail('oversized input');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, total)));
  } finally { await file.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3 || process.argv[2].startsWith('-')) fail('usage: seed-suitability.mjs INPUT.json');
    console.log(JSON.stringify(gradeSeedSuitability(await readBoundedJson(process.argv[2]))));
  } catch {
    // Never echo arbitrary source text, file paths, credentials or parser excerpts.
    console.error('seed-suitability: invalid input or unreadable regular file');
    process.exitCode = 2;
  }
}
