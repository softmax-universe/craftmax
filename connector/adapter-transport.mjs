// Secure adapter transport layer:
// 1. Co-located default: Unix domain socket (0600 inside 0700 dir, rejecting symlinks) + peer UID check.
// 2. Remote option: HTTPS/WSS TLS + identity.softmax.com RS256 service JWT verification (JWKS).
// 3. Legacy TokenFile transition: opt-in fallback with one-time deprecation notice (sunset in Phase 5B).
import { constants, lstatSync } from 'node:fs';
import { chmod, lstat, mkdir, open, unlink } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { dirname, isAbsolute, posix } from 'node:path';
import { WebSocketServer } from 'ws';
import { remoteIdentityConfiguration, verifyAccessToken } from '@softmax-universe/identity';
import { createServiceTokenProvider } from '@softmax-universe/identity/service';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const DEFAULT_IDENTITY_ISSUER = 'https://identity.softmax.com';
const DEFAULT_ADAPTER_SCOPES = Object.freeze(['craftmax:adapter']);
const MAX_UNIX_PATH_BYTES = process.platform === 'darwin' ? 103 : 107;
const MAX_SECRET_BYTES = 65_536;
const VALID_ALGS = new Set(['RS256', 'EdDSA']);

const ADAPTER_JWT_ENV_KEYS = Object.freeze([
  'ADAPTER_SERVICE_CLIENT_ID',
  'ADAPTER_SERVICE_PRIVATE_JWK',
  'ADAPTER_SERVICE_PRIVATE_JWK_PATH',
  'ADAPTER_SERVICE_PRIVATE_KEY_PEM',
  'ADAPTER_SERVICE_PRIVATE_KEY_PEM_PATH',
  'ADAPTER_SERVICE_KEY_ID',
  'ADAPTER_SERVICE_KEY_ALG',
  'ADAPTER_SERVICE_RESOURCE',
  'ADAPTER_SERVICE_SCOPES',
]);

const warnedLegacyLabels = new Set();

export function resetLegacyTokenFileWarnings() {
  warnedLegacyLabels.clear();
}

export function warnLegacyTokenFileOnce(label = 'TokenFile', warn = console.warn) {
  if (warnedLegacyLabels.has(label)) return false;
  warnedLegacyLabels.add(label);
  try {
    warn(
      `[DEPRECATED] ${label}: legacy TokenFile auth is deprecated and will be removed in Phase 5B. `
      + 'Migrate to a co-located Unix domain socket (0600 inside 0700 dir) or remote TLS with '
      + 'identity.softmax.com RS256 service JWTs.',
    );
  } catch { /* logging must not break caller */ }
  return true;
}

export async function readLegacyTokenFile(filePath, { warn = console.warn, label = 'TokenFile' } = {}) {
  warnLegacyTokenFileOnce(label, warn);
  const handle = await open(filePath, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_SECRET_BYTES || (stat.mode & 0o077) !== 0) {
      throw new Error('unsafe legacy token file');
    }
    const buf = Buffer.alloc(MAX_SECRET_BYTES + 1);
    let size = 0;
    while (size < buf.length) {
      const { bytesRead } = await handle.read(buf, size, buf.length - size, size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > MAX_SECRET_BYTES) throw new Error('legacy token file too large');
    const lines = buf.subarray(0, size).toString('utf8').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (lines.length < 1 || lines.length > 2) throw new Error('invalid legacy token file');
    const token = lines[0];
    if (!token || token.length > 4096 || /[\s\u0000-\u001f\u007f]/.test(token)) {
      throw new Error('invalid legacy token');
    }
    return token;
  } finally {
    await handle.close();
  }
}

