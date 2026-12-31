import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import tls from 'node:tls';
import { once } from 'node:events';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { localIdentityConfiguration } from '@softmax-universe/identity';
import { validateMessage } from '../../driver/src/schema.mjs';
import { Connector } from '../index.mjs';
import { MeshDiscovery } from '../mesh.mjs';
import {
  assertRemoteTlsUrl,
  assertSafeUnixSocketPath,
  createAdapterServiceTokenProvider,
  createRemoteTlsAdapterServer,
  createServiceJwtVerifier,
  createUnixAdapterServer,
  readLegacyTokenFile,
  resetLegacyTokenFileWarnings,
} from '../adapter-transport.mjs';
import { bodyId, endpoint, until } from './endpoint.mjs';

const helloResult = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/hello.result.json', import.meta.url))).message.result;
const appearedTemplate = JSON.parse(readFileSync(new URL('../../spec/v0.1/examples/valid/event.body.appeared.json', import.meta.url))).message;

function attachFixtureAdapterProtocol(ws) {
  let seq = 0;
  ws.on('message', raw => {
    const msg = JSON.parse(raw.toString('utf8'));
    assert.equal(validateMessage('to_adapter', msg).ok, true, `invalid wire message: ${msg.method}`);
    if (msg.method === 'hello') {
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: structuredClone(helloResult) }));
      const ev = structuredClone(appearedTemplate);
      ev.params.body = bodyId(1);
      ev.params.seq = ++seq;
      ev.params.at = Date.now();
      ws.send(JSON.stringify(ev));
      return;
    }
    ws.send(JSON.stringify({
      jsonrpc: '2.0',
      id: msg.id,
      result: { status: 'done', code: 'stopped', note: '', evidence: { cancelled: null } },
    }));
  });
}

// behavior: transport.credential-acquisition-deadline
const flushAcquisition = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

test('stalled credentials leave dialing on deadline and exhaust bounded auth retries', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [], statuses = [];
  const c = new Connector({ servers: [{ id: 'stall', url: 'ws://127.0.0.1:1',
    maxAuthRetries: 1, credential: ({ forceRefresh }) => {
      calls.push(forceRefresh); return new Promise(() => {});
    } }], handshakeMs: 50, random: () => 0 });
  t.after(() => c.stop());
  c.on('status', s => statuses.push(s));
  c.start();
  await flushAcquisition();
  const s = c.servers.get('stall');
  assert.equal(s.dialing, true);
  t.mock.timers.tick(49);
  assert.equal(s.dialing, true);
  t.mock.timers.tick(1);
  assert.equal(s.dialing, false);
  assert.equal(s.credentialTimer, null);
  assert.equal(statuses[0].state, 'backoff');
  t.mock.timers.tick(statuses[0].delayMs);
  await flushAcquisition();
  assert.deepEqual(calls, [false, true]);
  t.mock.timers.tick(50);
  assert.equal(s.dialing, false);
  assert.equal(s.disabled, true);
  assert.equal(statuses.at(-1).state, 'refused');
  t.mock.timers.tick(100_000);
  await flushAcquisition();
  assert.equal(calls.length, 2);
  assert.equal(s.ws, null);
  assert.equal((await c.act('mc.stop', bodyId(1))).result.code, 'disconnected');
});

test('late credential settlement cannot open a socket or clear a newer acquisition deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const resolves = [], statuses = [];
  const c = new Connector({ servers: [{ id: 'late', url: 'ws://127.0.0.1:1',
    maxAuthRetries: 1, credential: () => new Promise(resolve => resolves.push(resolve)) }],
    handshakeMs: 50, random: () => 0 });
  t.after(() => c.stop());
  c.on('status', s => statuses.push(s));
  c.start();
  await flushAcquisition();
  const s = c.servers.get('late'), oldSeq = s.dialSeq;
  t.mock.timers.tick(50);
  assert.ok(s.dialSeq > oldSeq);
  t.mock.timers.tick(statuses[0].delayMs);
  await flushAcquisition();
  const timer = s.credentialTimer;
  resolves[0]('stale-fixture-secret');
  await flushAcquisition();
  assert.equal(s.ws, null);
  assert.equal(s.generation, 0);
  assert.equal(s.dialing, true);
  assert.equal(s.credentialTimer, timer);
  assert.equal(c.credentials.has('stale-fixture-secret'), false);
  t.mock.timers.tick(50);
  assert.equal(s.disabled, true);
  resolves[1]('also-stale-fixture-secret');
  await flushAcquisition();
  assert.equal(s.ws, null);
});

