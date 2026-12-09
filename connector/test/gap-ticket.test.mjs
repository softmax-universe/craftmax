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

for (const kinds of [['type', 'kind'], ['kind', 'type']]) test(`long-key file migration ${kinds.join(' to ')} preserves legacy dedupe across fresh state`, async t => {
  const options = await setup(t);
  options.gap = { ...gap, missingOps: Array.from({ length: 40 }, (_, i) => `mc.capability_${i}`) };
  const filename = options.sink.path;
  options.sink = { [kinds[0]]: 'file', path: filename };
  const first = await fileFactoryTicket(options);
  const again = await fileFactoryTicket({ ...options, stateFile: `${options.stateFile}.fresh`, sink: { [kinds[1]]: 'file', path: filename } });
  assert.equal(again.receipt.status, 'duplicate');
  assert.equal(again.id, first.id);
  assert.equal((await readFile(filename, 'utf8')).trim().split('\n').length, 1);
});

test('gap uses canonical sink receipts and duplicate status across restart and local resolution', async t => {
  const options = await setup(t);
  const first = await fileFactoryTicket(options);
  assert.equal(first.receipt.status, 'created');
  const again = await fileFactoryTicket(options);
  assert.equal(again.id, first.id);
  assert.equal(again.receipt.status, 'duplicate');
  await refreshFactoryTickets({ stateFile: options.stateFile, advertisedOps: ['mc.trade'], notify: async () => {} });
  const resolved = await fileFactoryTicket(options);
  assert.notEqual(resolved.id, first.id);
  assert.equal(resolved.receipt.status, 'created');
  const rows = (await readFile(options.sink.path, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].dedupe_key, 'craftmax:gap:mc.trade');
});

