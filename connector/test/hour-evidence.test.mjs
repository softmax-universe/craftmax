import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyHour } from '../paper/verify-hour.mjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const corpusBytes = readFileSync(new URL('../paper/hour-replies.json', import.meta.url));
const corpusHash = createHash('sha256').update(corpusBytes).digest('hex');
const recordedText = JSON.parse(corpusBytes)[0];

// Synthetic verifier controls only; NEVER used as actual-hour evidence.
function fixture() {
  const limits = { actions_per_s_connection: 200, actions_per_s_body: 20, state_bytes_max: 65536, state_per_s_max: 20 };
  const rows = [], audit = [];
  const row = (ms, kind, data) => rows.push({ at: new Date(1800000000000 + ms).toISOString(), ms, kind, ...data });
  row(0, 'provenance', { durationSeconds: 3600, clock: 'performance.now(), no override', dirty: '',
    sourceRevision: 'a'.repeat(40), adapterJarSha256: 'b'.repeat(64), sourceHashes: Object.fromEntries(['connector/paper/hour.mjs', 'connector/paper/hour-replies.json', 'connector/index.mjs', 'demo/server.sh', 'spec/v0.1/reference-limits.json'].map(p => [p, p.endsWith('hour-replies.json') ? corpusHash : 'c'.repeat(64)])) });
  row(1, 'wire', { message: { result: { limits } } });
  row(10, 'begin', { generation: 1, body: 'h_one', limits });
  let replies = 0;
  for (let i = 0; i <= 3600; i++) {
    const ms = 10 + i * 1000, id = `id-${i}`, reply = i % 60 === 0;
    const method = reply ? 'mc.reply' : 'mc.query';
    const result = { status: 'done', code: reply ? 'shown' : 'queried', evidence: reply ? { shown: recordedText } : {} };
    const message = { id, method, params: { body: 'h_one', args: reply ? { text: recordedText } : { what: 'inventory' } } };
    row(ms, 'wire', { direction: 'to_adapter', message });
    if (reply) { replies++; row(ms + 1, 'owner-message', { text: `[AI] Pip: ${recordedText}` }); }
    row(ms + 2, 'wire', { direction: 'to_runtime', message: { id, result } });
    row(ms + 2.5, 'wire', { direction: 'to_runtime', message: { method: 'mc.state', params: { body: 'h_one', data: {} } } });
    row(ms + 3, 'outcome', { method, outcome: { id, source: 'adapter', result } });
    row(ms + 4, 'outcome', { method, outcome: { source: 'local', result: { code: 'paced' } } });
    audit.push({ id, helper: 'h_one', op: method, result });
  }
  row(3600020, 'end', { generation: 1, adapter: 3601, paced: 3601, replies, queries: 3601 - replies });
  row(3600030, 'completed', {});
  return { rows, audit, deployment: { deployedJarSha256: 'b'.repeat(64) } };
}
test('hour verifier accepts sustained synthetic control (not physical evidence)', () => {
  const { rows, audit, deployment } = fixture();
  assert.equal(verifyHour(rows, audit, deployment).actions, 3601);
});
const mutations = {
  'short monotonic hour': ({ rows }) => { rows.find(r => r.kind === 'end').ms -= 100; },
  'accelerated wall clock': ({ rows }) => { rows.find(r => r.kind === 'end').at = rows.find(r => r.kind === 'begin').at; },
  'dirty source': ({ rows }) => { rows[0].dirty = ' M connector/index.mjs'; },
  'missing authoritative receipt': ({ audit }) => { audit.pop(); },
  'duplicate application': ({ audit }) => { audit.push(audit[0]); },
  'adapter rate limited': ({ rows }) => { rows.find(r => r.kind === 'wire' && r.message.result?.code).message.result.code = 'rate_limited'; },
  'missing owner observations': f => { f.rows = f.rows.filter(r => r.kind !== 'owner-message'); },
  'negotiated body budget exceeded': ({ rows }) => { rows.find(r => r.kind === 'begin').limits.actions_per_s_body = 0.5; },
  'count inflation': ({ rows }) => { rows.find(r => r.kind === 'end').adapter++; },
  'missing terminal marker': f => { f.rows = f.rows.filter(r => r.kind !== 'completed'); },
  'uncertain action': ({ rows }) => { rows.find(r => r.kind === 'outcome').outcome.source = 'local'; },
  'no states': f => { f.rows = f.rows.filter(r => r.message?.method !== 'mc.state'); },
  'empty source hashes': ({ rows }) => { rows[0].sourceHashes = {}; },
  'unmatched rate limit audit': ({ audit }) => { audit.push({ id: 'extra', result: { code: 'rate_limited' } }); },
  'different deployed jar': ({ deployment }) => { deployment.deployedJarSha256 = 'd'.repeat(64); },
  'unrecorded text': ({ rows }) => { rows.find(r => r.kind === 'wire' && r.message.method === 'mc.reply').message.params.args.text = 'Invented.'; },
  'wrong helper in audit': ({ audit }) => { audit[0].helper = 'h_other'; },
};
for (const [name, mutate] of Object.entries(mutations)) test(`hour verifier rejects ${name}`, () => {
  const f = fixture(); mutate(f); assert.throws(() => verifyHour(f.rows, f.audit, f.deployment));
});
