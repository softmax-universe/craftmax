// Offline aggregate only: caller-authenticated observer exports, not physical qualification.
import { openSync, closeSync, readSync, readdirSync, lstatSync, constants, fstatSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const manifest = JSON.parse(readFileSync(new URL('./crafter-achievements.json', import.meta.url), 'utf8'));
export const ACHIEVEMENT_SCHEMA = manifest.schema;
export const ACHIEVEMENT_IDS = Object.freeze([...manifest.achievements]);
export const EPISODE_SCHEMA = 'craftmax.crafter-episode.v1';
export const MAX_EPISODES = 1000;
export const MAX_FILE_BYTES = 128 * 1024;
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const REVISION = /^[a-f0-9]{40}$/;
const tick = value => Number.isSafeInteger(value) && value >= 0;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = message => { throw new TypeError(message); };
const keys = (value, expected, label) => {
  if (!object(value) || Object.keys(value).length !== expected.length ||
      expected.some(key => !Object.hasOwn(value, key))) fail(`invalid ${label} fields`);
};
if (manifest.schema !== 'craftmax.crafter-achievements.v1' || ACHIEVEMENT_IDS.length !== 18 ||
    new Set(ACHIEVEMENT_IDS).size !== 18 || ACHIEVEMENT_IDS.some(id => !ID.test(id))) {
  throw new Error('invalid frozen Crafter manifest');
}

// Pure, fail closed. Trust is supplied out of band, never read from the episode.
export function scoreCrafter(episodes, { trustedObservers = [] } = {}) {
  if (!Array.isArray(trustedObservers) || trustedObservers.length === 0 ||
      trustedObservers.some(id => typeof id !== 'string' || !ID.test(id))) fail('trusted observers required');
  const trusted = new Set(trustedObservers);
  if (!Array.isArray(episodes) || episodes.length < 10 || episodes.length > MAX_EPISODES) {
    fail(`require 10..${MAX_EPISODES} unique observed episodes`);
  }
  const runs = new Set();
  const counts = Object.fromEntries(ACHIEVEMENT_IDS.map(id => [id, 0]));
  for (const episode of episodes) {
    keys(episode, ['schema', 'runId', 'seed', 'sourceRevision', 'body', 'maxTicks', 'provenance', 'achievements'], 'episode');
    if (episode.schema !== EPISODE_SCHEMA) fail('invalid episode schema');
    if (typeof episode.runId !== 'string' || !ID.test(episode.runId)) fail('invalid runId');
    if (runs.has(episode.runId)) fail('duplicate runId');
    runs.add(episode.runId);
    if (typeof episode.seed !== 'string' || !/^-?[0-9]{1,20}$/.test(episode.seed)) fail('invalid seed');
    if (typeof episode.body !== 'string' || !ID.test(episode.body)) fail('invalid body');
    if (typeof episode.sourceRevision !== 'string' || !REVISION.test(episode.sourceRevision)) fail('invalid sourceRevision');
    if (!tick(episode.maxTicks) || episode.maxTicks === 0) fail('invalid maxTicks');
    const p = episode.provenance;
    keys(p, ['kind', 'source', 'observerId', 'complete'], 'provenance');
    if (p.kind !== 'observed' || p.source !== 'rcon' || p.complete !== true ||
        !trusted.has(p.observerId)) fail('invalid or untrusted observed provenance');
    // Explicit null is an observed non-unlock; omitted IDs are incomplete, not zero.
    keys(episode.achievements, ACHIEVEMENT_IDS, 'achievement');
    for (const id of ACHIEVEMENT_IDS) {
      const unlock = episode.achievements[id];
      if (unlock === null) continue;
      keys(unlock, ['tick', 'source', 'evidence'], 'unlock');
      if (!tick(unlock.tick) || unlock.tick > episode.maxTicks) fail('invalid unlock tick');
      if (unlock.source !== 'rcon' || typeof unlock.evidence !== 'string' ||
          unlock.evidence.trim().length === 0 || unlock.evidence.length > 4096) fail('invalid unlock provenance');
      counts[id]++;
    }
  }
  const rates = Object.fromEntries(ACHIEVEMENT_IDS.map(id => [id, counts[id] / episodes.length]));
  const values = Object.values(rates);
  // Preserve exact endpoints, without rounding mixed scores or per-achievement rates.
  const score = values.every(p => p === 0) ? 0 : values.every(p => p === 1) ? 100 :
    Math.expm1(values.reduce((sum, p) => sum + Math.log1p(100 * p), 0) / values.length);
  return { score, episodes: episodes.length, rates };
}

function readEpisode(file) {
  // Bound actual reads as well as stat size; reject symlinks and non-regular files.
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!fstatSync(fd).isFile()) fail('episode input must be a regular file');
    const buffer = Buffer.alloc(MAX_FILE_BYTES + 1);
    let bytes = 0;
    while (bytes < buffer.length) {
      const n = readSync(fd, buffer, bytes, buffer.length - bytes, null);
      if (n === 0) break;
      bytes += n;
    }
    if (bytes > MAX_FILE_BYTES) fail('episode input too large');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytes)));
  } finally { closeSync(fd); }
}

export function runCli(args) {
  if (args.length < 3 || args[1] !== '--trusted-observers' || args.length !== 3) {
    fail('usage: node crafter-score.mjs DIRECTORY --trusted-observers observer-id[,observer-id]');
  }
  if (!lstatSync(args[0]).isDirectory() || lstatSync(args[0]).isSymbolicLink()) fail('input must be a directory');
  const files = readdirSync(args[0], { withFileTypes: true }).filter(entry => entry.name.endsWith('.json'));
  if (files.length < 10 || files.length > MAX_EPISODES) fail(`require 10..${MAX_EPISODES} episode JSON files`);
  const episodes = files.sort((a, b) => a.name.localeCompare(b.name)).map(entry => {
    if (!entry.isFile()) fail('episode input must be a regular file');
    return readEpisode(resolve(args[0], entry.name));
  });
  return scoreCrafter(episodes, { trustedObservers: args[2].split(',') });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { console.log(JSON.stringify(runCli(process.argv.slice(2)))); }
  catch { console.error('Crafter scoring refused: invalid input or trust configuration (see crafter-score.README.md)'); process.exitCode = 1; }
}
