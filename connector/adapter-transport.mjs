// Secure adapter transport layer:
// 1. Co-located default: Unix domain socket (0600 inside 0700 dir, rejecting symlinks) + peer UID check.
// 2. Remote option: HTTPS/WSS TLS + identity.softmax.com RS256 service JWT verification (JWKS).
// 3. Legacy TokenFile transition: opt-in fallback with one-time deprecation notice (sunset in Phase 5B).
import { chmod, lstat, unlink } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { dirname } from 'node:path';
import { WebSocketServer } from 'ws';
import { remoteIdentityConfiguration, verifyAccessToken } from '@softmax-universe/identity';
import { createServiceTokenProviderFromEnv } from '@softmax-universe/identity/service';
import {
  assertRemoteTlsUrl,
  assertSafeUnixSocketDir,
  assertSafeUnixSocketPath,
  assertSafeUnixSocketPathSync,
  isUnixSocketUrl,
  parseUnixSocketTarget,
  prepareUnixSocketDir,
  readLegacyTokenFile,
  resetLegacyTokenFileWarnings,
  warnLegacyTokenFileOnce,
} from './transport-guard.mjs';

export {
  assertRemoteTlsUrl,
  assertSafeUnixSocketDir,
  assertSafeUnixSocketPath,
  assertSafeUnixSocketPathSync,
  isUnixSocketUrl,
  parseUnixSocketTarget,
  prepareUnixSocketDir,
  readLegacyTokenFile,
  resetLegacyTokenFileWarnings,
  warnLegacyTokenFileOnce,
};

const DEFAULT_IDENTITY_ISSUER = 'https://identity.softmax.com';
const DEFAULT_ADAPTER_SCOPES = Object.freeze(['craftmax:adapter']);
const REMOVED_ADAPTER_ENV_KEYS = Object.freeze([
  'ADAPTER_IDENTITY_ISSUER',
  'ADAPTER_SERVICE_PRIVATE_JWK_PATH',
  'ADAPTER_SERVICE_PRIVATE_KEY_PEM_PATH',
  'ADAPTER_SERVICE_KEY_ALG',
]);

export async function verifyUnixPeer(socket, {
  socketPath,
  expectedUid = process.getuid?.(),
  allowedPids,
  getPeerCredentials,
} = {}) {
  if (!socket || socket.remoteAddress) {
    throw new Error('expected Unix domain socket peer');
  }
  if (socketPath) {
    assertSafeUnixSocketPathSync(socketPath, { expectedUid });
  }
  const pidAllowlist = allowedPids === undefined ? null
    : (allowedPids instanceof Set ? allowedPids : new Set(allowedPids));

  if (typeof getPeerCredentials === 'function') {
    const peer = await getPeerCredentials(socket);
    if (!peer || !Number.isSafeInteger(peer.uid)) {
      throw new Error('unable to read Unix peer credentials');
    }
    if (expectedUid !== undefined && peer.uid !== expectedUid) {
      throw new Error('Unix peer UID mismatch');
    }
    if (pidAllowlist !== null) {
      if (!Number.isSafeInteger(peer.pid) || !pidAllowlist.has(peer.pid)) {
        throw new Error('Unix peer PID not allowed');
      }
    }
    return Object.freeze({
      uid: peer.uid,
      gid: Number.isSafeInteger(peer.gid) ? peer.gid : undefined,
      pid: Number.isSafeInteger(peer.pid) ? peer.pid : undefined,
      verifiedBy: 'peer-credentials',
    });
  }

  if (pidAllowlist !== null) {
    throw new Error('PID verification requires getPeerCredentials');
  }
  return Object.freeze({ uid: expectedUid, verifiedBy: 'kernel-dac-0700-0600' });
}