test('stop, removal and replacement cancel credential acquisition without sends', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const operation of ['stop', 'remove', 'replace']) {
    let resolve;
    const statuses = [];
    const config = { id: 'cancel', url: 'ws://127.0.0.1:1',
      credential: () => new Promise(r => { resolve = r; }) };
    const c = new Connector({ servers: [config], handshakeMs: 50 });
    t.after(() => c.stop());
    c.on('status', s => statuses.push(s));
    c.start();
    await flushAcquisition();
    const old = c.servers.get('cancel');
    if (operation === 'stop') c.stop();
    else c.reconcileServers(operation === 'remove' ? [] : [{ ...config,
      credential: () => new Promise(() => {}) }]);
    await flushAcquisition();
    assert.equal(old.credentialTimer, null);
    assert.equal(old.dialing, false);
    resolve('cancelled-fixture-secret');
    await flushAcquisition();
    assert.equal(old.ws, null);
    assert.equal(old.generation, 0);
    assert.equal(c.credentials.has('cancelled-fixture-secret'), false);
    c.stop();
    t.mock.timers.tick(100_000);
    assert.equal(statuses.some(s => s.state === 'backoff' || s.state === 'refused'), false);
  }
});

test('normal dynamic acquisition clears deadline and keeps authenticated socket ready', async t => {
  const ep = await endpoint(t, { token: 'service-jwt-header' });
  const calls = [];
  const { token: _token, ...config } = ep.config;
  const c = new Connector({ servers: [{ ...config, credential: async options => {
    calls.push(options); return 'normal-fixture-secret';
  } }], handshakeMs: 100 });
  t.after(() => c.stop());
  c.start();
  await until(() => c.routes.has(bodyId(1)));
  assert.equal(c.servers.get('a').credentialTimer, null);
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(c.health()[0].ready, true);
  assert.deepEqual(calls, [{ forceRefresh: false }]);
  assert.equal(ep.connections, 1);
  assert.equal(ep.applications.length, 0);
});

function makeSelfSignedCert(dir) {
  const keyPath = path.join(dir, 'server.key');
  const certPath = path.join(dir, 'server.crt');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', keyPath, '-out', certPath,
    '-days', '1', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost',
  ], { stdio: 'ignore' });
  return { key: readFileSync(keyPath), cert: readFileSync(certPath) };
}

