// Zero-dependency Unix socket permission/symlink guards, TLS URL checks, and legacy TokenFile helpers.
// Kept free of third-party packages so minimal runtime images (ws/ajv only) can import Connector cleanly.
import { constants, lstatSync } from 'node:fs';
import { chmod, lstat, mkdir, open } from 'node:fs/promises';
import { dirname, isAbsolute, posix } from 'node:path';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const MAX_UNIX_PATH_BYTES = process.platform === 'darwin' ? 103 : 107;
const MAX_SECRET_BYTES = 65_536;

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
    validateAncestorDirsSync(dirPath, expectedUid);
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