export function parseUnixSocketTarget(urlOrPath) {
  if (typeof urlOrPath !== 'string' || !urlOrPath.length) {
    throw new Error('invalid unix socket target');
  }
  let socketPath;
  if (urlOrPath.startsWith('ws+unix://')) {
    const rest = urlOrPath.slice('ws+unix://'.length);
    const sep = rest.indexOf(':');
    if (sep !== -1) {
      const requestPath = rest.slice(sep + 1);
      if (requestPath !== '' && requestPath !== '/') {
        throw new Error('unix socket URL request path must be empty or /');
      }
    }
    socketPath = sep === -1 ? rest : rest.slice(0, sep);
  } else if (urlOrPath.startsWith('unix://')) {
    socketPath = urlOrPath.slice('unix://'.length);
  } else {
    socketPath = urlOrPath;
  }
  if (!socketPath || !isAbsolute(socketPath) || /[\u0000-\u001f\u007f?#]/.test(socketPath)) {
    throw new Error('unix socket path must be a clean absolute path');
  }
  if (socketPath.split('/').includes('..') || posix.normalize(socketPath) !== socketPath.replace(/\/+$/, '')) {
    throw new Error('unix socket path must be normalized without traversal');
  }
  if (Buffer.byteLength(socketPath, 'utf8') > MAX_UNIX_PATH_BYTES) {
    throw new Error('unix socket path exceeds OS limit');
  }
  return socketPath;
}

export function isUnixSocketUrl(url) {
  return typeof url === 'string' && (url.startsWith('ws+unix://') || url.startsWith('unix://'));
}

export function assertRemoteTlsUrl(urlString, label = 'adapter URL') {
  let parsed;
  try { parsed = new URL(urlString); } catch { throw new Error(`invalid ${label}`); }
  if (!['ws:', 'wss:', 'http:', 'https:'].includes(parsed.protocol)
      || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(`invalid ${label}`);
  }
  if (['ws:', 'http:'].includes(parsed.protocol) && !LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(`non-loopback ${label} requires TLS`);
  }
  return parsed;
}

function validateUnixDirStat(st, expectedUid) {
  if (st.isSymbolicLink()) throw new Error('unix socket directory must not be a symlink');
  if (!st.isDirectory()) throw new Error('unix socket parent must be a directory');
  if (expectedUid !== undefined && st.uid !== expectedUid) throw new Error('unix socket directory UID mismatch');
  if ((st.mode & 0o777) !== 0o700) throw new Error('unix socket directory must have 0700 permissions');
}

function validateUnixSocketStat(st, expectedUid) {
  if (st.isSymbolicLink()) throw new Error('unix socket path must not be a symlink');
  if (!st.isSocket()) throw new Error('unix socket path must be a socket');
  if (expectedUid !== undefined && st.uid !== expectedUid) throw new Error('unix socket UID mismatch');
  if ((st.mode & 0o777) !== 0o600) throw new Error('unix socket must have 0600 permissions');
}

function validateAncestorDirsSync(dirPath, expectedUid) {
  let cursor = dirname(dirPath);
  while (cursor && cursor !== dirname(cursor)) {
    const st = lstatSync(cursor);
    if (!st.isSymbolicLink()) {
      const worldWritable = (st.mode & 0o002) !== 0;
      const sticky = (st.mode & 0o1000) !== 0;
      if (worldWritable && !sticky) {
        throw new Error('unix socket ancestor directory is world-writable without sticky bit');
      }
      if (expectedUid !== undefined && st.uid !== 0 && st.uid !== expectedUid && ((st.mode & 0o022) !== 0)) {
        throw new Error('unix socket ancestor directory is writable by another user');
      }
    }
    cursor = dirname(cursor);
  }
}

export async function assertSafeUnixSocketDir(dirPath, { expectedUid = process.getuid?.() } = {}) {
  const st = await lstat(dirPath);
  validateUnixDirStat(st, expectedUid);
  validateAncestorDirsSync(dirPath, expectedUid);
  return { uid: st.uid, mode: st.mode & 0o777 };
}

export async function prepareUnixSocketDir(dirPath, { expectedUid = process.getuid?.() } = {}) {
  try {
    const existing = await lstat(dirPath);
    validateUnixDirStat(existing, expectedUid);
    return { uid: existing.uid, mode: existing.mode & 0o777 };
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  await mkdir(dirPath, { mode: 0o700 });
  await chmod(dirPath, 0o700);
  return assertSafeUnixSocketDir(dirPath, { expectedUid });
}

export async function assertSafeUnixSocketPath(socketPath, { expectedUid = process.getuid?.(), mustExist = true } = {}) {
  const normalized = parseUnixSocketTarget(socketPath);
  await assertSafeUnixSocketDir(dirname(normalized), { expectedUid });
  try {
    const st = await lstat(normalized);
    validateUnixSocketStat(st, expectedUid);
    return { exists: true, socketPath: normalized, uid: st.uid, mode: st.mode & 0o777 };
  } catch (error) {
    if (error?.code === 'ENOENT' && !mustExist) {
      return { exists: false, socketPath: normalized };
    }
    throw error;
  }
}

export function assertSafeUnixSocketPathSync(socketPath, { expectedUid = process.getuid?.() } = {}) {
  const normalized = parseUnixSocketTarget(socketPath);
  const parentDir = dirname(normalized);
  validateUnixDirStat(lstatSync(parentDir), expectedUid);
  validateAncestorDirsSync(parentDir, expectedUid);
  const st = lstatSync(normalized);
  validateUnixSocketStat(st, expectedUid);
  return { socketPath: normalized, uid: st.uid, mode: st.mode & 0o777 };
}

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

export async function createUnixAdapterServer({
  socketPath,
  expectedUid = process.getuid?.(),
  allowedPids,
  getPeerCredentials,
  onConnection,
  maxPayload = 65_536,
}) {
  if (typeof onConnection !== 'function') throw new Error('onConnection callback required');
  const normalized = parseUnixSocketTarget(socketPath);
  await prepareUnixSocketDir(dirname(normalized), { expectedUid });
  const existing = await assertSafeUnixSocketPath(normalized, { expectedUid, mustExist: false });
  if (existing.exists) await unlink(normalized);

  const wss = new WebSocketServer({ noServer: true, maxPayload, perMessageDeflate: false });
  const server = http.createServer((_req, res) => {
    res.writeHead(426, { 'content-type': 'text/plain', connection: 'close' });
    res.end('Upgrade Required');
  });

  server.on('upgrade', (req, socket, head) => {
    Promise.resolve()
      .then(() => verifyUnixPeer(socket, {
        socketPath: normalized,
        expectedUid,
        allowedPids,
        getPeerCredentials,
      }))
      .then(peer => {
        if (socket.destroyed) return;
        wss.handleUpgrade(req, socket, head, ws => {
          onConnection(ws, { transport: 'unix', peer, req });
        });
      })
      .catch(() => {
        if (!socket.destroyed) {
          socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
          socket.destroy();
        }
      });
  });

  await new Promise((resolve, reject) => {
    const onError = err => { server.off('listening', onListen); reject(err); };
    const onListen = () => { server.off('error', onError); resolve(); };
    server.once('error', onError);
    server.once('listening', onListen);
    server.listen(normalized);
  });

  try {
    await chmod(normalized, 0o600);
    await assertSafeUnixSocketPath(normalized, { expectedUid, mustExist: true });
  } catch (error) {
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
      for (const ws of wss.clients) ws.terminate();
      await new Promise(resolve => wss.close(() => resolve()));
      await new Promise(resolve => server.close(() => resolve()));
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
}) {
  if (!tlsOptions || !tlsOptions.key || !tlsOptions.cert) {
    throw new Error('remote adapter server requires TLS key and cert');
  }
  if (typeof verifier?.verifyRequest !== 'function') {
    throw new Error('remote adapter server requires service JWT verifier');
  }
  if (typeof onConnection !== 'function') throw new Error('onConnection callback required');

  const wss = new WebSocketServer({ noServer: true, maxPayload, perMessageDeflate: false });
  const server = https.createServer(tlsOptions, (_req, res) => {
    res.writeHead(426, { 'content-type': 'text/plain', connection: 'close' });
    res.end('Upgrade Required');
  });

  server.on('upgrade', (req, socket, head) => {
    Promise.resolve()
      .then(() => verifier.verifyRequest(req))
      .then(principal => {
        if (socket.destroyed) return;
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
        if (!socket.destroyed) {
          socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
          socket.destroy();
        }
      });
  });

  await new Promise((resolve, reject) => {
    const onError = err => { server.off('listening', onListen); reject(err); };
    const onListen = () => { server.off('error', onError); resolve(); };
    server.once('error', onError);
    server.once('listening', onListen);
    server.listen(port, host);
  });

  const addr = server.address();
  const displayHost = host.includes(':') ? `[${host}]` : host;
  return {
    port: addr.port,
    url: `wss://${displayHost}:${addr.port}`,
    server,
    wss,
    async close() {
      for (const ws of wss.clients) ws.terminate();
      await new Promise(resolve => wss.close(() => resolve()));
      await new Promise(resolve => server.close(() => resolve()));
    },
  };
}

function trimEnv(env, key) {
  const raw = env?.[key];
  return typeof raw === 'string' ? raw.trim() : '';
}

async function readPrivateKeyFile(filePath) {
  const handle = await open(filePath, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_SECRET_BYTES || (stat.mode & 0o077) !== 0) {
      throw new Error('private 0600 regular key file required');
    }
    return await handle.readFile('utf8');
  } finally {
    await handle.close();
  }
}

export function createAdapterServiceTokenProvider(env = process.env, { resource, fetch: fetchImpl } = {}) {
  const hasAny = ADAPTER_JWT_ENV_KEYS.some(key => trimEnv(env, key).length > 0);
  if (!hasAny) return null;

  const clientId = trimEnv(env, 'ADAPTER_SERVICE_CLIENT_ID');
  if (!clientId || /[\s\u0000-\u001f\u007f]/.test(clientId)) {
    throw new Error('ADAPTER_SERVICE_CLIENT_ID is required for adapter service JWT auth');
  }
  const jwkInline = trimEnv(env, 'ADAPTER_SERVICE_PRIVATE_JWK');
  const jwkPath = trimEnv(env, 'ADAPTER_SERVICE_PRIVATE_JWK_PATH');
  const pemInline = trimEnv(env, 'ADAPTER_SERVICE_PRIVATE_KEY_PEM');
  const pemPath = trimEnv(env, 'ADAPTER_SERVICE_PRIVATE_KEY_PEM_PATH');
  const sources = [
    jwkInline ? 'jwk' : null,
    jwkPath ? 'jwk_path' : null,
    pemInline ? 'pem' : null,
    pemPath ? 'pem_path' : null,
  ].filter(Boolean);
  if (sources.length !== 1) {
    throw new Error('configure exactly one adapter service signing key source');
  }
  const explicitKid = trimEnv(env, 'ADAPTER_SERVICE_KEY_ID');
  const explicitAlg = trimEnv(env, 'ADAPTER_SERVICE_KEY_ALG');
  if (explicitAlg && !VALID_ALGS.has(explicitAlg)) {
    throw new Error('ADAPTER_SERVICE_KEY_ALG must be RS256 or EdDSA');
  }

  const issuerRaw = trimEnv(env, 'ADAPTER_IDENTITY_ISSUER') || trimEnv(env, 'IDENTITY_ISSUER') || DEFAULT_IDENTITY_ISSUER;
  const issuer = assertRemoteTlsUrl(issuerRaw, 'ADAPTER_IDENTITY_ISSUER').href.replace(/\/+$/, '');
  const resolvedResource = resource || trimEnv(env, 'ADAPTER_SERVICE_RESOURCE');
  if (!resolvedResource) throw new Error('ADAPTER_SERVICE_RESOURCE is required for adapter service JWT auth');
  const scopesRaw = trimEnv(env, 'ADAPTER_SERVICE_SCOPES');
  const scopes = scopesRaw ? scopesRaw.split(/[\s,]+/).filter(Boolean) : [...DEFAULT_ADAPTER_SCOPES];

  const parseJwk = raw => {
    let jwk;
    try { jwk = JSON.parse(raw); } catch { throw new Error('invalid adapter service JWK'); }
    const kid = explicitKid || (typeof jwk?.kid === 'string' ? jwk.kid.trim() : '');
    if (!jwk || typeof jwk !== 'object' || Array.isArray(jwk) || !kid) {
      throw new Error('adapter service JWK requires kid');
    }
    const alg = explicitAlg || (typeof jwk.alg === 'string' ? jwk.alg.trim() : '') || (jwk.kty === 'OKP' ? 'EdDSA' : 'RS256');
    if (!VALID_ALGS.has(alg)) throw new Error('unsupported adapter service signing algorithm');
    return { kid, alg, privateJwk: jwk };
  };

  let loadSigningKey;
  if (sources[0] === 'jwk') {
    const parsed = parseJwk(jwkInline);
    loadSigningKey = () => parsed;
  } else if (sources[0] === 'jwk_path') {
    loadSigningKey = async () => parseJwk(await readPrivateKeyFile(jwkPath));
  } else if (sources[0] === 'pem') {
    if (!explicitKid) throw new Error('ADAPTER_SERVICE_KEY_ID is required with PEM key');
    const alg = explicitAlg || 'RS256';
    loadSigningKey = () => ({ kid: explicitKid, alg, privateKeyPem: pemInline });
  } else {
    if (!explicitKid) throw new Error('ADAPTER_SERVICE_KEY_ID is required with PEM key path');
    const alg = explicitAlg || 'RS256';
    loadSigningKey = async () => ({ kid: explicitKid, alg, privateKeyPem: await readPrivateKeyFile(pemPath) });
  }

  return createServiceTokenProvider({
    issuer,
    clientId,
    resource: resolvedResource,
    scopes,
    loadSigningKey,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });
}
