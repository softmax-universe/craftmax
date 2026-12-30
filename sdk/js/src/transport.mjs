// @ts-check
// Network-only framing. JSON-RPC application messages still pass through Connector's validator.
import tls from 'node:tls';
import { isIP } from 'node:net';
import { EventEmitter } from 'node:events';
import { TextDecoder } from 'node:util';
import { WebSocket } from 'ws';
import { readFileSync } from 'node:fs';
import { validateTransport } from './schema.mjs';

// Adapter receipts may exceed requests/state (64 KiB), but remain bounded.
export const MAX_RECEIPT_FRAME_BYTES = 1024 * 1024;

export const PING = '{"jsonrpc":"2.0","method":"transport.ping","params":{}}';
export const PONG = '{"jsonrpc":"2.0","method":"transport.pong","params":{}}';
export function tlsOptions(config = {}) {
  const opts = {};
  for (const [field, env, key] of [['ca','ADAPTER_CA_FILE','ca_file'], ['cert','ADAPTER_CERT_FILE','cert_file'], ['key','ADAPTER_KEY_FILE','key_file']]) {
    const path = process.env[env] ?? config[key];
    if (path) opts[field] = readFileSync(path);
  }
  // No insecure/rejectUnauthorized switch. Node verifies the chain and hostname.
  return opts;
}

export class TlsSocket extends EventEmitter {
  /** @type {Map<Function, (...args: any[]) => void>} */
  listenersMap;
  #openingTimer;
  constructor(url, options = {}) {
    super();
    this.readyState = 0;
    this.autoPong = options.autoPong !== false;
    const u = new URL(url);
    // WHATWG URL retains IPv6 brackets; socket addresses and isIP must not.
    const host = u.hostname.startsWith('[') ? u.hostname.slice(1, -1) : u.hostname;
    this._socket = tls.connect({ ...options, host, port: Number(u.port),
      servername: options.servername ?? (isIP(host) ? undefined : host), rejectUnauthorized: true });
    this.buffer = Buffer.alloc(0);
    this.code = 1006;
    // Socket timeouts measure inactivity: partial handshake traffic must not
    // extend the absolute opening deadline. Established sockets have no deadline.
    this.#openingTimer = setTimeout(() => {
      this.#clearOpeningTimer();
      if (this.readyState !== 0) return;
      this.readyState = 2;
      this._socket.destroy(new Error('TLS connect timeout'));
    }, 10_000);
    this._socket.on('secureConnect', () => {
      this.#clearOpeningTimer();
      if (this.readyState !== 0 || this._socket.destroyed) return;
      this.readyState = 1; this.emit('open');
    });
    this._socket.on('error', error => {
      this.#clearOpeningTimer();
      if (this.readyState === 0) this.readyState = 2;
      this.emit('error', error);
    });
    this._socket.on('close', () => { this.#clearOpeningTimer(); clearTimeout(this.closeTimer); this.readyState = 3; this.emit('close', this.code, Buffer.alloc(0)); });
    this._socket.on('data', data => {
      if (this.readyState >= 2) return;
      this.buffer = Buffer.concat([this.buffer, data]);
      while (true) {
        const end = this.buffer.indexOf(10);
        if (end < 0) { if (this.buffer.length > MAX_RECEIPT_FRAME_BYTES) this.#fail(1009); return; }
        if (end > MAX_RECEIPT_FRAME_BYTES) { this.#fail(1009); return; }
        let text;
        try { text = new TextDecoder('utf-8', { fatal: true }).decode(this.buffer.subarray(0, end)); }
        catch { this.#fail(1007); return; }
        this.buffer = this.buffer.subarray(end + 1);
        let msg;
        try { msg = JSON.parse(text); } catch { /* Connector reports malformed application messages */ }
        if (typeof msg?.method === 'string' && msg.method.startsWith('transport.')) {
          const checked = validateTransport(msg, 'to_runtime');
          if (!checked.ok) { this.#fail(1002); return; }
          if (msg.method === 'transport.ping') { this.emit('ping', Buffer.alloc(0)); if (this.autoPong) this.pong(); }
          else { this.close(msg.params.code); return; }
        } else this.emit('message', Buffer.from(text), false);
      }
    });
  }
  #clearOpeningTimer() { clearTimeout(this.#openingTimer); this.#openingTimer = undefined; }
  #fail(code) { this.#clearOpeningTimer(); this.code = code; this.readyState = 2; this.buffer = Buffer.alloc(0); this._socket.destroy(); }
  /** @param {any} data @param {any} [options] @param {(error?: Error | null) => void} [callback] */
  send(data, options, callback) {
    // Match ws callers that supply {binary} before their completion callback.
    const completed = typeof options === 'function' ? options : callback;
    if (this.readyState !== 1 || this._socket.destroyed || !this._socket.writable)
      throw new Error('TLS socket not open');
    const bytes = Buffer.from(data);
    if (bytes.length + 1 + this._socket.writableLength > 1024 * 1024) {
      this.#fail(1013);
      throw new Error('TLS outbox overflow');
    }
    this._socket.write(Buffer.concat([bytes, Buffer.from('\n')]), completed);
  }
  ping() { this.send(PING); }
  pong() { this.send(PONG); }
  close(code = 1000) {
    this.#clearOpeningTimer();
    if (this.readyState >= 2) return;
    this.code = code;
    const connecting = this.readyState === 0;
    this.readyState = 2; this.buffer = Buffer.alloc(0);
    if (connecting) { this._socket.destroy(); return; }
    this._socket.end();
    this.closeTimer = setTimeout(() => this._socket.destroy(), 500);
    this.closeTimer.unref();
  }
  terminate() {
    this.#clearOpeningTimer();
    if (this.readyState < 2) this.readyState = 2;
    this._socket.destroy();
  }
  addEventListener(name, callback, options = {}) {
    this.listenersMap ??= new Map();
    const listener = name === 'message' ? data => callback({ data })
      : name === 'close' ? (code, reason) => callback({ code, reason: reason.toString() }) : callback;
    this.listenersMap.set(callback, listener);
    if (options.once) this.once(name, listener); else this.on(name, listener);
  }
  removeEventListener(name, callback) { this.off(name, this.listenersMap?.get(callback) ?? callback); }
}
// Keep the injectable framing boundary independent of optional ws type packages.
/** @returns {any} */
export function networkSocket(url, options = {}) {
  if (url.startsWith('tls:')) return new TlsSocket(url, options);
  // A caller may lower the receipt limit, never raise or disable it (ws: 0 is unlimited).
  const maxPayload = options.maxPayload > 0 ? Math.min(options.maxPayload, MAX_RECEIPT_FRAME_BYTES) : MAX_RECEIPT_FRAME_BYTES;
  return new WebSocket(url, { ...options, maxPayload, rejectUnauthorized: true });
}