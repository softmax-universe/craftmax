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

test('legacy webhook config requires explicit migration before any POST or unknown-write fence', async t => {
  const options = await setup(t);
  let calls = 0;
  options.sink = { type: 'webhook', url: 'https://fixture.invalid/intake' };
  options.fetchImpl = async () => { calls++; return Response.json({ id: 'legacy-42' }); };
  await assert.rejects(fileFactoryTicket(options), /legacy Factory webhook requires migration/);
  await assert.rejects(readFile(options.stateFile), { code: 'ENOENT' });
  assert.equal(calls, 0);
  assert.throws(() => createTicketSink({ ...options.sink, kind: 'webhook' }), /requires migration/);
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
test('legacy Factory file rows dedupe after local resolution without exposing local paths', async t => {
  const options = await setup(t);
  const { writeFile } = await import('node:fs/promises');
  await writeFile(options.sink.path, JSON.stringify({ id: 'legacy-42', dedupe_key: 'craftmax:gap:mc.trade',
    gap_kind: 'missing_capability', request: 'trade', missingOps: ['mc.trade'], status: 'submitting' }) + '\n');
  const first = await fileFactoryTicket(options);
  assert.equal(first.id, 'legacy-42');
  assert.equal(first.duplicate, true);
  assert.equal(first.url, undefined);
  await refreshFactoryTickets({ stateFile: options.stateFile, advertisedOps: ['mc.trade'], notify: async () => {} });
  assert.equal((await fileFactoryTicket(options)).id, 'legacy-42');
  assert.equal((await readFile(options.sink.path, 'utf8')).trim().split('\n').length, 1);
  const fresh = await fileFactoryTicket({ ...options, request: 'dance', gap: { kind: 'synthesis_failed' } });
  assert.match(fresh.receipt.url, /^file:/);
  assert.equal(fresh.url, undefined, 'local receipt stays local, not in player chat');
});

test('configured GitHub destination is resolved before journaling and local refusal creates no fence', async t => {
  const options = await setup(t);
  let creates = 0;
  const sink = createTicketSink({ kind: 'github', repo: 'fixture/craftmax' }, {
    fetchImpl: async (url, init) => {
      assert.match(url, /repos\/fixture\/craftmax\/issues/);
      if (!init.method) return Response.json([]);
      creates++;
      assert.equal(JSON.parse(JSON.parse(init.body).body.split('Capability-gap ticket:\n\n')[1]).target_repo, 'fixture/craftmax');
      return Response.json({ number: 42, html_url: 'https://github.invalid/42' });
    },
  });
  const previous = process.env.GITHUB_TOKEN; process.env.GITHUB_TOKEN = 'fixture-only';
  t.after(() => { if (previous === undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN = previous; });
  const result = await fileFactoryTicket({ ...options, sink });
  assert.equal(result.id, '42'); assert.equal(creates, 1);
  const refused = { ...options, stateFile: join(options.stateFile, '..', 'refused.json'),
    sink: { validate() { throw Error('local refusal'); }, submit() { throw Error('must not send'); } } };
  await assert.rejects(fileFactoryTicket(refused), /local refusal/);
  await assert.rejects(readFile(refused.stateFile), { code: 'ENOENT' });
});
