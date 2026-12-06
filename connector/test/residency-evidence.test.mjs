// Historical physical regression captures, not a substitute for running Paper.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { loadEvidence, verify } from '../paper/verify-restart.mjs';
const dir = fileURLToPath(new URL('../../docs/evidence/connector-restart/residency/', import.meta.url));
const rows = name => gunzipSync(readFileSync(`${dir}/${name}.gz`)).toString().trim().split('\n').map(JSON.parse);

test('residency captures preserve raw and compressed hashes', () => {
  const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`));
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  for (const [name, expected] of Object.entries(manifest.files)) {
    const bytes = readFileSync(`${dir}/${name}`), raw = gunzipSync(bytes);
    assert.equal(hash(bytes), expected.sha256, name);
    assert.equal(hash(raw), expected.uncompressedSha256, name);
    assert.equal(raw.length, expected.uncompressedBytes, name);
  }
  for (const phase of ['baseline', 'fixed']) assert.deepEqual(rows(`${phase}/events.jsonl`)[0], manifest[phase]);
});

test('unchanged-main physical regression removes34 unloaded routes after100 spawns', () => {
  const events = rows('baseline/events.jsonl');
  const identities = events.filter(e => e.kind === 'identity');
  assert.equal(identities.length, 100);
  const removed = events.filter(e => e.kind === 'wire' && e.message.method === 'body.gone');
  assert.equal(removed.length, 34);
  assert.equal(new Set(removed.map(e => e.message.params.body)).size, 34);
  assert.ok(removed.every(e => e.server === 'restart-1' && e.generation === 1 && e.message.params.data.reason === 'removed'));
  assert.match(events.find(e => e.kind === 'failure').error, /66 !== 100/);
  assert.equal(events.filter(e => e.kind === 'recovery').length, 0);
});

test('pinned disposable plots retain original100-helper restart and physical no-replay acceptance', () => {
  const { events, audits } = loadEvidence(`${dir}/fixed`);
  assert.equal(verify(events, audits).recoveredRoutes, 100);
  const pinned = events.filter(e => e.kind === 'rcon' && e.line === 'forceload add 0 0 191 95');
  assert.equal(pinned.length, 2);
  assert.equal(new Set(pinned.map(e => e.server)).size, 2);
  for (const e of pinned) assert.match(e.response, /^Marked 72 chunks .* to be force loaded/);
  // Shutdown notifications belong to transport cleanup, not pre-restart residency.
  const boundary = events.find(e => e.kind === 'before-restart');
  assert.ok(!events.some(e => e.ms < boundary.ms && e.kind === 'wire' && e.message.method === 'body.gone'));
});
