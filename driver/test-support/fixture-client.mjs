// TEST FIXTURE ONLY: deliberately unfiltered transport for hostile conformance
// probes and negative controls. Never import this module from a product entrypoint.
// Keep Connector's original wire behavior independent of the product text gate;
// only safe shared primitives flow from product to fixture (never the reverse).
import { WebSocket as NodeWebSocket } from 'ws';
import { trace } from '../kit/trace.mjs';
import { randomUUID } from 'node:crypto';
import { networkSocket } from '../src/transport.mjs';
import { validateMessage, VERSION } from '../src/schema.mjs';
import { ActionPacer, WireError } from '../src/client.mjs';
export { endpointConfig } from '../src/client.mjs';

export class Connector {
  /** @param {{url: string, token: string, tls?: object, strict?: boolean, pace?: boolean, WebSocket?: typeof NodeWebSocket}} opts */
  constructor({ url, token, tls = {}, strict = true, pace = false, WebSocket = NodeWebSocket }) {
    this.kitConnection = randomUUID();
    this.url = url;
    this.tls = tls;
    this.WebSocket = WebSocket;
    this.token = token;
    this.strict = strict;
    this.pace = pace;
    this.pacer = null;
    this.closing = false;
    this.inbox = [];
    this.waiters = [];
    this.violations = [];
    this.ops = new Map(); // request id -> method, to check each response against its op
    this.closed = null; // {code, reason} once closed
    this.n = 0;
  }

  /** Opens the socket (no hello). */
  open() {
    return new Promise((resolve, reject) => {
      // Keep the bounded WebSocket close handshake and injectable test transport;
      // NDJSON/TLS implements its own forced teardown in networkSocket.
      const ws = this.url.startsWith('tls:') ? networkSocket(this.url, this.tls)
        : new this.WebSocket(this.url, { ...this.tls, rejectUnauthorized: true, closeTimeout: 1000 });
      this.ws = ws;
      ws.addEventListener('open', () => resolve(this), { once: true });
      ws.addEventListener('error', () => reject(new WireError(`cannot connect to ${this.url}`)), { once: true });
      ws.addEventListener('message', (ev) => this.#receive(ev.data));
      ws.addEventListener('close', (ev) => {
        this.closed = { code: ev.code, reason: ev.reason };
        trace('transport', {closed:true}, [], this.kitConnection);
        this.pacer?.close(new WireError(`closed (${ev.code}) while queued for action admission`));
        this.#wake();
      });
    });
  }

  /** Opens and says hello. Resolves to the hello result. */
  async connect({ version = VERSION, token = this.token, extensions } = {}) {
    await this.open();
    const r = await this.request('hello', {
      version, ...(token === undefined ? {} : { token }), ...(extensions === undefined ? {} : { extensions }),
    });
    if (r.error) throw new WireError(`hello refused: ${r.error.message}`);
    this.hello = r.result;
    if (this.pace) {
      if (this.closed || this.closing) throw new WireError('closed during hello');
      this.pacer = new ActionPacer(r.result.limits);
    }
    return r.result;
  }

  #receive(data) {
    trace('in', typeof data === 'string' ? data : Buffer.from(data).toString('utf8'), [this.token], this.kitConnection);
    let msg;
    try {
      msg = JSON.parse(typeof data === 'string' ? data : Buffer.from(data).toString('utf8'));
    } catch {
      this.violations.push({ msg: String(data), errors: ['/ not JSON'] });
      return;
    }
    const op = 'id' in msg && msg.id !== null ? this.ops.get(msg.id) : undefined;
    const v = validateMessage('to_runtime', msg, op === undefined ? {} : { op });
    if (!v.ok) this.violations.push({ msg, errors: v.errors });
    this.inbox.push(msg);
    this.#wake();
  }

  #wake() {
    const ws = this.waiters;
    this.waiters = [];
    for (const w of ws) w();
  }

  /** Sends a raw frame: a string as is, anything else as JSON. */
  sendRaw(msg) {
    trace('out', msg, [this.token], this.kitConnection);
    this.ws.send(typeof msg === 'string' || msg instanceof Uint8Array ? msg : JSON.stringify(msg));
  }

  /** Sends a request and resolves to its response (result or error). */
  request(method, params, { id = `${method}-${++this.n}`, timeoutMs = 10_000 } = {}) {
    this.ops.set(id, method);
    this.sendRaw({ jsonrpc: '2.0', id, method, params });
    return this.next((m) => m.id === id && ('result' in m || 'error' in m), { timeoutMs });
  }

  /** Sends an action: `act('mc.goto', 'h_1', {x, y, z}, {deadline_s})`. */
  act(op, body, args = {}, { deadline_s = 10, id, timeoutMs } = {}) {
    const send = () => this.request(op, { body, deadline_s, args }, { id, timeoutMs: timeoutMs ?? (deadline_s + 5) * 1000 });
    if (!this.pace) return send();
    if (this.closed || this.closing) return Promise.reject(new WireError('closed while queued for action admission'));
    if (!this.pacer) return Promise.reject(new WireError('paced actions require a successful hello'));
    return this.pacer.enqueue(body, send);
  }

  /** Takes the first queued message matching `pred`, waiting up to `timeoutMs`. */
  next(pred = () => true, { timeoutMs = 10_000 } = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        done = true;
        reject(new WireError(`no matching message within ${timeoutMs} ms`));
      }, timeoutMs);
      let done = false;
      const look = () => {
        if (done) return;
        if (this.strict && this.violations.length) {
          done = true;
          clearTimeout(timer);
          const v = this.violations[0];
          return reject(new WireError(`adapter sent an off-spec message: ${v.errors.join('; ')}\n${JSON.stringify(v.msg)}`));
        }
        const i = this.inbox.findIndex(pred);
        if (i >= 0) {
          done = true;
          clearTimeout(timer);
          return resolve(this.inbox.splice(i, 1)[0]);
        }
        if (this.closed) {
          done = true;
          clearTimeout(timer);
          return reject(new WireError(`closed (${this.closed.code}) while waiting`));
        }
        this.waiters.push(look);
      };
      look();
    });
  }

  /** Resolves to {code, reason} when the socket closes, or rejects after `timeoutMs`. */
  whenClosed({ timeoutMs = 10_000 } = {}) {
    return new Promise((resolve, reject) => {
      const remove = () => { this.waiters = this.waiters.filter(w => w !== look); };
      const timer = setTimeout(() => {
        remove();
        reject(new WireError(`still open after ${timeoutMs} ms`));
      }, timeoutMs);
      const look = () => {
        if (this.closed) {
          clearTimeout(timer);
          remove();
          resolve(this.closed);
        } else this.waiters.push(look);
      };
      look();
    });
  }

  close() {
    this.closing = true;
    this.pacer?.close();
    if (this.ws && !this.closed) this.ws.close(1000);
  }
}