// behavior: transport.server-pre-upgrade-shutdown
for (const stage of ['unix-idle', 'unix-headers', 'tls-headers', 'tls-handshake']) {
  test(`${stage}: owned shutdown closes pre-upgrade peers promptly`, { timeout: 5000 }, async t => {
    const dir = mkdtempSync(path.join(tmpdir(), 'cm-pre-upgrade-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const unix = stage.startsWith('unix');
    let authentications = 0, connections = 0;
    const authenticate = () => { authentications++; return new Promise(() => {}); };
    const options = { authTimeoutMs: 60_000, onConnection: () => { connections++; } };
    const adapter = unix
      ? await createUnixAdapterServer({ ...options, socketPath: path.join(dir, 'run/a.sock'),
        getPeerCredentials: authenticate })
      : await createRemoteTlsAdapterServer({ ...options, tlsOptions: makeSelfSignedCert(dir),
        verifier: { verifyRequest: authenticate } });
    adapter.server.headersTimeout = 60_000;
    const sockets = new Set();
    const track = socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); };
    adapter.server.on('connection', track);
    adapter.server.on('secureConnection', track);
    let closing;
    t.after(async () => {
      for (const socket of sockets) socket.destroy(); // Also clean up when run against the buggy base.
      await (closing ?? adapter.close());
    });
    const accepted = once(adapter.server, 'connection');
    const secure = stage === 'tls-headers' ? once(adapter.server, 'secureConnection') : null;
    const client = unix ? net.connect(adapter.socketPath)
      : stage === 'tls-handshake' ? net.connect(adapter.port, '127.0.0.1')
        : tls.connect({ host: '127.0.0.1', port: adapter.port, rejectUnauthorized: false });
    t.after(() => client.destroy());
    client.on('error', () => {});
    client.resume();
    const peerClosed = new Promise(resolve => client.once('close', resolve));
    await once(client, stage === 'tls-headers' ? 'secureConnect' : 'connect');
    const [rawSocket] = await accepted;
    const socket = secure ? (await secure)[0] : rawSocket;
    if (stage.endsWith('headers')) {
      const received = once(socket, 'data');
      client.write('GET / HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\n');
      await received; // The incomplete request is held by HTTP, not authentication.
    }
    assert.equal(authentications, 0);
    assert.equal(adapter.wss.clients.size, 0);
    let timer;
    try {
      closing = adapter.close();
      await Promise.race([
        Promise.all([closing, peerClosed]),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('shutdown waited for a pre-upgrade deadline')), 1000); }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    assert.equal(client.destroyed, true);
    assert.equal(authentications, 0);
    assert.equal(connections, 0);
    assert.equal(adapter.server.listening, false);
    if (unix) assert.throws(() => statSync(adapter.socketPath), { code: 'ENOENT' });
  });
}

// behavior: transport.server-auth-deadline
// Real offline upgrade sockets, with only the authentication clock advanced manually.
for (const transport of ['unix', 'tls']) {
  for (const end of ['expiration', 'shutdown', 'disconnect']) {
    for (const settlement of ['resolve', 'reject']) {
      test(`${transport} pending authentication: ${end} fences late ${settlement}`, { timeout: 5000 }, async t => {
        const dir = mkdtempSync(path.join(tmpdir(), 'cm-auth-'));
        t.after(() => rmSync(dir, { recursive: true, force: true }));
        t.mock.timers.enable({ apis: ['setTimeout'] });
        let resolveAuth, rejectAuth, entered, pendingSocket, connections = 0;
        const started = new Promise(resolve => { entered = resolve; });
        const held = new Promise((resolve, reject) => { resolveAuth = resolve; rejectAuth = reject; });
        const authenticate = socket => { pendingSocket = socket; entered(); return held; };
        const options = { authTimeoutMs: 50, onConnection: () => { connections++; } };
        const server = transport === 'unix'
          ? await createUnixAdapterServer({ ...options, socketPath: path.join(dir, 'run/a.sock'),
            getPeerCredentials: authenticate })
          : await createRemoteTlsAdapterServer({ ...options, tlsOptions: makeSelfSignedCert(dir),
            verifier: { verifyRequest: req => authenticate(req.socket) } });
        let closed = false;
        t.after(async () => {
          pendingSocket?.destroy(); // Keep a failed assertion from hanging teardown on the old server.
          if (!closed) await server.close();
        });
        const client = transport === 'unix' ? net.connect(server.socketPath)
          : tls.connect({ host: '127.0.0.1', port: server.port, rejectUnauthorized: false });
        t.after(() => client.destroy());
        client.on('error', () => {});
        client.resume();
        const clientClosed = once(client, 'close');
        await once(client, transport === 'unix' ? 'connect' : 'secureConnect');
        client.write('GET / HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n');
        await started;
        const serverClosed = once(pendingSocket, 'close');
        assert.equal(pendingSocket.destroyed, false);
        if (end === 'expiration') {
          t.mock.timers.tick(49);
          assert.equal(pendingSocket.destroyed, false);
          t.mock.timers.tick(1);
          assert.equal(pendingSocket.destroyed, true);
        } else if (end === 'shutdown') {
          const closing = server.close();
          assert.equal(pendingSocket.destroyed, true);
          await closing; // Must not depend on authentication settlement.
          closed = true;
        } else {
          pendingSocket.destroy(); // Exercise the pending socket's close cleanup directly.
        }
        await Promise.all([clientClosed, serverClosed]);
        // Settle before close in expiry/disconnect cases to test those fences independently.
        // Any attempted upgrade after cancellation is a failure, even without onConnection.
        let upgrades = 0;
        server.wss.handleUpgrade = () => { upgrades++; };
        if (settlement === 'resolve') resolveAuth(transport === 'unix'
          ? { uid: process.getuid(), pid: process.pid } : { subject_type: 'service' });
        else rejectAuth(new Error('private verifier failure must not escape'));
        await flushAcquisition();
        await new Promise(resolve => setImmediate(resolve));
        t.mock.timers.tick(100_000);
        assert.equal(upgrades, 0);
        assert.equal(connections, 0);
        assert.equal(server.wss.clients.size, 0);
        if (!closed) { await server.close(); closed = true; }
        // node:test also fails on any late unhandled rejection.
      });
    }
  }
}

