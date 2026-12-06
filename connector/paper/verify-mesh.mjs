import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
export function verifyMesh(dir) {
  const summary = JSON.parse(readFileSync(`${dir}/summary.json`));
  const events = readFileSync(`${dir}/events.jsonl`, 'utf8').trim().split('\n').map(JSON.parse);
  const audits = readFileSync(`${dir}/actions.jsonl`, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(summary.status, 'passed'); assert.equal(summary.helpers, 1); assert.equal(summary.servers, 1);
  assert.ok(Number.isFinite(summary.addMs) && summary.addMs > 0 && summary.addMs < 30000);
  assert.ok(Number.isFinite(summary.rotateMs) && summary.rotateMs > 0 && summary.rotateMs < 10000);
  const outcomes = events.filter(e => e.kind === 'outcome');
  assert.equal(outcomes.length, 24); assert.equal(summary.adapterResults, outcomes.length);
  assert.equal(new Set(outcomes.map(o=>o.id)).size, outcomes.length);
  assert.equal(summary.uniqueActionIds, outcomes.length);
  assert.equal(summary.cancelled, 0); assert.equal(summary.mutations, 2);
  assert.equal(summary.oldTokenRefused, true); assert.equal(summary.logTokenMatches, 0);
  assert.ok(!events.some(e=>e.kind==='failure' || e.kind==='discovery-error'));
  const wire = events.filter(e=>e.kind==='wire');
  for(const outcome of outcomes) {
    assert.equal(outcome.source,'adapter'); assert.equal(outcome.result.status,'done');
    const outbound = wire.filter(e=>e.direction==='to_adapter' && e.message.id===outcome.id);
    const inbound = wire.filter(e=>e.direction==='to_runtime' && e.message.id===outcome.id);
    assert.equal(outbound.length,1); assert.equal(inbound.length,1);
    assert.deepEqual(inbound[0].message.result,outcome.result);
    const rows = audits.filter(e=>e.id===outcome.id);
    assert.equal(rows.length,1); assert.equal(rows[0].op,outbound[0].message.method);
    assert.equal(rows[0].result.code,outcome.result.code);
  }
  const placements = audits.filter(e=>e.op==='mc.place'); assert.equal(placements.length,2);
  assert.ok(placements.every(e=>e.result.code==='placed' && e.result.evidence.changed.length===1));
  const statuses=events.filter(e=>e.kind==='status');
  assert.equal(statuses.filter(e=>e.state==='rotating').length,1);
  assert.equal(statuses.filter(e=>e.state==='drained').length,1);
  assert.ok(wire.filter(e=>e.message.method==='hello').every(e=>e.message.params.token==='[REDACTED]'));
  const clients=events.filter(e=>e.kind==='client'); assert.equal(clients.length,2);
  assert.equal(clients[0].block,'dirt'); assert.equal(clients[0].handCount,1);
  assert.equal(clients[1].block,'dirt'); assert.equal(clients[1].hand,null);
  assert.equal(clients[0].uuid,clients[1].uuid);
  const worlds=events.filter(e=>e.kind==='world'); assert.equal(worlds.length,4);
  assert.ok(worlds.every(e=>/Test passed/.test(e.response)));
  const provenance=events.filter(e=>e.kind==='provenance'); assert.equal(provenance.length,1);
  assert.match(provenance[0].adapterJarSha256,/^[a-f0-9]{64}$/);
  return { adapterResults:outcomes.length, mutations:placements.length, cancelled:0 };
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(verifyMesh(resolve(process.argv[2]))));
}
