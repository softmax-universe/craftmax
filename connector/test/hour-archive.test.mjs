import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { loadRows, verifyHour } from '../paper/verify-hour.mjs';

const dir = new URL('../../docs/evidence/connector-hour/20261205-41d-durable-v2/', import.meta.url);
const json = name => JSON.parse(readFileSync(new URL(name, dir), 'utf8'));

test('committed actual Paper wall-hour archive reconciles raw wire/audit/owner observations', () => {
  const hashes = json('SHA256SUMS.json');
  assert.equal(Object.keys(hashes).length, 9);
  for (const [name, hash] of Object.entries(hashes)) {
    assert.equal(createHash('sha256').update(readFileSync(new URL(name, dir))).digest('hex'), hash, name);
  }
  const rows = loadRows(fileURLToPath(new URL('events.jsonl.gz', dir)));
  const audit = loadRows(fileURLToPath(new URL('actions.jsonl.gz', dir)));
  const result = verifyHour(rows, audit, json('deployment.json'));
  assert.equal(rows.length, 125108);
  assert.deepEqual(result, json('verification.json'));
  assert.equal(result.sourceRevision, '6fed2541e5ebe57844cbd86fb257896c97f97628');
  assert.equal(result.actions, 25011);
  assert.equal(result.replies, 42);
  assert.equal(result.localPaced, 24968);
  assert.equal(result.rateLimited, 0);
  const provenance = json('counts-provenance.json');
  assert.equal(provenance.captureExitCode, 0);
  assert.equal(provenance.clockOverride, false);
  assert.equal(provenance.nodeOptions, null);
  assert.deepEqual(provenance.records.provenance, rows.find(r => r.kind === 'provenance'));
  assert.deepEqual(provenance.records.begin, rows.find(r => r.kind === 'begin'));
  assert.deepEqual(provenance.records.end, rows.find(r => r.kind === 'end'));
});
