// Trusted operator membership + separately mounted secrets. No game authority.
import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute, resolve, relative } from 'node:path';
import { warnLegacyTokenFileOnce } from './transport-guard.mjs';

const MAX_BYTES = 65536;
export async function readSecret(path) {
  const f = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = await f.stat();
    if (!stat.isFile() || stat.size > MAX_BYTES || (stat.mode & 0o077)) throw new Error('unsafe secret file');
    const bytes = Buffer.alloc(MAX_BYTES + 1);
    let size = 0;
    while (size < bytes.length) {
      const { bytesRead } = await f.read(bytes, size, bytes.length - size, size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > MAX_BYTES) throw new Error('secret too large');
    const token = bytes.subarray(0, size).toString('utf8').trim();
    if (!token || token.length > 4096 || /\s/.test(token)) throw new Error('invalid secret');
    return token;
  } finally { await f.close(); }
}

/** File or HTTPS snapshot, no overlap, bounded URL deadline/bytes, last-good on error.
 * tokenFile is relative to a trusted local secretRoot, never interpreted as a URL.
 * the host server controls the list. Keep its transport/network ACL outside the game protocol.
 */
export class MeshDiscovery {
  constructor(connector, { source, secretRoot, pollMs = 1000, timeoutMs = 5000, onError = () => {} }) {
    if (typeof source !== 'string' || !isAbsolute(secretRoot) ||
        !Number.isSafeInteger(pollMs) || pollMs < 10 || pollMs > 10000 ||
        !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10000) throw new Error('invalid discovery config');
    if (/^[a-z]+:/i.test(source) && !source.startsWith('https://')) throw new Error('discovery requires HTTPS');
    if (source.startsWith('https://')) {
      const u = new URL(source);
      if (u.username || u.password || u.hash) throw new Error('invalid discovery URL');
    }
    Object.assign(this, { connector, source, secretRoot, pollMs, timeoutMs, onError });
    this.running = false; this.epoch = 0;
  }
  async #snapshot() {
    let text;
    if (this.source.startsWith('https://')) {
      const response = await fetch(this.source, { signal: AbortSignal.timeout(this.timeoutMs), redirect: 'error' });
      if (!response.ok) { await response.body?.cancel(); throw new Error('discovery HTTP failure'); }
      const chunks = []; let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > MAX_BYTES) throw new Error('discovery too large');
        chunks.push(chunk);
      }
      text = Buffer.concat(chunks).toString('utf8');
    } else {
      // Same regular-file/size fences as secrets, but membership may be world-readable.
      const f = await open(this.source, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
      try {
        const s = await f.stat();
        if (!s.isFile() || s.size > MAX_BYTES) throw new Error('invalid discovery file');
        // The descriptor can grow after stat; cap allocation and reads before decoding.
        const bytes = Buffer.alloc(MAX_BYTES + 1);
        let size = 0;
        while (size < bytes.length) {
          const { bytesRead } = await f.read(bytes, size, bytes.length - size, size);
          if (!bytesRead) break;
          size += bytesRead;
        }
        if (size > MAX_BYTES) throw new Error('discovery too large');
        text = bytes.subarray(0, size).toString('utf8');
      } finally { await f.close(); }
    }
    if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('discovery too large');
    const doc = JSON.parse(text);
    if (doc.version !== 1 || Object.keys(doc).some(k => !['version', 'servers'].includes(k)) ||
        !Array.isArray(doc.servers) || doc.servers.length > 1000) throw new Error('invalid discovery snapshot');
    return Promise.all(doc.servers.map(async entry => {
      if (!entry || Object.keys(entry).some(k => !['id', 'url', 'tokenFile', 'socketPath'].includes(k))) {
        throw new Error('invalid discovery entry');
      }
      if (entry.socketPath !== undefined) {
        if (entry.url !== undefined || entry.tokenFile !== undefined || typeof entry.socketPath !== 'string' || isAbsolute(entry.socketPath)) {
          throw new Error('invalid discovery entry');
        }
        const path = resolve(this.secretRoot, entry.socketPath);
        const rel = relative(this.secretRoot, path);
        if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('invalid secret path');
        return { id: entry.id, socketPath: path };
      }
      if (typeof entry.tokenFile !== 'string' || isAbsolute(entry.tokenFile)) throw new Error('invalid discovery entry');
      const path = resolve(this.secretRoot, entry.tokenFile);
      const rel = relative(this.secretRoot, path);
      if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new Error('invalid secret path');
      warnLegacyTokenFileOnce('MeshDiscovery.tokenFile');
      return { id: entry.id, url: entry.url, token: await readSecret(path) };
    }));
  }
  async poll() {
    if (this.inflight) return this.inflight;
    const epoch = this.epoch;
    this.inflight = (async () => {
      try {
        const servers = await this.#snapshot();
        if (epoch !== this.epoch) return false;
        this.connector.reconcileServers(servers);
        return true;
      } catch {
        // Never propagate parser, URL, filename or secret errors into logs.
        try { this.onError({ code: 'discovery_failed' }); } catch { this.stop(); }
        return false;
      } finally { this.inflight = null; }
    })();
    return this.inflight;
  }
  async start() {
    if (this.running) return;
    this.running = true;
    const epoch = ++this.epoch;
    const tick = async () => {
      await this.poll();
      if (this.running && epoch === this.epoch) this.timer = setTimeout(tick, this.pollMs);
    };
    await tick();
  }
  stop() { this.running = false; this.epoch++; clearTimeout(this.timer); }
}
