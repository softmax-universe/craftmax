// @ts-check
// A bare-bones WebSocket client over a TCP socket, for tests the WebSocket API can't express:
// a peer that never answers pings. Client frames are masked, as RFC 6455 requires.
import { connect, isIP } from 'node:net';
import { randomBytes } from 'node:crypto';
import tls from 'node:tls';
import { tlsOptions } from './transport.mjs';

export function rawConnect(url, options = tlsOptions()) {
  const u = new URL(url);
  return new Promise((resolve, reject) => {
    const encrypted = u.protocol !== 'ws:';
    const sock = encrypted ? tls.connect({ ...options, host: u.hostname, port: Number(u.port), servername: isIP(u.hostname) ? undefined : u.hostname, rejectUnauthorized: true }) : connect(Number(u.port), u.hostname);
    const key = randomBytes(16).toString('base64');
    let buf = Buffer.alloc(0);
    const state = { sock, upgraded: false, closed: null, frames: [], rawTls: u.protocol === 'tls:' };
    sock.on('error', reject);
    sock.on('close', () => {
      state.closed ??= { code: 1006 };
      state.onclose?.(state.closed);
    });
    sock.on(encrypted ? 'secureConnect' : 'connect', () => {
      if (state.rawTls) { state.upgraded = true; resolve(state); return; }
      sock.write(`GET ${u.pathname || '/'} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    });
    sock.on('data', (d) => {
      if (state.rawTls) return; // Deliberately never answer application pings.
      buf = Buffer.concat([buf, d]);
      if (!state.upgraded) {
        const end = buf.indexOf('\r\n\r\n');
        if (end < 0) return;
        if (!buf.subarray(0, end).toString().startsWith('HTTP/1.1 101')) return reject(new Error('upgrade refused'));
        state.upgraded = true;
        buf = buf.subarray(end + 4);
        resolve(state);
      }
      while (buf.length >= 2) {
        const op = buf[0] & 0x0f;
        let len = buf[1] & 0x7f, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + len) return;
        const payload = buf.subarray(off, off + len);
        buf = buf.subarray(off + len);
        if (op === 8) state.closed = { code: payload.length >= 2 ? payload.readUInt16BE(0) : 1005 };
        state.frames.push({ op, payload });
      }
    });
  });
}

/** Sends one masked frame (opcode 1 = text, 10 = pong). */
export function rawSend(state, text, op = 1) {
  if (state.rawTls) { state.sock.write(text + '\n'); return; }
  const payload = Buffer.from(text);
  const mask = randomBytes(4);
  const len = payload.length;
  const head = len < 126 ? Buffer.from([0x80 | op, 0x80 | len])
    : Buffer.from([0x80 | op, 0x80 | 126, len >> 8, len & 0xff]);
  const body = Buffer.from(payload.map((b, i) => b ^ mask[i % 4]));
  state.sock.write(Buffer.concat([head, mask, body]));
}

/** Resolves when the server closes the socket. */
export function rawClosed(state, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (state.sock.destroyed) return resolve(state.closed);
    const t = setTimeout(() => reject(new Error(`still open after ${timeoutMs} ms`)), timeoutMs);
    state.onclose = (c) => { clearTimeout(t); resolve(c); };
  });
}
