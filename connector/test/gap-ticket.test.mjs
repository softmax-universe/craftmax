import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTicketSink, fileFactoryTicket, refreshFactoryTickets } from '../ticket-sink.mjs';

const gap = { kind: 'missing_capability', missingOps: ['mc.trade'], targetRepo: 'softmax-universe/craftmax' };
async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'gap-ticket-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { gap, request: 'trade', stateFile: join(dir, 'pending.json'), sink: { kind: 'file', path: join(dir, 'tickets.jsonl') } };
}

test('gap uses canonical sink receipts and duplicate status across restart and local resolution', async t => {
  const options = await setup(t);
  const first = await fileFactoryTicket(options);
  assert.equal(first.receipt.status, 'created');
  const again = await fileFactoryTicket(options);
  assert.equal(again.id, first.id);
  assert.equal(again.receipt.status, 'duplicate');
  await refreshFactoryTickets({ stateFile: options.stateFile, advertisedOps: ['mc.trade'], notify: async () => {} });
  const resolved = await fileFactoryTicket(options);
  assert.equal(resolved.id, first.id);
  assert.equal(resolved.receipt.status, 'duplicate');
  const rows = (await readFile(options.sink.path, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].dedupe_key, 'craftmax:gap:mc.trade');
});

test('invalid delivery receipt retains pre-POST fence and never sends again after restart', async t => {
  const options = await setup(t);
  let calls = 0;
  options.sink = { kind: 'webhook', url: 'https://fixture.invalid/intake' };
  options.fetchImpl = async () => { calls++; return Response.json({ id: 'legacy-not-a-canonical-receipt' }); };
  await assert.rejects(fileFactoryTicket(options), /invalid ticket receipt/);
  const state = JSON.parse(await readFile(options.stateFile, 'utf8'));
  assert.equal(state.tickets[0].status, 'submitting');
  await assert.rejects(fileFactoryTicket({ ...options, request: { id: 'new-id', text: 'trade' } }), /outcome unknown/);
  assert.equal(calls, 1);
});

test('canonical webhook duplicate receipt keeps actual ticket ID and URL', async t => {
  const options = await setup(t);
  const sink = createTicketSink({ kind: 'webhook', url: 'https://fixture.invalid/intake' }, {
    fetchImpl: async () => Response.json({ ticket_id: 'external-42', url: 'https://fixture.invalid/42', status: 'duplicate' }),
  });
  const result = await fileFactoryTicket({ ...options, sink });
  assert.equal(result.id, 'external-42');
  assert.equal(result.url, 'https://fixture.invalid/42');
  assert.equal(result.duplicate, true);
  assert.equal(result.receipt.status, 'duplicate');
});
