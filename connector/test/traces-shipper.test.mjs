import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  truncateSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { exportJWK, exportPKCS8, generateKeyPair, jwtVerify } from 'jose';
import { deriveOtelTraceId, deriveSpanId } from '@softmax-universe/traces-sdk/otel';
import { Connector } from '../index.mjs';
import { archiveWireLog, recoverArchivedWireLogs } from '../gateway/wire-log-recovery.mjs';
import { WireLog } from '../wire-log.mjs';
import {
  WireLogTracesShipper,
  mapWireLogRecordToTraceEvent,
  normalizeEpisodeBinding,
  resolveTracesConfig,
} from '../traces-shipper.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';

function makeTempDir(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'traces-shipper-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const sharedRsaKey = await generateKeyPair('RS256', { extractable: true });
const sharedRsaJwk = { ...(await exportJWK(sharedRsaKey.privateKey)), kid: 'craftmax-test-k1', alg: 'RS256' };

function makeServiceJwtEnv(tracesBaseUrl, identityIssuer = 'http://127.0.0.1:9443') {
  return {
    TRACES_BASE_URL: tracesBaseUrl,
    IDENTITY_ISSUER: identityIssuer,
    TRACES_SERVICE_CLIENT_ID: 'svc-craftmax-test',
    TRACES_SERVICE_PRIVATE_JWK: JSON.stringify(sharedRsaJwk),
  };
}

function withTokenExchange(identityIssuer, accessToken, onIngest) {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url === `${identityIssuer}/token`) {
      return new Response(JSON.stringify({
        access_token: accessToken,
        token_type: 'Bearer',
        expires_in: 300,
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return onIngest(url, init);
  };
}

test('resolveTracesConfig is a clean no-op when unconfigured and fails closed on partial service-JWT or legacy TRACES_INGEST_TOKEN', t => {
  assert.deepEqual(resolveTracesConfig({}), { enabled: false, authMode: 'none' });
  assert.deepEqual(resolveTracesConfig({ TRACES_BASE_URL: 'https://traces.softmax.com' }), { enabled: false, authMode: 'none' });

  // Plaintext HTTP rejected outside loopback.
  assert.throws(() => resolveTracesConfig({
    TRACES_BASE_URL: 'http://traces.example.com',
  }), /HTTPS/);

  // Legacy static TRACES_INGEST_TOKEN without service JWT and partial service-JWT configs must fail closed.
  for (const partial of [
    { TRACES_INGEST_TOKEN: 'tok' },
    { TRACES_BASE_URL: 'https://traces.softmax.com', TRACES_INGEST_TOKEN: 'static-ingest-token' },
    { TRACES_SERVICE_CLIENT_ID: 'svc-1' },
    { TRACES_BASE_URL: 'https://traces.softmax.com', TRACES_SERVICE_RESOURCE: 'https://traces.softmax.com', TRACES_INGEST_TOKEN: 'fallback-must-not-mask' },
    { TRACES_BASE_URL: 'https://traces.softmax.com', TRACES_SERVICE_SCOPES: 'traces:ingest', TRACES_INGEST_TOKEN: 'fallback-must-not-mask' },
    { TRACES_BASE_URL: 'https://traces.softmax.com', TRACES_SERVICE_CLIENT_ID: 'svc-1' },
    { TRACES_BASE_URL: 'https://traces.softmax.com', TRACES_SERVICE_CLIENT_ID: 'svc-1', TRACES_INGEST_TOKEN: 'fallback-must-not-mask' },
    { TRACES_BASE_URL: 'https://traces.softmax.com', TRACES_SERVICE_PRIVATE_JWK: '{"kty":"RSA","kid":"k1"}' },
    {
      TRACES_BASE_URL: 'https://traces.softmax.com',
      TRACES_SERVICE_CLIENT_ID: 'svc-1',
      TRACES_SERVICE_PRIVATE_JWK: '{"kty":"RSA","kid":"k1"}',
      TRACES_SERVICE_PRIVATE_KEY_PEM: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----',
    },
    {
      TRACES_BASE_URL: 'https://traces.softmax.com',
      TRACES_SERVICE_CLIENT_ID: 'svc-1',
      TRACES_SERVICE_PRIVATE_KEY_PEM: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----',
    },
    { TRACES_BASE_URL: 'https://traces.softmax.com', TRACES_INGEST_TOKEN: 'fallback-must-not-mask', TRACES_IDENTITY_ISSUER: 'https://identity.softmax.com' },
    { TRACES_BASE_URL: 'https://traces.softmax.com', TRACES_INGEST_TOKEN: 'fallback-must-not-mask', TRACES_SERVICE_PRIVATE_JWK_PATH: '/tmp/key.jwk' },
    { TRACES_BASE_URL: 'https://traces.softmax.com', TRACES_INGEST_TOKEN: 'fallback-must-not-mask', TRACES_SERVICE_PRIVATE_KEY_PEM_PATH: '/tmp/key.pem' },
    { TRACES_BASE_URL: 'https://traces.softmax.com', TRACES_INGEST_TOKEN: 'fallback-must-not-mask', TRACES_SERVICE_KEY_ALG: 'RS256' },
  ]) {
    assert.throws(() => resolveTracesConfig(partial));
  }

  // Unconfigured shipper performs zero network calls and zero disk writes.
  const dir = makeTempDir(t);
  const wireLogPath = path.join(dir, 'wire.jsonl');
  const checkpointPath = path.join(dir, 'cursor.json');
  let fetchCalled = false;
  const shipper = new WireLogTracesShipper({
    wireLogPath,
    checkpointPath,
    env: {},
    fetch: async () => { fetchCalled = true; throw new Error('must not call fetch'); },
  });
  assert.equal(shipper.enabled, false);
  return shipper.shipOnce().then(res => {
    assert.equal(res.enabled, false);
    assert.equal(res.shipped, 0);
    assert.equal(fetchCalled, false);
    assert.throws(() => statSync(checkpointPath), /ENOENT/);
  });
});

test('WireLogTracesShipper ships real wire-log records, resumes across restarts, and handles partial tails/failures/rotation', async t => {
  const dir = makeTempDir(t);
  const wireLogPath = path.join(dir, 'wire.jsonl');
  const checkpointPath = path.join(dir, 'wire.cursor.json');

  const e = await endpoint(t);
  const wireLog = new WireLog(wireLogPath);
  const c = new Connector({ servers: [e.config], wireLog, minIntervalMs: 1 });
  const events = [];
  c.on('notification', n => events.push(n));
  t.after(() => { c.stop(); wireLog.close(); });

  c.start();
  await until(() => events.length >= 1);
  const decision = wireLog.decision(events[0].trace, { secretPrompt: 'never-ship-cleartext' });
  wireLog.modelCall(decision, { prompt: 'private', reply: 'private' });
  const firstAction = await c.act('mc.stop', bodyId(1), {}, { trace: decision });
  assert.equal(firstAction.source, 'adapter');

  const ingested = [];
  let failNextIngest = false;
  const fakeFetch = withTokenExchange('http://127.0.0.1:9443', 'test-service-access-token', async (url, init) => {
    assert.equal(url, 'http://127.0.0.1:9999/v1/ingest');
    assert.equal(init.headers.authorization, 'Bearer test-service-access-token');
    if (failNextIngest) {
      failNextIngest = false;
      return new Response(JSON.stringify({ code: 'unavailable', message: 'down' }), { status: 500 });
    }
    const body = JSON.parse(init.body);
    ingested.push(...body.events);
    return new Response(JSON.stringify({
      accepted: body.events.length,
      deduplicated: 0,
      traceIds: [...new Set(body.events.map(ev => ev.traceId))],
      objectKeys: ['k1'],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  });

  const env = makeServiceJwtEnv('http://127.0.0.1:9999');
  const shipper1 = new WireLogTracesShipper({ wireLogPath, checkpointPath, env, fetch: fakeFetch, batchSize: 2 });
  const r1 = await shipper1.shipOnce();
  assert.equal(r1.enabled, true);
  assert.ok(r1.shipped >= 6);
  assert.equal(statSync(checkpointPath).mode & 0o777, 0o600);

  // Verify deterministic W3C OTel trace/span IDs, parent links, and zero secret leaks.
  const firstSession = ingested[0].sessionId;
  const expectedTraceId = `craftmax-${firstSession}`;
  assert.equal(ingested[0].otelTraceId, deriveOtelTraceId(expectedTraceId));
  for (const ev of ingested) {
    assert.equal(ev.spanId, deriveSpanId(ev.traceId, ev.eventId));
    if (ev.parentEventId) {
      assert.equal(ev.parentSpanId, deriveSpanId(ev.traceId, ev.parentEventId));
    }
  }
  assert.ok(ingested.some(ev => ev.body.type === 'model_span'));
  assert.ok(ingested.some(ev => ev.body.type === 'tool_call' && ev.body.toolName === 'mc.stop'));
  assert.ok(ingested.some(ev => ev.body.type === 'tool_result' && ev.body.success === true));
  const serialized = JSON.stringify(ingested);
  assert.equal(serialized.includes('fixture-token'), false);
  assert.equal(serialized.includes('never-ship-cleartext'), false);

  // Restart with a fresh shipper: zero duplicates shipped!
  const countAfterFirst = ingested.length;
  const shipper2 = new WireLogTracesShipper({ wireLogPath, checkpointPath, env, fetch: fakeFetch });
  const r2 = await shipper2.shipOnce();
  assert.equal(r2.shipped, 0);
  assert.equal(ingested.length, countAfterFirst);

  // Append a new action, fail the first flush, verify checkpoint did NOT advance, then succeed cleanly.
  await new Promise(resolve => setTimeout(resolve, 60));
  const secondAction = await c.act('mc.stop', bodyId(1));
  assert.equal(secondAction.source, 'adapter');
  const cursorBeforeFailure = readFileSync(checkpointPath, 'utf8');
  failNextIngest = true;
  await assert.rejects(() => shipper2.shipOnce());
  assert.equal(readFileSync(checkpointPath, 'utf8'), cursorBeforeFailure);

  const r3 = await shipper2.shipOnce();
  assert.equal(r3.shipped, 2); // action + receipt
  assert.equal(ingested.length, countAfterFirst + 2);

  // Partial trailing line without newline is NOT consumed until completed.
  const validLines = readFileSync(wireLogPath, 'utf8').trim().split('\n');
  const extraRow = JSON.parse(validLines.at(-1));
  extraRow.seq += 1;
  extraRow.logical_time = extraRow.seq;
  const serializedExtra = JSON.stringify(extraRow);
  const splitAt = Math.floor(serializedExtra.length / 2);
  appendFileSync(wireLogPath, serializedExtra.slice(0, splitAt));
  const rPartial = await shipper2.shipOnce();
  assert.equal(rPartial.shipped, 0);

  appendFileSync(wireLogPath, serializedExtra.slice(splitAt) + '\n');
  const rCompleted = await shipper2.shipOnce();
  assert.equal(rCompleted.shipped, 1);

  // Rotation (new inode) resets cursor and ships all records in the rotated file.
  const rotatedPath = path.join(dir, 'wire.next.jsonl');
  const rotatedLog = new WireLog(rotatedPath);
  const rotatedRow = rotatedLog.wire({
    server: 'srv-rot',
    generation: 1,
    direction: 'to_adapter',
    message: { jsonrpc: '2.0', id: 'action-00000000-0000-4000-8000-000000000099', method: 'mc.stop', params: { body: bodyId(1), deadline_s: 10, args: {} } },
  });
  rotatedLog.close();
  renameSync(rotatedPath, wireLogPath);
  const rRotated = await shipper2.shipOnce();
  assert.equal(rRotated.shipped, 1);
  assert.equal(ingested.at(-1).sessionId, rotatedRow.session);

  // Truncate-and-regrow past the old byteOffset on the same inode is caught by header fingerprint.
  truncateSync(wireLogPath, 0);
  appendFileSync(wireLogPath, `${validLines[0]}\n${validLines[1]}\n`);
  const rAfterTrunc = await shipper2.shipOnce();
  assert.equal(rAfterTrunc.shipped, 2);
});

test('gateway recovers the unshipped suffix of a prior log after a Traces outage', async t => {
  const wireLogPath = path.join(makeTempDir(t), 'wire.jsonl');
  const log = new WireLog(wireLogPath);
  const append = id => log.wire({
    server: 'archive-test', generation: 1, direction: 'to_adapter',
    message: { jsonrpc: '2.0', id, method: 'mc.stop', params: { body: bodyId(1), deadline_s: 10, args: {} } },
  });
  const prefix = append('prefix');
  const accepted = [];
  const attempts = [];
  let unavailable = false;
  const fetch = withTokenExchange('http://127.0.0.1:9443', 'test-service-access-token', async (_url, init) => {
    const { events } = JSON.parse(init.body);
    attempts.push(...events.map(event => event.eventId));
    if (unavailable) {
      unavailable = false;
      return Response.json({ code: 'unavailable' }, { status: 503 });
    }
    accepted.push(...events.map(event => event.eventId));
    return Response.json({ accepted: events.length, deduplicated: 0, traceIds: [events[0].traceId], objectKeys: [] });
  });
  const env = makeServiceJwtEnv('http://127.0.0.1:9999');
  const createShipper = wireLogPath => new WireLogTracesShipper({ wireLogPath, env, fetch, batchSize: 1, sinkOptions: { maxRetries: 0 } });
  await createShipper(wireLogPath).shipOnce();
  const suffix = append('suffix');
  log.close();
  appendFileSync(wireLogPath, '{"torn":');
  const original = readFileSync(wireLogPath);
  archiveWireLog(wireLogPath);
  new WireLog(wireLogPath).close();

  unavailable = true;
  let failed = 0;
  const recover = () => recoverArchivedWireLogs({
    wireLogPath, createShipper, pollMs: 10, signal: AbortSignal.timeout(1000),
    onError: error => { assert.equal(error.status, 503); failed++; },
  });
  await recover();

  const prefixId = `wire-${prefix.session}-${prefix.seq}`;
  const suffixId = `wire-${suffix.session}-${suffix.seq}`;
  assert.equal(failed, 1);
  assert.deepEqual(accepted, [prefixId, suffixId]);
  await recover(); // Rediscovery on a later restart must not post any events again.
  assert.deepEqual(attempts, [prefixId, suffixId, suffixId]);
  const archive = readdirSync(path.dirname(wireLogPath)).find(name => /^wire\.jsonl\.prev-\d+-[a-f0-9]{8}$/.test(name));
  assert.deepEqual(readFileSync(path.join(path.dirname(wireLogPath), archive)), original);
});

test('WireLogTracesShipper flushes incrementally under tight sink capacity and scrubs reflected secrets in errors', async t => {
  const dir = makeTempDir(t);
  const wireLogPath = path.join(dir, 'wire.jsonl');
  const wireLog = new WireLog(wireLogPath);
  for (let i = 1; i <= 2; i += 1) {
    wireLog.wire({
      server: 'srv-cap',
      generation: 1,
      direction: 'to_adapter',
      message: {
        jsonrpc: '2.0',
        id: `action-00000000-0000-4000-8000-00000000000${i}`,
        method: 'mc.stop',
        params: { body: bodyId(1), deadline_s: 10, args: {} },
      },
    });
  }
  wireLog.close();

  const received = [];
  const secretToken = 'reflected-bearer-secret-999';
  let reflectFailure = true;
  const shipper = new WireLogTracesShipper({
    wireLogPath,
    env: makeServiceJwtEnv('http://127.0.0.1:9998'),
    sinkOptions: { maxPendingEvents: 1, maxRetries: 0 },
    fetch: withTokenExchange('http://127.0.0.1:9443', secretToken, async (_url, init) => {
      if (reflectFailure) {
        reflectFailure = false;
        return new Response(JSON.stringify({ code: 'rejected', message: `bad token ${secretToken}` }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        });
      }
      const body = JSON.parse(init.body);
      received.push(...body.events);
      return new Response(JSON.stringify({
        accepted: body.events.length,
        deduplicated: 0,
        traceIds: [body.events[0].traceId],
        objectKeys: ['k'],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }),
  });

  // Reflected secret in HTTP error body must be scrubbed before escaping shipOnce.
  await assert.rejects(() => shipper.shipOnce(), err => {
    assert.equal(err.status, 400);
    assert.equal(err.message.includes(secretToken), false);
    return true;
  });

  // Next retry succeeds incrementally without wedging even with maxPendingEvents=1.
  const res = await shipper.shipOnce();
  assert.equal(res.shipped, 2);
  assert.equal(received.length, 2);
});

test('WireLogTracesShipper RS256 service JWT exchanges assertion and force-refreshes on HTTP 401', async t => {
  const dir = makeTempDir(t);
  const wireLogPath = path.join(dir, 'wire.jsonl');

  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
  const privateJwk = { ...(await exportJWK(privateKey)), kid: 'craftmax-svc-k1', alg: 'RS256' };

  const wireLog = new WireLog(wireLogPath);
  wireLog.wire({
    server: 'srv-jwt',
    generation: 1,
    direction: 'to_adapter',
    message: { jsonrpc: '2.0', id: 'action-00000000-0000-4000-8000-000000000042', method: 'mc.stop', params: { body: bodyId(1), deadline_s: 10, args: {} } },
  });
  wireLog.close();

  let tokenExchangeCount = 0;
  let ingestAttempts = 0;
  const mockFetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url === 'http://127.0.0.1:9443/token') {
      tokenExchangeCount += 1;
      const bodyText = typeof input === 'string' ? String(init.body) : await input.text();
      const params = new URLSearchParams(bodyText);
      assert.equal(params.get('grant_type'), 'client_credentials');
      assert.equal(params.get('client_id'), 'svc-craftmax-traces');
      assert.equal(params.get('resource'), 'http://127.0.0.1:9444');
      assert.equal(params.get('scope'), 'traces:ingest');
      const assertion = params.get('client_assertion');
      const verified = await jwtVerify(assertion, publicKey, {
        issuer: 'svc-craftmax-traces',
        subject: 'svc-craftmax-traces',
        audience: 'http://127.0.0.1:9443',
      });
      assert.equal(verified.protectedHeader.kid, 'craftmax-svc-k1');
      assert.equal(verified.protectedHeader.alg, 'RS256');
      return new Response(JSON.stringify({
        access_token: `service-access-jwt-v${tokenExchangeCount}`,
        token_type: 'Bearer',
        expires_in: 300,
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }

    assert.equal(url, 'http://127.0.0.1:9444/v1/ingest');
    ingestAttempts += 1;
    const authHeader = init.headers.authorization;
    if (ingestAttempts === 1) {
      assert.equal(authHeader, 'Bearer service-access-jwt-v1');
      return new Response(JSON.stringify({ code: 'unauthorized', message: 'expired' }), { status: 401 });
    }
    assert.equal(authHeader, 'Bearer service-access-jwt-v2');
    const payload = JSON.parse(init.body);
    return new Response(JSON.stringify({
      accepted: payload.events.length,
      deduplicated: 0,
      traceIds: [payload.events[0].traceId],
      objectKeys: ['obj-jwt'],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };

  const shipper = new WireLogTracesShipper({
    wireLogPath,
    env: {
      TRACES_BASE_URL: 'http://127.0.0.1:9444',
      IDENTITY_ISSUER: 'http://127.0.0.1:9443',
      TRACES_SERVICE_CLIENT_ID: 'svc-craftmax-traces',
      TRACES_SERVICE_PRIVATE_JWK: JSON.stringify(privateJwk),
    },
    fetch: mockFetch,
  });
  const res = await shipper.shipOnce();
  assert.equal(res.shipped, 1);
  assert.equal(tokenExchangeCount, 2);
  assert.equal(ingestAttempts, 2);

  // Missing TRACES_BASE_URL fails closed even when all TRACES_SERVICE_* vars (including RESOURCE) are set.
  assert.throws(() => resolveTracesConfig({
    IDENTITY_ISSUER: 'http://127.0.0.1:9443',
    TRACES_SERVICE_CLIENT_ID: 'svc-craftmax-traces',
    TRACES_SERVICE_RESOURCE: 'http://127.0.0.1:9444',
    TRACES_SERVICE_PRIVATE_JWK: JSON.stringify(privateJwk),
  }), /TRACES_BASE_URL/);
});

test('WireLogTracesShipper signs cleanly with single-line escaped PEM env var and normalizes null otelTraceId', async t => {
  const dir = makeTempDir(t);
  const wireLogPath = path.join(dir, 'wire.jsonl');
  const wireLog = new WireLog(wireLogPath);
  wireLog.wire({
    server: 'srv-pem',
    generation: 1,
    direction: 'to_adapter',
    message: { jsonrpc: '2.0', id: 'action-00000000-0000-4000-8000-000000000043', method: 'mc.stop', params: { body: bodyId(1), deadline_s: 10, args: {} } },
  });
  wireLog.close();

  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
  const pkcs8Pem = await exportPKCS8(privateKey);
  const singleLineLfPem = pkcs8Pem.trim().replace(/\n/g, '\\n');
  const singleLineCrlfPem = pkcs8Pem.trim().replace(/\n/g, '\\r\\n');

  for (const [idx, escapedPem] of [singleLineLfPem, singleLineCrlfPem].entries()) {
    let seenScope = null;
    const mockFetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url === 'http://127.0.0.1:9443/token') {
        const bodyText = typeof input === 'string' ? String(init.body) : await input.text();
        const params = new URLSearchParams(bodyText);
        seenScope = params.get('scope');
        const verified = await jwtVerify(params.get('client_assertion'), publicKey, {
          issuer: 'svc-craftmax-pem',
          subject: 'svc-craftmax-pem',
          audience: 'http://127.0.0.1:9443',
        });
        assert.equal(verified.protectedHeader.kid, 'craftmax-pem-k1');
        assert.equal(verified.protectedHeader.alg, 'RS256');
        return new Response(JSON.stringify({
          access_token: 'pem-access-jwt',
          token_type: 'Bearer',
          expires_in: 300,
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      const payload = JSON.parse(init.body);
      return new Response(JSON.stringify({
        accepted: payload.events.length,
        deduplicated: 0,
        traceIds: [payload.events[0].traceId],
        objectKeys: ['obj-pem'],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    const shipper = new WireLogTracesShipper({
      wireLogPath,
      checkpointPath: path.join(dir, `pem-${idx}.cursor.json`),
      env: {
        TRACES_BASE_URL: 'http://127.0.0.1:9444',
        IDENTITY_ISSUER: 'http://127.0.0.1:9443',
        TRACES_SERVICE_CLIENT_ID: 'svc-craftmax-pem',
        TRACES_SERVICE_KEY_ID: 'craftmax-pem-k1',
        TRACES_SERVICE_PRIVATE_KEY_PEM: escapedPem,
      },
      fetch: mockFetch,
    });
    const res = await shipper.shipOnce();
    assert.equal(res.shipped, 1);
    assert.equal(seenScope, 'traces:ingest');
  }

  const normalized = normalizeEpisodeBinding({ appId: 'craftmax', traceId: 'tr_null_otel', otelTraceId: null });
  assert.deepEqual(normalized, {
    appId: 'craftmax',
    traceId: 'tr_null_otel',
    otelTraceId: deriveOtelTraceId('tr_null_otel'),
  });
});

test('mapWireLogRecordToTraceEvent rejects invalid records', () => {
  assert.throws(() => mapWireLogRecordToTraceEvent({ version: 99 }), /invalid wire log record/);
});
