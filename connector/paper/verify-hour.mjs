import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const replyBytes = readFileSync(new URL('./hour-replies.json', import.meta.url));
const recordedReplies = JSON.parse(replyBytes);
const replyHash = createHash('sha256').update(replyBytes).digest('hex');

export function loadRows(path) {
  let bytes = readFileSync(path);
  if (path.endsWith('.gz')) bytes = gunzipSync(bytes);
  return bytes.toString('utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
}
function peak(times) {
  let left = 0, max = 0;
  for (let i = 0; i < times.length; i++) {
    while (times[i] - times[left] >= 1000) left++;
    max = Math.max(max, i - left + 1);
  }
  return max;
}
export function verifyHour(rows, audit, deployment) {
  const one = kind => {
    const selected = rows.filter(r => r.kind === kind);
    assert.equal(selected.length, 1, `one ${kind}`); return selected[0];
  };
  const provenance = one('provenance'), begin = one('begin'), end = one('end');
  one('completed');
  assert.equal(rows.filter(r => r.kind === 'failure').length, 0);
  assert.equal(provenance.durationSeconds, 3600);
  assert.equal(provenance.clock, 'performance.now(), no override');
  assert.equal(provenance.dirty, '', 'capture sources must be committed');
  assert.match(provenance.sourceRevision, /^[0-9a-f]{40}$/);
  assert.match(provenance.adapterJarSha256, /^[0-9a-f]{64}$/);
  assert.equal(deployment.deployedJarSha256, provenance.adapterJarSha256, 'executed Paper plugin matches recorded jar');
  for (const path of ['connector/paper/hour.mjs', 'connector/paper/hour-replies.json', 'connector/index.mjs', 'demo/server.sh', 'spec/v0.1/reference-limits.json']) assert.match(provenance.sourceHashes[path], /^[0-9a-f]{64}$/);
  assert.equal(provenance.sourceHashes['connector/paper/hour-replies.json'], replyHash, 'recorded corpus hash');
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i].ms >= rows[i - 1].ms, 'monotonic raw capture');
  const elapsedMs = end.ms - begin.ms;
  const wallElapsedMs = Date.parse(end.at) - Date.parse(begin.at);
  assert.ok(elapsedMs >= 3600000, 'actual monotonic hour');
  assert.ok(wallElapsedMs >= 3600000, 'actual wall hour');
  assert.ok(Math.abs(elapsedMs - wallElapsedMs) < 2000, 'wall/monotonic clock agreement');
  assert.equal(end.generation, begin.generation);
  const measured = rows.filter(r => r.ms >= begin.ms && r.ms <= end.ms);
  const wire = measured.filter(r => r.kind === 'wire');
  const hello = rows.find(r => r.kind === 'wire' && r.message.result?.limits);
  assert.deepEqual(hello.message.result.limits, begin.limits, 'negotiated actual hello');
  const outbound = wire.filter(r => r.direction === 'to_adapter' && ['mc.query', 'mc.reply'].includes(r.message.method));
  const inbound = wire.filter(r => r.direction === 'to_runtime' && r.message.id && r.message.result);
  const outcomes = measured.filter(r => r.kind === 'outcome');
  const accepted = outcomes.filter(r => r.outcome.source === 'adapter');
  const paced = outcomes.filter(r => r.outcome.source === 'local' && r.outcome.result.code === 'paced');
  assert.equal(outcomes.length, accepted.length + paced.length, 'no hidden local/protocol failures');
  assert.ok(paced.length > 1000, 'local refusal exercised');
  assert.ok(outbound.length > 1000, 'sustained actual traffic');
  assert.equal(new Set(outbound.map(r => r.message.id)).size, outbound.length, 'no replay');
  assert.equal(accepted.length, outbound.length, 'every transmitted action resolved');
  assert.equal(inbound.length, outbound.length, 'one receipt each');
  const auditById = new Map();
  for (const row of audit) { const group = auditById.get(row.id) ?? []; group.push(row); auditById.set(row.id, group); }
  const byId = entries => {
    const map = new Map();
    for (const row of entries) {
      const id = row.message?.id ?? row.outcome.id;
      const group = map.get(id) ?? []; group.push(row); map.set(id, group);
    }
    return map;
  };
  const inboundById = byId(inbound), acceptedById = byId(accepted);
  const replyRows = [];
  for (const sent of outbound) {
    const id = sent.message.id;
    const returned = inboundById.get(id) ?? [];
    const result = acceptedById.get(id) ?? [];
    assert.equal(returned.length, 1); assert.equal(result.length, 1);
    assert.deepEqual(returned[0].message.result, result[0].outcome.result);
    const authoritative = auditById.get(id);
    assert.equal(authoritative?.length, 1, `one authoritative audit ${id}`);
    assert.equal(authoritative[0].helper, begin.body);
    assert.equal(authoritative[0].op, sent.message.method);
    assert.deepEqual(authoritative[0].result, returned[0].message.result);
    assert.equal(returned[0].message.result.status, 'done');
    assert.equal(returned[0].message.result.code, sent.message.method === 'mc.reply' ? 'shown' : 'queried');
    if (sent.message.method === 'mc.reply') {
      const text = sent.message.params.args.text;
      assert.ok(recordedReplies.includes(text), 'only recorded corpus text');
      assert.equal(returned[0].message.result.evidence.shown, text);
      assert.ok(measured.some(r => r.kind === 'owner-message' && r.ms >= sent.ms && r.ms <= returned[0].ms + 5000 && r.text.endsWith(`: ${text}`)), 'independent owner-visible recorded reply');
      replyRows.push(sent);
    }
  }
  assert.ok(replyRows.length >= 30, 'recorded replies throughout hour');
  const replyBoundaries = [begin.ms, ...replyRows.map(r => r.ms), end.ms];
  assert.ok(replyBoundaries.slice(1).every((t, i) => t - replyBoundaries[i] < 120000), 'no reply-free two-minute gap');
  assert.equal(audit.length, outbound.length, 'fresh isolated audit has no unaccounted applications');
  assert.equal(audit.filter(r => r.result?.code === 'rate_limited').length, 0);
  const actionTimes = outbound.map(r => r.ms);
  assert.ok(actionTimes[0] - begin.ms < 5000);
  assert.ok(end.ms - actionTimes.at(-1) < 5000);
  assert.ok(actionTimes.at(-1) - actionTimes[0] >= 3600000, 'first-to-last action spans hour');
  const maxActionGapMs = Math.max(...actionTimes.slice(1).map((t, i) => t - actionTimes[i]));
  assert.ok(maxActionGapMs < 5000, 'no idle-hour substitution');
  const connectionPeak = peak(actionTimes);
  assert.ok(connectionPeak <= begin.limits.actions_per_s_connection);
  const bodyTimes = new Map();
  for (const r of outbound) {
    const key = r.message.params.body; const times = bodyTimes.get(key) ?? [];
    times.push(r.ms); bodyTimes.set(key, times);
  }
  const bodyPeak = Math.max(...[...bodyTimes.values()].map(peak));
  assert.ok(bodyPeak <= begin.limits.actions_per_s_body);
  const states = wire.filter(r => r.direction === 'to_runtime' && r.message.method === 'mc.state');
  assert.ok(states.length > 1000, 'exercise state budgets, not an idle connection');
  const stateBoundaries = [begin.ms, ...states.map(r => r.ms), end.ms];
  assert.ok(stateBoundaries.slice(1).every((t, i) => t - stateBoundaries[i] < 5000), 'sustained state delivery');
  const stateTimes = new Map(); let stateBytesMax = 0;
  for (const r of states) {
    const bytes = Buffer.byteLength(JSON.stringify(r.message), 'utf8');
    stateBytesMax = Math.max(stateBytesMax, bytes);
    assert.ok(bytes <= begin.limits.state_bytes_max);
    const times = stateTimes.get(r.message.params.body) ?? [];
    times.push(r.ms); stateTimes.set(r.message.params.body, times);
  }
  const statePeak = Math.max(0, ...[...stateTimes.values()].map(peak));
  assert.ok(statePeak <= begin.limits.state_per_s_max);
  assert.equal(rows.filter(r => r.kind === 'wire' && r.message.result?.code === 'rate_limited').length, 0);
  assert.equal(measured.filter(r => r.kind === 'status' && r.entry.state !== 'ready').length, 0, 'no disconnect/reconnect/protocol failure');
  assert.equal(end.adapter, accepted.length); assert.equal(end.paced, paced.length);
  assert.equal(end.replies, replyRows.length); assert.equal(end.queries, accepted.length - replyRows.length);
  return { elapsedMs, wallElapsedMs, actions: outbound.length, authoritativeRows: outbound.length,
    queries: end.queries, replies: replyRows.length, localPaced: paced.length, rateLimited: 0,
    connectionPeak, bodyPeak, states: states.length, statePeak, stateBytesMax, maxActionGapMs,
    sourceRevision: provenance.sourceRevision, adapterJarSha256: provenance.adapterJarSha256, limits: begin.limits };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const dir = process.argv[2];
  assert.ok(dir, 'usage: node connector/paper/verify-hour.mjs EVIDENCE_DIR [--gzip]');
  const suffix = process.argv.includes('--gzip') ? '.gz' : '';
  console.log(JSON.stringify(verifyHour(loadRows(`${dir}/events.jsonl${suffix}`), loadRows(`${dir}/actions.jsonl${suffix}`), JSON.parse(readFileSync(`${dir}/deployment.json`, 'utf8'))), null, 2));
}