// Own sockets that WebSocketServer.clients cannot see until authentication finishes.
function createUpgradeGuard(authTimeoutMs) {
  if (!Number.isSafeInteger(authTimeoutMs) || authTimeoutMs < 1 || authTimeoutMs > 2_147_483_647) {
    throw new Error('authTimeoutMs must be a positive timer-safe integer');
  }
  const pending = new Map();
  let closing = false;
  return {
    begin(socket) {
      if (closing || socket.destroyed) {
        socket.destroy();
        return null;
      }
      let active = true;
      const finish = () => {
        active = false;
        clearTimeout(timer);
        pending.delete(socket);
        socket.off('close', finish);
        socket.off('error', destroy);
      };
      const destroy = () => { finish(); socket.destroy(); };
      const timer = setTimeout(destroy, authTimeoutMs);
      timer.unref?.();
      pending.set(socket, destroy);
      socket.once('close', finish);
      socket.once('error', destroy);
      return { active: () => active && !closing && !socket.destroyed, finish };
    },
    close() {
      closing = true;
      for (const destroy of pending.values()) destroy();
    },
  };
}

function listen(server, ...args) {
  return new Promise((resolve, reject) => {
    const onError = err => { server.off('listening', onListen); reject(err); };
    const onListen = () => { server.off('error', onError); resolve(); };
    server.once('error', onError);
    server.once('listening', onListen);
    server.listen(...args);
  });
}

// Track from accept, before HTTP headers or authentication exist. HTTPS exposes
// both the raw connection (including stalled TLS handshakes) and its TLSSocket;
// own both so destroying the raw socket cannot leave the HTTP wrapper waiting.
function trackServerConnections(server) {
  const sockets = new Set();
  let closing = false;
  const track = socket => {
    if (closing) { socket.destroy(); return; }
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  };
  server.on('connection', track);
  server.on('secureConnection', track);
  return {
    close() {
      closing = true;
      for (const socket of sockets) socket.destroy();
    },
  };
}

async function closeAdapterServer(upgrades, connections, wss, server) {
  upgrades.close();
  connections.close();
  for (const ws of wss.clients) ws.terminate();
  await new Promise(resolve => wss.close(() => resolve()));
  await new Promise(resolve => server.close(() => resolve()));
}

