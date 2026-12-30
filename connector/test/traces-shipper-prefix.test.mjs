import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WireLogTracesShipper, readCheckpoint } from '../traces-shipper.mjs';

const line = seq => `${JSON.stringify({
  seq,
  at: 1_700_000_000_000 + seq,
  session: 'prefix-session',
  server: 'test-server',
  body: null,
  generation: 1,
  direction: 'to_adapter',
  correlation_id: `call-${seq}`,
  kind: 'wire',
  payload: { message: { jsonrpc: '2.0', id: `call-${seq}`, method: 'mc.query', params: {} } },
})}\n`;

// Holds at most `capacity` events until a flush succeeds.
function boundedSink(capacity) {
  const buffer = [];
  const sink = {
    delivered: [],
    enqueued: [],
    flushFailures: 0,
    record(event) {
      if (buffer.length >= capacity) return false;
      buffer.push(event);
      sink.enqueued.push(event.seq);
      return true;
    },
    async flush() {
      if (sink.flushFailures > 0) {
        sink.flushFailures -= 1;
        throw new Error('flush unavailable');
      }
      sink.delivered.push(...buffer.splice(0).map(event => event.seq));
    },
  };
  return sink;
}

function setup(t, badRow) {
  const dir = mkdtempSync(path.join(tmpdir(), 'traces-prefix-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const wireLogPath = path.join(dir, 'wire.jsonl');
  const prefix = line(1);
  writeFileSync(wireLogPath, prefix + badRow + line(3));
  const sink = boundedSink(2);
  const shipper = new WireLogTracesShipper({ wireLogPath, sink });
  return {
    sink,
    shipper,
    prefixBytes: Buffer.byteLength(prefix),
    repair: () => writeFileSync(wireLogPath, prefix + line(2) + line(3)),
  };
}

const rejectsRow = shipper => assert.rejects(shipper.shipOnce(), error => {
  assert.equal(error.name, 'TracesError');
  assert.doesNotMatch(error.message, /do-not-leak|flush unavailable/);
  return true;
});

async function assertCheckpointBeforeBadRow(shipper, prefixBytes) {
  const cursor = await readCheckpoint(shipper.checkpointPath);
  assert.equal(cursor.byteOffset, prefixBytes);
  assert.equal(cursor.lineCount, 1);
  assert.equal(cursor.lastSeq, 1);
}

const badRows = {
  'malformed JSON': '{"do-not-leak":\n',
  'a schema-invalid record': '{"seq":2,"session":"prefix-session","secret":"do-not-leak"}\n',
};

for (const [label, badRow] of Object.entries(badRows)) {
  test(`a valid row before ${label} ships once and the repaired suffix follows`, async t => {
    const { sink, shipper, prefixBytes, repair } = setup(t, badRow);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await rejectsRow(shipper);
      await assertCheckpointBeforeBadRow(shipper, prefixBytes);
    }
    assert.deepEqual(sink.enqueued, [1]);
    assert.deepEqual(sink.delivered, [1]);

    repair();
    const result = await shipper.shipOnce();
    assert.equal(result.complete, true);
    assert.deepEqual(sink.enqueued, [1, 2, 3]);
    assert.deepEqual(sink.delivered, [1, 2, 3]);
  });

  test(`a failed prefix flush before ${label} is retried without enqueueing again`, async t => {
    const { sink, shipper, prefixBytes, repair } = setup(t, badRow);
    sink.flushFailures = 2;
    await rejectsRow(shipper);
    await assert.rejects(shipper.shipOnce()); // The retained prefix fails to flush once more.
    assert.equal(await readCheckpoint(shipper.checkpointPath), null);
    assert.deepEqual(sink.enqueued, [1]);

    await rejectsRow(shipper);
    await assertCheckpointBeforeBadRow(shipper, prefixBytes);
    assert.deepEqual(sink.delivered, [1]);

    repair();
    await shipper.shipOnce();
    assert.deepEqual(sink.enqueued, [1, 2, 3]);
    assert.deepEqual(sink.delivered, [1, 2, 3]);
  });
}