test('legacy file gaps dedupe while active but start a new ticket after resolution', async t => {
  const options = await setup(t);
  // Keep the same sink instance too: its in-process cache must honor resolution.
  options.sink = createTicketSink({ type: 'file', path: options.sink.path });
  const first = await fileFactoryTicket(options);
  assert.equal((await fileFactoryTicket(options)).id, first.id);
  await refreshFactoryTickets({ stateFile: options.stateFile, advertisedOps: ['mc.trade'], notify: async () => {} });
  const second = await fileFactoryTicket(options);
  assert.notEqual(second.id, first.id);
  assert.equal(second.receipt.status, 'created');
  assert.equal((await fileFactoryTicket(options)).id, second.id);
  const rows = (await readFile(join(options.stateFile, '..', 'tickets.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(r => r.id), [first.id, second.id]);
});

test('GitHub lookup and same-instance cache exclude explicitly resolved issues, not merely closed issues', async t => {
  const options = await setup(t), previous = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = 'fixture-only';
  t.after(() => { if (previous === undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN = previous; });
  const issues = [];
  options.sink = createTicketSink({ kind: 'github', repo: 'fixture/adapter' }, { fetchImpl: async (_url, init) => {
    if (!init.method) return Response.json(issues);
    const row = { number: issues.length + 1, html_url: `https://github.invalid/${issues.length + 1}`,
      body: JSON.parse(init.body).body, state: 'closed' };
    issues.push(row); return Response.json(row);
  } });
  const first = await fileFactoryTicket(options);
  // A fresh pending journal still finds the closed issue by its marker.
  assert.equal((await fileFactoryTicket({ ...options, sink: { kind: 'github', repo: 'fixture/adapter' },
    stateFile: join(options.stateFile, '..', 'restart.json'), fetchImpl: async () => Response.json(issues) })).id, first.id);
  await refreshFactoryTickets({ stateFile: options.stateFile, advertisedOps: ['mc.trade'], notify: async () => {} });
  const second = await fileFactoryTicket(options);
  assert.notEqual(second.id, first.id);
  assert.equal((await fileFactoryTicket(options)).id, second.id);
  assert.equal(issues.length, 2);
});

test('webhook recurrence gets a new durable receiver identity without changing initial legacy protocol', async t => {
  const options = await setup(t);
  for (const legacy of [false, true]) {
    const receiver = new Map(), keys = [];
    const config = { [legacy ? 'type' : 'kind']: 'webhook', url: 'https://fixture.invalid/intake' };
    const fetchImpl = async (_url, init) => {
      const key = new Headers(init.headers).get('Idempotency-Key'), row = JSON.parse(init.body);
      keys.push(key);
      if (!receiver.has(key)) receiver.set(key, `ticket-${receiver.size + 1}`);
      assert.equal(legacy ? row.dedupe_key : undefined, legacy ? key : undefined);
      return Response.json(legacy ? { id: receiver.get(key) } : { ticket_id: receiver.get(key), url: null, status: 'created' });
    };
    const opts = { ...options, stateFile: join(options.stateFile, '..', `cycle-${legacy}.json`), sink: createTicketSink(config, { fetchImpl }) };
    const first = await fileFactoryTicket(opts);
    if (legacy) assert.equal(keys[0], 'craftmax:gap:mc.trade');
    await refreshFactoryTickets({ stateFile: opts.stateFile, advertisedOps: ['mc.trade'], notify: async () => {} });
    const second = await fileFactoryTicket(opts);
    assert.notEqual(second.id, first.id);
    assert.notEqual(keys[0], keys[1]);
    assert.equal((await fileFactoryTicket({ ...opts, sink: createTicketSink(config, { fetchImpl }) })).id, second.id);
    assert.equal(receiver.size, 2); assert.equal(keys.length, 2);
  }
});

test('legacy webhook preserves Factory record, headers and receipt through canonical sink', async t => {
  const options = await setup(t);
  let calls = 0;
  options.request = { id: 'request-1', text: 'trade', requester: 'p_owner' };
  options.worldSummary = { body: 'b_fixture' };
  options.sink = { type: 'webhook', url: 'https://fixture.invalid/intake', headers: { 'X-Factory': 'fixture', 'Idempotency-Key': 'old value', 'content-TYPE': 'text/plain' } };
  options.fetchImpl = async (_url, init) => {
    calls++;
    const record = JSON.parse(init.body), state = JSON.parse(await readFile(options.stateFile, 'utf8'));
    assert.equal(state.tickets[0].status, 'submitting', 'durable fence precedes POST');
    assert.deepEqual(record, state.tickets[0]);
    assert.deepEqual(record.request, options.request);
    assert.deepEqual(record.worldSummary, options.worldSummary);
    assert.deepEqual(record.missingOps, ['mc.trade']);
    const outgoing = new Request(_url, init);
    assert.equal(outgoing.headers.get('Idempotency-Key'), record.dedupe_key);
    assert.equal(outgoing.headers.get('Content-Type'), 'text/plain');
    assert.equal(outgoing.headers.get('X-Factory'), 'fixture');
    return Response.json({ id: 'legacy-42', url: 'https://fixture.invalid/42' });
  };
  const result = await fileFactoryTicket(options);
  assert.equal(result.id, 'legacy-42');
  assert.equal(result.receipt.status, 'created');
  assert.equal((await fileFactoryTicket(options)).receipt.status, 'duplicate');
  assert.equal(calls, 1);
});

test('legacy webhook lost reply retains unknown fence and never POSTs again', async t => {
  const options = await setup(t);
  let calls = 0;
  options.sink = { type: 'webhook', url: 'https://fixture.invalid/intake' };
  options.fetchImpl = async () => { calls++; throw Error('lost reply'); };
  await assert.rejects(fileFactoryTicket(options), /outcome may be uncertain/);
  assert.equal(JSON.parse(await readFile(options.stateFile, 'utf8')).tickets[0].status, 'submitting');
  await assert.rejects(fileFactoryTicket(options), /outcome unknown/);
  assert.equal(calls, 1);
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
  assert.notEqual((await fileFactoryTicket(options)).id, 'legacy-42');
  assert.equal((await readFile(options.sink.path, 'utf8')).trim().split('\n').length, 2);
  const fresh = await fileFactoryTicket({ ...options, request: 'dance', gap: { kind: 'synthesis_failed' } });
  assert.match(fresh.receipt.url, /^file:/);
  assert.equal(fresh.url, undefined, 'local receipt stays local, not in player chat');
});

test('legacy file configuration preserves Factory rows and IDs for new gaps in an existing journal', async t => {
  const options = await setup(t), { writeFile } = await import('node:fs/promises');
  options.sink = { type: 'file', path: options.sink.path };
  const prior = { id: 'legacy-42', dedupe_key: 'craftmax:gap:mc.trade', gap_kind: 'missing_capability',
    gap, request: 'trade', worldSummary: { body: 'b_prior' }, advertisedOps: [], missingOps: ['mc.trade'], status: 'submitting' };
  await writeFile(options.sink.path, JSON.stringify(prior) + '\n');
  assert.equal((await fileFactoryTicket(options)).id, prior.id);
  const freshOptions = { ...options, request: { id: 'new-gap', text: 'dance', requester: 'p_owner' },
    gap: { kind: 'synthesis_failed' }, worldSummary: { body: 'b_fixture', pos: { x: 1, y: 2, z: 3 } } };
  const fresh = await fileFactoryTicket(freshOptions);
  const rows = (await readFile(options.sink.path, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], prior);
  assert.deepEqual(rows[1], { id: fresh.id, dedupe_key: fresh.dedupe_key, gap_kind: 'synthesis_failed',
    gap: freshOptions.gap, request: freshOptions.request, worldSummary: freshOptions.worldSummary,
    advertisedOps: [], missingOps: [], status: 'submitting' });
  assert.match(fresh.id, /^gap-[a-f0-9]{20}-2$/);
  assert.deepEqual(fresh.receipt, { ticket_id: fresh.id, url: null, status: 'created' });
  await refreshFactoryTickets({ stateFile: options.stateFile, advertisedOps: ['mc.trade'], notify: async () => {} });
  // A fresh pending journal and sink still dedupe from the old-format file.
  const restarted = await fileFactoryTicket({ ...freshOptions, stateFile: join(options.stateFile, '..', 'restart.json') });
  assert.equal(restarted.id, fresh.id);
  assert.equal(restarted.receipt.status, 'duplicate');
  assert.equal((await readFile(options.sink.path, 'utf8')).trim().split('\n').length, 2);
});

test('long Factory keys stay raw on legacy webhooks and bounded on canonical webhooks', async t => {
  const options = await setup(t);
  const missingOps = Array.from({ length: 40 }, (_, i) => `mc.capability_${i}`);
  const rawKey = `craftmax:gap:${[...missingOps].sort().join('-')}`;
  assert(rawKey.length > 512);
  for (const legacy of [false, true]) {
    let calls = 0;
    const result = await fileFactoryTicket({ ...options, gap: { ...gap, missingOps },
      stateFile: join(options.stateFile, '..', `webhook-${legacy}.json`),
      sink: { [legacy ? 'type' : 'kind']: 'webhook', url: 'https://fixture.invalid/intake' },
      fetchImpl: async (_url, init) => {
        calls++;
        const row = JSON.parse(init.body), key = new Headers(init.headers).get('Idempotency-Key');
        if (legacy) { assert.equal(row.dedupe_key, rawKey); assert.equal(key, rawKey); }
        else { assert(row.dedupe_key.length <= 512); assert.match(key, /^[a-f0-9]{64}$/); }
        return Response.json(legacy ? { id: 'long-42' } : { ticket_id: 'long-42', url: null, status: 'created' });
      } });
    assert.equal(result.id, 'long-42');
    assert.equal(calls, 1);
  }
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

test('legacy GitHub tokenEnv is honored and missing credentials do not create a delivery fence', async t => {
  const options = await setup(t);
  const previous = process.env.FACTORY_TEST_TOKEN;
  delete process.env.FACTORY_TEST_TOKEN;
  t.after(() => { if (previous === undefined) delete process.env.FACTORY_TEST_TOKEN; else process.env.FACTORY_TEST_TOKEN = previous; });
  options.sink = { type: 'github', repo: 'fixture/adapter', tokenEnv: 'FACTORY_TEST_TOKEN' };
  let calls = 0;
  options.fetchImpl = async (_url, init) => {
    calls++;
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer fixture-custom-token');
    return init.method === 'POST' ? Response.json({ number: 42, html_url: 'https://github.invalid/42' }) : Response.json([]);
  };
  await assert.rejects(fileFactoryTicket(options), /credential unavailable/);
  await assert.rejects(readFile(options.stateFile), { code: 'ENOENT' });
  assert.equal(calls, 0);
  process.env.FACTORY_TEST_TOKEN = 'fixture-custom-token';
  assert.equal((await fileFactoryTicket(options)).id, '42');
  assert.equal(calls, 2);
});

test('actual webhook header preflight rejects locally and permits corrected retry', async t => {
  const options = await setup(t), previous = process.env.FACTORY_HEADER_TEST;
  t.after(() => { if (previous === undefined) delete process.env.FACTORY_HEADER_TEST; else process.env.FACTORY_HEADER_TEST = previous; });
  options.sink = { kind: 'webhook', url: 'https://fixture.invalid/intake', bearerEnv: 'FACTORY_HEADER_TEST' };
  let calls = 0;
  options.fetchImpl = async () => { calls++; return Response.json({ ticket_id: 'fixed-42', url: null, status: 'created' }); };
  process.env.FACTORY_HEADER_TEST = '\u20ac'; // Not a valid HTTP ByteString.
  await assert.rejects(fileFactoryTicket(options), TypeError);
  assert.equal(calls, 0);
  await assert.rejects(readFile(options.stateFile), { code: 'ENOENT' });
  process.env.FACTORY_HEADER_TEST = 'fixture-valid';
  assert.equal((await fileFactoryTicket(options)).id, 'fixed-42');
  assert.equal(calls, 1);
});

test('legacy pending state normalizes a complete duplicate receipt without delivery', async t => {
  const options = await setup(t), { writeFile } = await import('node:fs/promises');
  for (const url of [null, 'https://factory.invalid/42']) {
    await writeFile(options.stateFile, JSON.stringify({ tickets: [{ id: 42, ...(url ? { url } : {}),
      dedupe_key: 'craftmax:gap:mc.trade', gap_kind: 'missing_capability', missingOps: ['mc.trade'], status: 'pending' }] }));
    const result = await fileFactoryTicket({ ...options, sink: { submit() { throw Error('duplicate must not deliver'); } } });
    assert.deepEqual(result.receipt, { ticket_id: '42', url, status: 'duplicate' });
    assert.equal(result.duplicate, true);
  }
});

test('GitHub lookup failures remain retryable while a lost POST reply retains its fence', async t => {
  const options = await setup(t), previous = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = 'fixture-only';
  t.after(() => { if (previous === undefined) delete process.env.GITHUB_TOKEN; else process.env.GITHUB_TOKEN = previous; });
  options.sink = { kind: 'github', repo: 'fixture/adapter' };
  let mode = 'lookup-fails', posts = 0, gets = 0;
  options.fetchImpl = async (_url, init) => {
    if (!init.method) { gets++; return Response.json([], { status: mode === 'lookup-fails' ? 503 : 200 }); }
    posts++;
    assert.equal(JSON.parse(await readFile(options.stateFile, 'utf8')).tickets[0].status, 'submitting');
    if (mode === 'post-lost') throw Error('lost POST reply');
    return Response.json({ number: 42, html_url: 'https://github.invalid/42' });
  };
  await assert.rejects(fileFactoryTicket(options), error => error.ticketNotSent === true);
  await assert.rejects(readFile(options.stateFile), { code: 'ENOENT' });
  assert.equal(posts, 0);
  mode = 'success';
  assert.equal((await fileFactoryTicket(options)).id, '42');
  options.stateFile = join(options.stateFile, '..', 'lost.json');
  mode = 'post-lost';
  await assert.rejects(fileFactoryTicket(options), error => /uncertain/.test(error.message) && !error.ticketNotSent);
  const before = { gets, posts };
  await assert.rejects(fileFactoryTicket(options), /outcome unknown/);
  assert.deepEqual({ gets, posts }, before);
});
