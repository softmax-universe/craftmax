// @ts-check
// Local test transport, not an adapter or a recovery policy. Never records payloads/tokens.
import { WebSocket, WebSocketServer } from 'ws';
import { once } from 'node:events';
import { networkSocket, tlsOptions, TlsSocket } from './transport.mjs';

/** Deterministic per-connection rules, applied in order (first match wins).
 * direction: 'up' (client -> adapter) or 'down'; method/id filter parsed JSON;
 * nth: 1-based count of matching messages (default 1); repeat: affect every match.
 * action: drop | delay {ms} | hold {key} | duplicate {copies=2} |
 * reorder {key} (swap the next two matches) | truncate {bytes} |
 * throttle {ms} (minimum spacing between matching messages).
 * `match(message)` is an optional local predicate. Rules can be armed after startup.
 * Unmatched traffic, including state/liveness while a result is held, flows normally.
 */
export class FaultProxy {
  constructor({ upstream, tls = tlsOptions(), rules = [], host = '127.0.0.1', port = 0, maxPayload = 1024 * 1024 }) {
    this.upstream = upstream; this.tls = tls; this.rules = rules; this.host = host; this.port = port;
    this.maxPayload = maxPayload; this.sessions = new Set(); this.events = []; this.sockets = new Set();
  }
  async start() {
    this.server = new WebSocketServer({ host: this.host, port: this.port, maxPayload: this.maxPayload, autoPong: false });
    this.server.on('connection', client => this.#session(client));
    await once(this.server, 'listening');
    this.url = `ws://${this.host}:${/** @type {import('node:net').AddressInfo} */ (this.server.address()).port}`;
    return this;
  }
  #session(client) {
    const upstream = networkSocket(this.upstream, { ...this.tls, maxPayload: this.maxPayload, autoPong: false });
    for (const socket of [client, upstream]) {
      this.sockets.add(socket);
      socket.once('close', () => this.sockets.delete(socket));
    }
    const s = { client, upstream, counts: new Map(), held: new Map(), timers: new Set(), queues: new Map(), stopped: false };
    this.sessions.add(s);
    const stop = (source, target, code, reason) => {
      if (s.stopped) return;
      s.stopped = true;
      for (const timer of s.timers) clearTimeout(timer);
      s.held.clear(); s.queues.clear(); this.sessions.delete(s);
      if (target.readyState === WebSocket.CONNECTING) target.terminate();
      else if (target.readyState === WebSocket.OPEN) {
        // 1006/1005 cannot be sent in a close frame. Preserve abnormal loss as loss.
        if (code === 1006 || code === 1005) target.terminate();
        else target.close(code, reason);
      }
    };
    client.on('close', (code, reason) => stop(client, upstream, code, reason));
    upstream.on('close', (code, reason) => stop(upstream, client, code, reason));
    for (const socket of [client, upstream]) socket.on('error', () => { client.terminate(); upstream.terminate(); });
    // Preserve end-to-end liveness: replying here would hide a silent runtime.
    for (const [source, target] of [[client, upstream], [upstream, client]]) {
      source.on('ping', data => { if (target.readyState === WebSocket.OPEN) target.ping(data); });
      source.on('pong', data => { if (target.readyState === WebSocket.OPEN) target.pong(data); });
    }
    // Queue requests until the upstream handshake completes, in arrival order.
    const pending = [];
    client.on('message', (data, binary) => {
      if (upstream.readyState === WebSocket.CONNECTING) pending.push([data, binary]);
      else this.#route(s, 'up', data, binary);
    });
    upstream.on('open', () => { for (const [data, binary] of pending) this.#route(s, 'up', data, binary); pending.length = 0; });
    upstream.on('message', (data, binary) => this.#route(s, 'down', data, binary));
  }
  #route(s, direction, data, binary) {
    if (s.stopped) return;
    const target = direction === 'up' ? s.upstream : s.client;
    const send = () => { if (!s.stopped && target.readyState === WebSocket.OPEN) target.send(data, { binary }); };
    let message;
    try { message = JSON.parse(data.toString()); } catch { /* invalid JSON must pass unchanged */ }
    for (const rule of this.rules) {
      if ((rule.direction ?? 'up') !== direction ||
          (rule.method !== undefined && rule.method !== message?.method) ||
          (rule.id !== undefined && rule.id !== message?.id) ||
          (rule.match && !rule.match(message))) continue;
      const n = (s.counts.get(rule) ?? 0) + 1; s.counts.set(rule, n);
      const first = rule.nth ?? 1;
      if (rule.action === 'reorder') {
        if (n < first || (!rule.repeat && n > first + 1)) continue;
      } else if (n < first || (!rule.repeat && n !== first)) continue;
      this.events.push({ direction, action: rule.action, n, at: Date.now() });
      const later = ms => {
        const timer = setTimeout(() => { s.timers.delete(timer); send(); }, ms);
        s.timers.add(timer);
      };
      const key = rule.key ?? rule;
      switch (rule.action) {
        case 'drop': s.client.terminate(); s.upstream.terminate(); break;
        case 'delay': later(rule.ms); break;
        case 'hold': s.held.set(key, [...(s.held.get(key) ?? []), send]); break;
        case 'duplicate': for (let i = 0; i < (rule.copies ?? 2); i++) send(); break;
        case 'reorder': {
          const held = s.held.get(key);
          if (held) { send(); for (const fn of held) fn(); s.held.delete(key); }
          else s.held.set(key, [send]);
          break;
        }
        case 'throttle': {
          const now = Date.now(), at = Math.max(now, s.queues.get(rule) ?? now);
          s.queues.set(rule, at + rule.ms); later(at - now); break;
        }
        case 'truncate': {
          // Advertise a complete text frame, write only part of its payload, then EOF.
          // Client->server frames must be masked. The zero mask keeps bytes unchanged.
          if (target instanceof TlsSocket) {
            target._socket.end(data.subarray(0, Math.min(rule.bytes ?? 1, data.length - 1)));
            break;
          }
          const size = data.length, mask = direction === 'up', extended = size >= 126;
          if (size > 65535) throw new Error('truncate supports frames up to 65535 bytes');
          const header = Buffer.alloc((extended ? 4 : 2) + (mask ? 4 : 0));
          header[0] = binary ? 0x82 : 0x81; header[1] = (mask ? 0x80 : 0) | (extended ? 126 : size);
          if (extended) header.writeUInt16BE(size, 2);
          target._socket.end(Buffer.concat([header, data.subarray(0, Math.min(rule.bytes ?? 1, size - 1))]));
          break;
        }
        default: throw new Error(`unknown fault action ${rule.action}`);
      }
      return;
    }
    send();
  }
  /** Explicitly release a held group; does not alter JSON or invent timeout results. */
  release(key) {
    for (const s of this.sessions) {
      for (const fn of s.held.get(key) ?? []) fn();
      s.held.delete(key);
    }
  }
  async close() {
    // Track transports independently: a propagated close can await a silent peer.
    const closed = [...this.sockets].map(socket => {
      const done = new Promise(resolve => socket.once('close', resolve));
      socket.terminate(); return done;
    });
    await Promise.all(closed);
    if (this.server) await new Promise(resolve => this.server.close(resolve));
  }
}