export async function createUnixAdapterServer({
  socketPath,
  expectedUid = process.getuid?.(),
  allowedPids,
  getPeerCredentials,
  onConnection,
  maxPayload = 65_536,
  authTimeoutMs = 10_000,
}) {
  if (typeof onConnection !== 'function') throw new Error('onConnection callback required');
  const upgrades = createUpgradeGuard(authTimeoutMs);
  const normalized = parseUnixSocketTarget(socketPath);
  await prepareUnixSocketDir(dirname(normalized), { expectedUid });
  const existing = await assertSafeUnixSocketPath(normalized, { expectedUid, mustExist: false });
  if (existing.exists) await unlink(normalized);
  const wss = new WebSocketServer({ noServer: true, maxPayload, perMessageDeflate: false });
  const server = http.createServer((_req, res) => {
    res.writeHead(426, { 'content-type': 'text/plain', connection: 'close' });
    res.end('Upgrade Required');
  });

  const connections = trackServerConnections(server);
  server.on('upgrade', (req, socket, head) => {
    const upgrade = upgrades.begin(socket);
    if (!upgrade) return;
    Promise.resolve()
      .then(() => verifyUnixPeer(socket, {
        socketPath: normalized,
        expectedUid,
        allowedPids,
        getPeerCredentials,
      }))
      .then(peer => {
        if (!upgrade.active()) return;
        wss.handleUpgrade(req, socket, head, ws => {
          onConnection(ws, { transport: 'unix', peer, req });
        });
      })
      .catch(() => {
        if (upgrade.active()) {
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          socket.destroy();
        }
      })
      .finally(upgrade.finish);
  });

  await listen(server, normalized);

  try {
    await chmod(normalized, 0o600);
    await assertSafeUnixSocketPath(normalized, { expectedUid, mustExist: true });
  } catch (error) {
    upgrades.close();
    await new Promise(resolve => server.close(() => resolve()));
    await unlink(normalized).catch(() => {});
    throw error;
  }

  return {
    socketPath: normalized,
    url: `ws+unix://${normalized}:/`,
    server,
    wss,
    async close() {
      await closeAdapterServer(upgrades, connections, wss, server);
      try {
        const st = await lstat(normalized);
        if (st.isSocket() && (expectedUid === undefined || st.uid === expectedUid)) {
          await unlink(normalized);
        }
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
    },
  };
}

export function createServiceJwtVerifier({
  issuer = DEFAULT_IDENTITY_ISSUER,
  audience,
  requiredScopes = [],
  allowedClientIds,
  identityConfiguration,
}) {
  let config;
  if (identityConfiguration) {
    config = identityConfiguration;
  } else {
    if (typeof audience !== 'string' || !audience.trim()) {
      throw new Error('service JWT verifier requires audience');
    }
    const parsedIssuer = assertRemoteTlsUrl(issuer, 'identity issuer').href.replace(/\/+$/, '');
    config = remoteIdentityConfiguration(parsedIssuer, audience.trim());
  }
  const scopes = [...requiredScopes].filter(Boolean);
  const clientAllowlist = allowedClientIds ? new Set(allowedClientIds) : null;

  async function verifyBearerToken(token) {
    if (typeof token !== 'string' || !token || /[\s\u0000-\u001f\u007f]/.test(token)) {
      return null;
    }
    const request = new Request('https://craftmax-adapter.invalid/', {
      headers: { authorization: `Bearer ${token}` },
    });
    const principal = await verifyAccessToken(request, config);
    if (!principal || principal.subject_type !== 'service') return null;
    if (clientAllowlist && !clientAllowlist.has(principal.client_id)) return null;
    if (scopes.length > 0) {
      const granted = new Set(String(principal.scope ?? '').split(/\s+/).filter(Boolean));
      for (const needed of scopes) {
        if (!granted.has(needed)) return null;
      }
    }
    return Object.freeze(principal);
  }

  async function verifyRequest(req) {
    const header = req?.headers?.authorization ?? req?.headers?.Authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null;
    return verifyBearerToken(header.slice(7));
  }

  return { verifyBearerToken, verifyRequest };
}

export async function createRemoteTlsAdapterServer({
  tlsOptions,
  verifier,
  host = '127.0.0.1',
  port = 0,
  onConnection,
  maxPayload = 65_536,
  authTimeoutMs = 10_000,
}) {
  if (!tlsOptions || !tlsOptions.key || !tlsOptions.cert) {
    throw new Error('remote adapter server requires TLS key and cert');
  }
  if (typeof verifier?.verifyRequest !== 'function') {
    throw new Error('remote adapter server requires service JWT verifier');
  }
  if (typeof onConnection !== 'function') throw new Error('onConnection callback required');

  const upgrades = createUpgradeGuard(authTimeoutMs);
  const wss = new WebSocketServer({ noServer: true, maxPayload, perMessageDeflate: false });
  const server = https.createServer(tlsOptions, (_req, res) => {
    res.writeHead(426, { 'content-type': 'text/plain', connection: 'close' });
    res.end('Upgrade Required');
  });

  const connections = trackServerConnections(server);
  server.on('upgrade', (req, socket, head) => {
    const upgrade = upgrades.begin(socket);
    if (!upgrade) return;
    Promise.resolve()
      .then(() => verifier.verifyRequest(req))
      .then(principal => {
        if (!upgrade.active()) return;
        if (!principal) {
          socket.write('HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Bearer error="invalid_token"\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
        wss.handleUpgrade(req, socket, head, ws => {
          onConnection(ws, { transport: 'tls-jwt', principal, req });
        });
      })
      .catch(() => {
        if (upgrade.active()) {
          socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
          socket.destroy();
        }
      })
      .finally(upgrade.finish);
  });

  await listen(server, port, host);

  const addr = server.address();
  const displayHost = host.includes(':') ? `[${host}]` : host;
  return {
    port: addr.port,
    url: `wss://${displayHost}:${addr.port}`,
    server,
    wss,
    async close() {
      await closeAdapterServer(upgrades, connections, wss, server);
    },
  };
}

export function createAdapterServiceTokenProvider(env = process.env, { resource, fetch: fetchImpl } = {}) {
  for (const key of REMOVED_ADAPTER_ENV_KEYS) {
    if (env?.[key] !== undefined) {
      throw new Error(`${key} is unsupported; use canonical IDENTITY_ISSUER and ADAPTER_SERVICE_* env vars`);
    }
  }
  const provider = createServiceTokenProviderFromEnv({
    prefix: 'ADAPTER_SERVICE',
    env,
    defaultIssuer: DEFAULT_IDENTITY_ISSUER,
    ...(resource ? { defaultResource: resource } : {}),
    defaultScopes: DEFAULT_ADAPTER_SCOPES,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });
  return provider ?? null;
}
