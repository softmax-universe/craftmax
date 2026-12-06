// Historical raw capture verification and deliberately corrupted negative controls.
// These tests do not create Paper evidence or substitute for the physical command.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { loadEvidence, verify } from '../paper/verify-restart.mjs';
const dir = fileURLToPath(new URL('../../docs/evidence/connector-restart/', import.meta.url));
const evidence = () => loadEvidence(dir);
test('dual-Paper capture manifest preserves compressed and raw hashes', () => {
  const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8'));
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  for (const [file, expected] of Object.entries(manifest.files)) {
    const bytes = readFileSync(`${dir}/${file}`), raw = gunzipSync(bytes);
    assert.equal(hash(bytes), expected.sha256, file);
    assert.equal(hash(raw), expected.uncompressedSha256, file);
    assert.equal(raw.length, expected.uncompressedBytes, file);
  }
  assert.deepEqual(evidence().events[0], manifest.capture);
});
test('dual-Paper historical100-helper capture verifies raw counts and per-route timing', () => {
  const { events, audits } = evidence();
  assert.equal(verify(events, audits).mutations, 200);
});
for (const [name, corrupt] of [
  ['missing helper', e => e.events.splice(e.events.findIndex(r => r.kind === 'identity'), 1)],
  ['duplicate world application', e => e.audits[0].push(e.audits[0].find(r => r.op === 'mc.place'))],
  ['outbound replay', e => e.events.push(e.events.find(r => r.kind === 'wire' && r.direction === 'to_adapter' && r.message.method === 'mc.place'))],
  ['late route', e => {
    const r = e.events.find(r => r.kind === 'recovery').routes.find(r => r.delayMs !== 0);
    r.delayMs = 10001;
    const returned = e.events.find(row => row.kind === 'authoritative-return');
    e.events.find(row => row.kind === 'wire' && row.direction === 'to_runtime' && row.generation === r.generation &&
      row.message.method === 'body.appeared' && row.message.params.body === r.body).ms = returned.ms + 10001;
  }],
  ['lost inventory delta', e => { e.events.find(r => r.kind === 'three-view' && r.phase === 2).inventory.result.evidence.inventory = [{ item: 'minecraft:dirt', count: 1 }]; }],
  ['missing independent client view', e => { const body = e.events.find(r => r.kind === 'identity').body; e.events = e.events.filter(r => !(r.kind === 'three-view' && r.body === body)); }],
]) test(`dual-Paper evidence rejects ${name}`, () => {
  const e = evidence(); corrupt(e); assert.throws(() => verify(e.events, e.audits));
});