test('Co-located Unix domain socket enforces 0700/0600, peer UID check, and completes full Connector round-trip', async t => {
  const base = mkdtempSync(path.join(tmpdir(), 'cm-u-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const sockDir = path.join(base, 'run');
  const socketPath = path.join(sockDir, 'a.sock');

  const peers = [];
  const server = await createUnixAdapterServer({
    socketPath,
    getPeerCredentials: () => ({ uid: process.getuid(), pid: process.pid }),
    onConnection: (ws, info) => {
      peers.push(info.peer);
      attachFixtureAdapterProtocol(ws);
    },
  });
  t.after(() => server.close());

  assert.equal(statSync(sockDir).mode & 0o777, 0o700);
  assert.equal(statSync(socketPath).mode & 0o777, 0o600);

  const c = new Connector({ servers: [{ id: 'local-unix', socketPath }], minIntervalMs: 1 });
  t.after(() => c.stop());
  c.start();
  await until(() => c.routes.has(bodyId(1)));

  const outcome = await c.act('mc.stop', bodyId(1));
  assert.equal(outcome.source, 'adapter');
  assert.equal(outcome.result.code, 'stopped');
  assert.equal(peers.length, 1);
  assert.equal(peers[0].uid, process.getuid());
  assert.equal(peers[0].verifiedBy, 'peer-credentials');
});

test('Unix domain socket rejects symlinks, permissive modes, and mismatched peer UID', async t => {
  const base = mkdtempSync(path.join(tmpdir(), 'cm-ub-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));

  // Permissive 0755 dir rejected.
  const badDir = path.join(base, 'open');
  mkdirSync(badDir, { mode: 0o755 });
  chmodSync(badDir, 0o755);
  await assert.rejects(() => createUnixAdapterServer({
    socketPath: path.join(badDir, 'a.sock'),
    onConnection: () => {},
  }), /0700/);

  // Symlink parent dir rejected.
  const goodDir = path.join(base, 'priv');
  mkdirSync(goodDir, { mode: 0o700 });
  const linkDir = path.join(base, 'linkdir');
  symlinkSync(goodDir, linkDir);
  await assert.rejects(() => createUnixAdapterServer({
    socketPath: path.join(linkDir, 'a.sock'),
    onConnection: () => {},
  }), /symlink/);

  // Symlink socket path rejected.
  const validSock = path.join(goodDir, 's.sock');
  const srv = await createUnixAdapterServer({
    socketPath: validSock,
    getPeerCredentials: () => ({ uid: process.getuid() + 1, pid: process.pid }),
    onConnection: () => { throw new Error('must never accept mismatched UID'); },
  });
  t.after(() => srv.close());

  const linkSock = path.join(goodDir, 's-link.sock');
  symlinkSync(validSock, linkSock);
  await assert.rejects(() => assertSafeUnixSocketPath(linkSock), /symlink/);

  // Mismatched peer UID is refused with 403 before WebSocket upgrade.
  const statuses = [];
  const c = new Connector({ servers: [{ id: 'wrong-uid', socketPath: validSock }], minIntervalMs: 1 });
  c.on('status', s => statuses.push(s));
  t.after(() => c.stop());
  c.start();
  await until(() => statuses.some(s => s.state === 'refused'));
  assert.equal(c.routes.size, 0);

  // Permissive 0644 socket file rejected client-side before dialing.
  chmodSync(validSock, 0o644);
  await assert.rejects(() => assertSafeUnixSocketPath(validSock), /0600/);
});

test('Remote TLS + RS256 service JWT rejects plaintext non-loopback, verifies JWKS, and refreshes on 401', async t => {
  assert.throws(() => assertRemoteTlsUrl('http://adapter.example.com'), /requires TLS/);
  assert.throws(() => assertRemoteTlsUrl('ws://adapter.example.com'), /requires TLS/);
  assert.equal(assertRemoteTlsUrl('https://adapter.example.com').protocol, 'https:');

  const dir = mkdtempSync(path.join(tmpdir(), 'cm-tls-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const tls = makeSelfSignedCert(dir);

  const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true });
  const publicJwk = { ...(await exportJWK(publicKey)), kid: 'idp-k1', alg: 'RS256', use: 'sig' };
  const issuer = 'https://identity.softmax.com';
  const audience = 'https://adapter.craftmax.test';
  const identityConfiguration = localIdentityConfiguration(issuer, audience, { keys: [publicJwk] });

  const signToken = ({
    subjectType = 'service',
    scope = 'craftmax:adapter',
    aud = audience,
    expSeconds = 300,
    clientId = 'svc-craftmax-connector',
  } = {}) => new SignJWT({
    subject_type: subjectType,
    client_id: clientId,
    scope,
    ...(subjectType === 'service' ? { workload_generation: 1 } : { sid: 'sess-1', grant_id: 'g-1' }),
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'idp-k1', typ: 'at+jwt' })
    .setIssuer(issuer)
    .setSubject(subjectType === 'service' ? `service:${clientId}` : 'user:alice')
    .setAudience(aud)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + expSeconds)
    .sign(privateKey);

  const verifier = createServiceJwtVerifier({
    identityConfiguration,
    requiredScopes: ['craftmax:adapter'],
    allowedClientIds: ['svc-craftmax-connector'],
  });

  // Reject non-service, wrong-scope, wrong-audience, and expired tokens.
  assert.equal(await verifier.verifyBearerToken(await signToken({ subjectType: 'person' })), null);
  assert.equal(await verifier.verifyBearerToken(await signToken({ scope: 'traces:write' })), null);
  assert.equal(await verifier.verifyBearerToken(await signToken({ aud: 'https://other.test' })), null);
  assert.equal(await verifier.verifyBearerToken(await signToken({ expSeconds: -60 })), null);

  const principals = [];
  const remoteServer = await createRemoteTlsAdapterServer({
    tlsOptions: tls,
    verifier,
    onConnection: (ws, info) => {
      principals.push(info.principal);
      attachFixtureAdapterProtocol(ws);
    },
  });
  t.after(() => remoteServer.close());

  const expiredJwt = await signToken({ expSeconds: -30 });
  const validJwt = await signToken({ expSeconds: 300 });
  const credentialCalls = [];
  const c = new Connector({
    servers: [{
      id: 'remote-tls',
      url: remoteServer.url,
      tls: { ca: tls.cert },
      credential: async ({ forceRefresh }) => {
        credentialCalls.push({ forceRefresh });
        return forceRefresh ? validJwt : expiredJwt;
      },
    }],
    minIntervalMs: 1,
    random: () => 0,
  });
  t.after(() => c.stop());

  c.start();
  await until(() => c.routes.has(bodyId(1)));
  assert.deepEqual(credentialCalls, [{ forceRefresh: false }, { forceRefresh: true }]);
  assert.equal(principals.length, 1);
  assert.equal(principals[0].subject_type, 'service');
  assert.equal(principals[0].client_id, 'svc-craftmax-connector');

  const outcome = await c.act('mc.stop', bodyId(1));
  assert.equal(outcome.source, 'adapter');
  assert.equal(outcome.result.code, 'stopped');

  // Partial or removed legacy adapter service JWT config fails closed (never silently falls back to TokenFile).
  assert.throws(() => createAdapterServiceTokenProvider({ ADAPTER_SERVICE_RESOURCE: 'https://adapter.example' }));
  assert.throws(() => createAdapterServiceTokenProvider({ ADAPTER_SERVICE_SCOPES: 'craftmax:adapter' }));
  for (const removed of [
    'ADAPTER_IDENTITY_ISSUER',
    'ADAPTER_SERVICE_PRIVATE_JWK_PATH',
    'ADAPTER_SERVICE_PRIVATE_KEY_PEM_PATH',
    'ADAPTER_SERVICE_KEY_ALG',
  ]) {
    assert.throws(() => createAdapterServiceTokenProvider({ [removed]: 'stale-value' }, { resource: 'https://adapter.example' }), /unsupported/);
  }

  // Reconciling updated maxAuthRetries / TLS rotates server entry instead of ignoring changes.
  const beforeGen = c.health()[0].generation;
  c.reconcileServers([{
    id: 'remote-tls',
    url: remoteServer.url,
    tls: { ca: tls.cert },
    maxAuthRetries: 5,
    credential: async () => validJwt,
  }]);
  await until(() => c.health()[0].generation > beforeGen && c.routes.has(bodyId(1)));
  assert.equal(c.servers.get('remote-tls').maxAuthRetries, 5);
});

test('Legacy TokenFile emits a one-time deprecation warning without leaking secrets and enforces 0600/no-symlink', async t => {
  resetLegacyTokenFileWarnings();
  const dir = mkdtempSync(path.join(tmpdir(), 'cm-legacy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const secret = 'legacy-secret-token-never-log';
  const tokenPath = path.join(dir, 'adapter.token');
  writeFileSync(tokenPath, `${secret}\n`, { mode: 0o600 });

  const warnings = [];
  const t1 = await readLegacyTokenFile(tokenPath, { warn: msg => warnings.push(msg), label: 'test-legacy' });
  const t2 = await readLegacyTokenFile(tokenPath, { warn: msg => warnings.push(msg), label: 'test-legacy' });
  assert.equal(t1, secret);
  assert.equal(t2, secret);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /DEPRECATED.*Unix domain socket.*service JWT/i);
  assert.equal(warnings[0].includes(secret), false);

  // Reject symlink and permissive permissions.
  const link = path.join(dir, 'link.token');
  symlinkSync(tokenPath, link);
  await assert.rejects(() => readLegacyTokenFile(link, { warn: () => {}, label: 'test-legacy' }));
  chmodSync(tokenPath, 0o644);
  await assert.rejects(() => readLegacyTokenFile(tokenPath, { warn: () => {}, label: 'test-legacy' }), /unsafe/);

  // MeshDiscovery accepts socketPath entries cleanly.
  const sockDir = path.join(dir, 'run');
  const sockPath = path.join(sockDir, 'm.sock');
  const server = await createUnixAdapterServer({
    socketPath: sockPath,
    onConnection: ws => attachFixtureAdapterProtocol(ws),
  });
  t.after(() => server.close());

  const snapshotFile = path.join(dir, 'mesh.json');
  writeFileSync(snapshotFile, JSON.stringify({ version: 1, servers: [{ id: 'mesh-u', socketPath: 'run/m.sock' }] }));
  const c = new Connector({ servers: [], minIntervalMs: 1 });
  const mesh = new MeshDiscovery(c, { source: snapshotFile, secretRoot: dir, pollMs: 50 });
  t.after(() => { mesh.stop(); c.stop(); });
  c.start();
  assert.equal(await mesh.poll(), true);
  await until(() => c.routes.has(bodyId(1)));
});
