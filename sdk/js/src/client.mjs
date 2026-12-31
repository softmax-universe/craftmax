// @ts-check
// The connector client: a runtime's side of the wire (docs/demo/wire.md, spec/v0.1/).
// Every message the adapter sends is checked against spec/v0.1/; a message that fails is a
// violation, kept in `violations` (and thrown from `next()` in strict mode, the default).
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { WebSocket as NodeWebSocket } from 'ws';
import { trace } from './trace.mjs';
import {closeDiagnostic, diagnosticConnection} from './close-diagnostic.mjs';
import { MAX_RECEIPT_FRAME_BYTES, networkSocket, tlsOptions } from './transport.mjs';
import { validateMessage, VERSION } from './schema.mjs';

const textOps = new Set(['mc.reply', 'menu.open', 'villager.say', 'villager.say_local']);
// Settled requests (answered, timed out or failed) whose op is still remembered, so that a
// late or repeated response is checked against it. Pending requests don't count.
const SETTLED_OPS = 1024;
// Aggregate unread wire payload, independent of the per-frame transport limit.
const INBOX_MESSAGES = 1024;
const INBOX_BYTES = 8 * 1024 * 1024;

const expand = (p) => (p.startsWith('~/') ? homedir() + p.slice(1) : p);

/** @typedef {{host?: string, port?: number, token_file?: string, auth?: 'token'|'mtls', transport?: 'ws'|'wss'|'tls', url?: string, ca_file?: string, cert_file?: string, key_file?: string}} EndpointConfig */
/** The endpoint and token: CRAFTMAX_* env (from `demo/server.sh env`) over the config file.
 * @param {EndpointConfig} config
 * @returns {{url: string, token: string | undefined, tls: import('node:tls').ConnectionOptions}}
 */
export function endpointConfig(config = {}) {
  const host = process.env.MC_HOST ?? config.host ?? '127.0.0.1';
  const port = Number(process.env.ADAPTER_PORT ?? config.port ?? 25680);
  const tokenFile = expand(process.env.ADAPTER_TOKEN_FILE ?? config.token_file ?? '~/.cache/craftmax/server/adapter.token');
  const auth = process.env.ADAPTER_AUTH ?? config.auth ?? 'token';
  const token = auth === 'mtls' ? undefined : process.env.ADAPTER_TOKEN ?? readFileSync(tokenFile, 'utf8').trim();
  const transport = process.env.CRAFTMAX_TRANSPORT ?? config.transport ?? 'ws';
  if (!['ws','wss','tls'].includes(transport)) throw new WireError('unknown transport');
  if (!['token','mtls'].includes(auth) || (transport === 'ws' && auth === 'mtls')) throw new WireError('invalid auth/transport');
  return { url: process.env.CRAFTMAX_PROXY_URL ?? config.url ?? `${transport}://${host.includes(':') && !host.startsWith('[') ? `[${host}]` : host}:${port}`, token, tls: tlsOptions(config) };
}

export class WireError extends Error {}

/** FIFO admission, not a token bucket: no bursts, even after a stalled timer.
 * The injected clock/timers support deterministic tests; production uses monotonic time.
 * Callbacks run at admission (and must send synchronously), but their results may settle later.
 */
export class ActionPacer {
  constructor(limits, { now = () => performance.now(), setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
    for (const key of ['actions_per_s_connection', 'actions_per_s_body', 'state_bytes_max', 'state_per_s_max']) {
      if (!Number.isSafeInteger(limits?.[key]) || limits[key] <= 0) {
        throw new WireError(`hello.limits.${key} must be a positive integer`);
      }
    }
    this.connectionGap = 1000 / limits.actions_per_s_connection + 5;
    this.bodyGap = 1000 / limits.actions_per_s_body + 5;
    this.now = now;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.queue = [];
    this.lastConnection = -Infinity;
    this.lastBody = new Map();
    this.timer = null;
    this.closed = null;
    this.running = false;
  }

  enqueue(body, send, { deferred = false } = {}) {
    if (this.closed) return Promise.reject(this.closed);
    return new Promise((resolve, reject) => {
      this.queue.push({ body, send, resolve, reject, deferred });
      this.#pump();
    });
  }

  #expireBodies(now) {
    // Updates move to the tail, so monotonic timestamps are oldest first.
    // Forget a body only when its gap can no longer constrain admission.
    for (const [body, completed] of this.lastBody) {
      if (completed + this.bodyGap > now) break;
      this.lastBody.delete(body);
    }
  }

  #record(body, completed) {
    // send() or a deferred release may reenter close(). Never revive state.
    if (this.closed) return;
    this.#expireBodies(completed);
    this.lastConnection = completed;
    this.lastBody.delete(body);
    this.lastBody.set(body, completed);
  }

  #pump() {
    if (this.running || this.holding || this.timer !== null || this.closed) return;
    this.running = true;
    try {
      while (this.queue.length && !this.closed) {
        const item = this.queue[0];
        const now = this.now();
        this.#expireBodies(now);
        const delay = Math.max(this.lastConnection + this.connectionGap,
          (this.lastBody.get(item.body) ?? -Infinity) + this.bodyGap) - now;
        if (delay > 0) {
          this.timer = this.setTimer(() => {
            this.timer = null;
            this.#pump();
          }, delay);
          return;
        }
        this.queue.shift();
        this.#record(item.body, now);
        if (item.deferred) {
          // Hold admission only until the gated socket effect, NOT its receipt.
          // OwnerTextGate starts in a microtask; do not admit another queued
          // action in that gap or queue a second time after filtering.
          this.holding = true;
          let released = false;
          const release = () => {
            if (released) return;
            released = true;
            const completed = this.now();
            this.#record(item.body, completed);
            this.holding = false;
            queueMicrotask(() => this.#pump());
          };
          try { item.resolve(item.send(release)); }
          catch (err) { release(); item.reject(err); }
          return;
        }
        try { item.resolve(item.send()); } catch (err) { item.reject(err); }
        finally {
          // Serialization/send can stall. Anchor the next admission after that
          // synchronous work, not before it, so actual sends cannot bunch up.
          const completed = this.now();
          this.#record(item.body, completed);
        }
      }
    } finally {
      this.running = false;
    }
  }

  close(error = new WireError('closed while queued for action admission')) {
    if (this.closed) return;
    this.closed = error;
    this.lastBody.clear();
    this.lastConnection = -Infinity;
    this.holding = false;
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
    for (const item of this.queue.splice(0)) item.reject(error);
  }
}

export class Connector {
  #textSafety;
  #textBusy = new Set();
  #admission = 0;
  #textIds = new Set();
  #settledOps = new Set(); // ids in ops with no request waiting, oldest first
  #pendingOps = new Map(); // id -> number of outstanding request instances
  #opened = false;
  /** @type {(() => void) | undefined} */
  #cancelOpen;
  #issuedText = new Map();
  #receiptIssue = new WeakMap();
  #inboxSizes = new WeakMap();
  /** @type {WireError | null} */
  #inboxFault = null;

  #overflowInbox() {
    if (this.#inboxFault) return;
    const error = this.#inboxFault = new WireError('adapter inbox overflow (1024 messages or 8388608 bytes); connection unusable');
    // Fence first, even if teardown synchronously delivers more frames or throws.
    this.closing = true;
    this.inbox.length = 0;
    this.#inboxSizes = new WeakMap();
    this.pacer?.close(error);
    this.#wake();
    try { this.close(); } catch {} // transport failure cannot replace the terminal fault
  }
  /** textSafety.context is a synchronous authenticated HOST lookup, never wire arguments.
   * @param {{url: string, token?: string, tls?: import('node:tls').ConnectionOptions, strict?: boolean, pace?: boolean, WebSocket?: new (...args: any[]) => any, socketFactory?: typeof networkSocket, textSafety?: {root: string, context: (body: string) => any}}} options
   */
  constructor({ url, token, tls = {}, strict = true, pace = false, WebSocket = NodeWebSocket, socketFactory = networkSocket, textSafety }) {
    if (textSafety !== undefined && (typeof textSafety?.root !== 'string' ||
        !textSafety.root.length || typeof textSafety.context !== 'function')) throw new WireError('invalid textSafety');
    this.#textSafety = textSafety && { root: textSafety.root, context: textSafety.context };
    this.url = url;
    this.diagnosticId = diagnosticConnection();
    this.tls = tls;
    this.WebSocket = WebSocket;
    this.socketFactory = socketFactory;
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

  /** Host specialization only. The thin client has no text-policy implementation.
   * Without an authenticated host gate every text route fails closed.
   * @param {string} root
   * @param {string} owner
   * @returns {any}
   */
  createTextGate(root, owner) { throw new WireError('text_suppressed'); }

  /** Opens one socket (no hello). Reconnect requires a new Connector.
   * @returns {Promise<this>}
   */
  open() {
    // Claim before construction/await: concurrent or reentrant opens must not
    // replace the socket beneath hello, queued admissions or receipt handlers.
    if (this.#opened) return Promise.reject(new WireError('Connector is single-session; create a new Connector to reconnect'));
    if (this.closing || this.closed) return Promise.reject(new WireError('closed (1000) before open'));
    this.#opened = true;
    return new Promise((resolve, reject) => {
      let settled = false;
      /** @type {any} */
      let ws;
      /** @param {Error} [error] */
      const finish = (error) => {
        if (settled) return;
        settled = true;
        this.#cancelOpen = undefined;
        ws?.removeEventListener?.('open', onOpen);
        if (error) reject(error);
        else resolve(this);
      };
      const onOpen = () => {
        if (this.closing || this.closed) finish(new WireError('closed (1000) before open'));
        else finish();
      };
      this.#cancelOpen = () => finish(new WireError('closed (1000) before open'));
      // Bound opening separately from teardown: ws aborts the pending Upgrade
      // (including WSS/TLS), clears its deadline on upgrade/cancellation and
      // emits error/close. NDJSON/TLS owns its connect deadline in networkSocket.
      try {
        ws = this.url.startsWith('tls:') ? this.socketFactory(this.url, this.tls)
          : new this.WebSocket(this.url, /** @type {any} */ ({ ...this.tls, maxPayload: MAX_RECEIPT_FRAME_BYTES, rejectUnauthorized: true, handshakeTimeout: 10_000, closeTimeout: 1000 }));
      } catch (error) {
        finish(error);
        return;
      }
      /** @type {any} */
      this.ws = ws;
      if (!settled) ws.addEventListener('open', onOpen, { once: true });
      // Retain the error sink through teardown, including late transport errors.
      ws.addEventListener('error', () => finish(new WireError(`cannot connect to ${this.url}`)));
      // ws MessageEvent exposes text as a string (including reassembled text
      // fragments), binary as Buffer/ArrayBuffer/Blob. NDJSON/TLS deliberately
      // delivers Buffers instead; discriminate at this framing boundary, before
      // parsing, tracing or assigning receipt eligibility.
      const ndjson = this.url.startsWith('tls:');
      ws.addEventListener('message', (ev) => {
        if (this.closing || this.ws !== ws) return;
        if (!ndjson && typeof ev.data !== 'string') {
          this.violations.push({ msg: null, errors: ['/ binary WebSocket message forbidden'] });
          this.close(); // single-use session; never replay or accept later frames
          this.#wake(); // strict pending reads fail now, not after close/timeout
          return;
        }
        this.#receive(ev.data, ws);
      });
      ws.addEventListener('close', (ev) => {
        closeDiagnostic("client-closed", {connection:this.diagnosticId, code:ev.code});
        this.closed = { code: ev.code, reason: ev.reason };
        this.pacer?.close(new WireError(`closed (${ev.code}) while queued for action admission`));
        this.#wake();
        // A socket destroyed while connecting closes without an error. No-op once settled.
        finish(new WireError(`closed (${ev.code}) before open`));
      });
      // An injected constructor may reenter close() before this.ws is assigned.
      if (this.closing && !this.closed) ws.close(1000);
    });
  }

  /** Opens and says hello. Resolves to the hello result.
   * A failed negotiation closes this connector's socket and rejects with the original error.
   * @param {Partial<import('./protocol.d.ts').HelloParams>} options
   * @returns {Promise<import('./protocol.d.ts').HelloResult>}
   */
  async connect({ version = VERSION, token = this.token, extensions = ['owner_snapshot_v1'], policyRevision } = {}) {
    await this.open();
    try {
      const params = { version, ...(token === undefined ? {} : { token }), ...(policyRevision === undefined ? {} : { policyRevision }) };
      let r = await this.request('hello', extensions.length ? { ...params, extensions } : params);
      if (policyRevision === undefined && extensions.length && r.error?.code === -32602 && r.error.data?.code === 'bad_args') {
        this.ops.delete(r.id);
        r = await this.request('hello', params);
      }
      if (r.error) throw new WireError(`hello refused: ${r.error.message}`);
      this.hello = r.result;
      if (this.pace) {
        if (this.closed || this.closing) throw new WireError('closed during hello');
        this.pacer = new ActionPacer(r.result.limits);
      }
      return r.result;
    } catch (err) {
      // This session is unusable and single-use. A teardown fault must not mask why.
      try { this.close(); } catch {}
      throw err;
    }
  }

  #receive(data, ws) {
    if (this.closing || this.closed || this.ws !== ws) return;
    const raw = typeof data === 'string' ? data : Buffer.from(data).toString('utf8');
    const bytes = Buffer.byteLength(raw, 'utf8');
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      trace('in', raw, [this.token]);
      this.violations.push({ msg: String(data), errors: ['/ not JSON'] });
      this.#wake();
      return;
    }
    // Snapshot receipt eligibility BEFORE any reentrant trace hook. A guessed
    // response received while an ID is queued/unknown must never acquire the
    // authority of a later socket issuance. Keep it diagnostic-only in inbox.
    const issue = msg && typeof msg === 'object' ? this.#issuedText.get(msg.id) : undefined;
    if (issue?.ws === ws) this.#receiptIssue.set(msg, issue);
    trace('in', raw, [this.token]);
    if (this.closing || this.closed || this.ws !== ws) return;
    // Recount the bounded queue: legacy direct consumers can remove entries
    // themselves. Weak keys do not retain consumed payloads or lifetime history.
    const retained = this.inbox.reduce((sum, m) => sum +
      (m && typeof m === 'object' ? this.#inboxSizes.get(m) ?? Buffer.byteLength(JSON.stringify(m))
        : Buffer.byteLength(JSON.stringify(m))), 0);
    if (this.inbox.length >= INBOX_MESSAGES || retained + bytes > INBOX_BYTES) {
      this.#overflowInbox();
      return;
    }
    if (msg && typeof msg === 'object') this.#inboxSizes.set(msg, bytes);
    const op = msg && typeof msg === 'object' && 'id' in msg && msg.id !== null ? this.ops.get(msg.id) : undefined;
    const v = validateMessage('to_runtime', msg, op === undefined ? {} : { op });
    if (!v.ok) this.violations.push({ msg, errors: v.errors });
    if (op && op !== "hello") closeDiagnostic("terminal", {connection:this.diagnosticId, id:msg.id, status:msg.result?.status, code:msg.result?.code ?? msg.error?.data?.code});
    this.inbox.push(msg);
    this.#wake();
  }

  #wake() {
    const ws = this.waiters;
    this.waiters = [];
    for (const w of ws) w();
  }

  #snapshot(msg) {
    // Serialized frames, binary, batches and custom serialization are fixture
    // capabilities, not a product escape hatch. Work only on our JSON snapshot.
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || ArrayBuffer.isView(msg) || msg instanceof ArrayBuffer)
      throw new WireError('product transport requires a single request object');
    const copy = JSON.parse(JSON.stringify(msg));
    if (!copy || Array.isArray(copy) || copy.jsonrpc !== '2.0' || typeof copy.method !== 'string' ||
        !copy.method.length || !copy.params || typeof copy.params !== 'object' || Array.isArray(copy.params) ||
        !['string','number'].includes(typeof copy.id) ||
        Object.keys(copy).some(k => !['jsonrpc','id','method','params'].includes(k)))
      throw new WireError('product transport requires an unambiguous request');
    return copy;
  }

  #settleOp(id, pending = false) {
    if (pending) {
      const count = this.#pendingOps.get(id) - 1;
      if (count) this.#pendingOps.set(id, count);
      else this.#pendingOps.delete(id);
    }
    if (this.#pendingOps.has(id)) return;
    this.#settledOps.delete(id);
    this.#settledOps.add(id);
    if (this.#settledOps.size <= SETTLED_OPS) return;
    const [oldest] = this.#settledOps;
    this.#settledOps.delete(oldest);
    this.ops.delete(oldest);
  }

  #write(msg, verify = () => true, pending = false) {
    if (this.#inboxFault) throw this.#inboxFault;
    const ws = this.ws;
    const ticket = this.#admission;
    const raw = JSON.stringify(msg);
    trace('out', msg, [this.token]);
    // Logging and context lookup may reenter, close or replace this session.
    if (!verify() || this.#admission !== ticket || this.ws !== ws || this.closed || this.closing)
      throw new WireError('text/session authority changed before send');
    if (this.#textIds.has(msg.id) || (textOps.has(msg.method) && this.ops.has(msg.id)))
      throw new WireError('text request IDs cannot be reused');
    if (pending && this.#pendingOps.has(msg.id) && this.ops.get(msg.id) !== msg.method)
      throw new WireError('pending request ID belongs to another operation');
    if (textOps.has(msg.method)) this.#textIds.add(msg.id);
    this.#settledOps.delete(msg.id); // a reused id is pending again
    // The first outstanding request owns response validation until all of its
    // ID's waiters settle. Raw writes and failed/reentrant sends cannot replace it.
    if (!this.#pendingOps.has(msg.id)) this.ops.set(msg.id, msg.method);
    if (pending) this.#pendingOps.set(msg.id, (this.#pendingOps.get(msg.id) ?? 0) + 1);
    const issue = textOps.has(msg.method) ? { ws } : undefined;
    if (issue) this.#issuedText.set(msg.id, issue);
    try {
      ws.send(raw); // no callback/queue between final admission and the socket
    } catch (err) {
      if (issue) this.#issuedText.delete(msg.id);
      this.#settleOp(msg.id, pending);
      throw err; // owner reservation remains uncertain
    }
    return issue;
  }

  /**
   * @param {any} msg
   * @param {number} timeoutMs
   * @param {() => boolean} [verify]
   */
  #request(msg, timeoutMs, verify) {
    if (msg.method !== "hello") closeDiagnostic("request", {connection:this.diagnosticId, id:msg.id, body:msg.params?.body, op:msg.method});
    const issue = this.#write(msg, verify, true);
    return this.next(m => m.id === msg.id && ('result' in m || 'error' in m) &&
      (!issue || this.#receiptIssue.get(m) === issue), { timeoutMs })
      .finally(() => {
        if (issue) this.#issuedText.delete(msg.id);
        this.#settleOp(msg.id, true);
      });
  }

  async #text(msg, timeoutMs, release = () => {}, admit = () => true) {
    const ws = this.ws, pacer = this.pacer, ticket = ++this.#admission;
    const current = () => this.ws === ws && !this.closed && !this.closing &&
      this.pacer === pacer && !pacer.closed && this.#admission === ticket;
    let owner;
    try {
      if (!this.#textSafety || !this.hello || !validateMessage('to_adapter', msg).ok)
        throw new WireError('text_suppressed');
      let admitted;
      const context = () => {
        if (!current() || !admit() || !current()) return null;
        const c = structuredClone(this.#textSafety.context(msg.params.body));
        if (!current()) return null;
        if (c?.policy) c.policy.reply_chars = structuredClone(this.hello.limits.reply_chars);
        admitted = c;
        return c;
      };
      owner = context()?.owner;
      if (typeof owner !== 'string' || !owner.length) throw new WireError('text_suppressed');
      if (this.#textBusy.has(owner)) { owner = undefined; throw new WireError('text_busy'); }
      this.#textBusy.add(owner);
      const gate = this.createTextGate(this.#textSafety.root, owner);
      let response;
      const checked = await gate.send({ kind: msg.method, body: msg.params.body,
        correlation_id: String(msg.id), payload: msg.params.args }, context, async action => {
        msg.params.args = action.payload;
        if (!validateMessage('to_adapter', msg).ok) throw new WireError('invalid filtered frame');
        const expected = JSON.stringify(admitted);
        const pending = this.#request(msg, timeoutMs, () => JSON.stringify(context()) === expected && current());
        release(); // pacing resumes after actual send, never after the receipt
        response = await pending;
        if (!validateMessage('to_runtime', response, { op: msg.method }).ok || response.error)
          throw new WireError('uncertain text delivery');
        return {kind:'mc.result', body:msg.params.body, correlation_id:String(msg.id), payload:response.result};
      });
      if (!checked.sent) throw new WireError('text_suppressed');
      return response;
    } finally {
      if (owner !== undefined) this.#textBusy.delete(owner);
      release();
    }
  }

  #route(msg, timeoutMs, paced, response, admit = () => true) {
    if (this.#inboxFault) return Promise.reject(this.#inboxFault);
    if (textOps.has(msg.method)) {
      const send = release => this.#text(msg, timeoutMs, release, admit);
      if (this.closed || this.closing) return Promise.reject(new WireError('closed while queued for action admission'));
      // Product text always crosses negotiated admission. `pace:false` retains
      // legacy non-text behavior, never an escape from text pacing/custody.
      if (!this.pacer && this.hello) this.pacer = new ActionPacer(this.hello.limits);
      if (!this.pacer) return Promise.reject(new WireError('text actions require a successful hello'));
      return this.pacer.enqueue(msg.params.body, send, { deferred:true });
    }
    const send = () => {
      ++this.#admission; // even an unpaced reentrant request supersedes old text
      const verify=()=>{if(!admit())throw new WireError('host_action_superseded');return true;};
      if (response) return this.#request(msg, timeoutMs, verify);
      this.#write(msg, verify);
      this.#settleOp(msg.id); // no waiter here; the response is read with next()
    };
    if (!paced || !this.pace) return send();
    if (this.closed || this.closing) return Promise.reject(new WireError('closed while queued for action admission'));
    if (!this.pacer) return Promise.reject(new WireError('paced actions require a successful hello'));
    return this.pacer.enqueue(msg.params.body, send);
  }

  /** Single canonical request only. Text uses the same mandatory gate as act.
   * Await text sends; non-text raw writes retain their synchronous semantics.
   * Intentional malformed/hostile probes belong in test-support/fixture-client.
   */
  sendRaw(msg) {
    return this.#route(this.#snapshot(msg), 10_000, false, false);
  }

  /** Text requests are paced when enabled, even without using act(). */
  request(method, params, { id = `${method}-${++this.n}`, timeoutMs = 10_000 } = {}) {
    return this.#route(this.#snapshot({ jsonrpc:'2.0', id, method, params }), timeoutMs, false, true);
  }

  /**
   * @template {keyof import('./protocol.d.ts').OpArgsMap} K
   * @overload
   * @param {K} op
   * @param {string} body
   * @param {import('./protocol.d.ts').OpArgsMap[K]} args
   * @param {{deadline_s?: number, id?: string, timeoutMs?: number, admit?: () => boolean, delegation?: {player: string, epoch: string}}} [options]
   * @returns {Promise<import('./protocol.d.ts').OpResponse<K>>}
   */
  /**
   * @param {string} op
   * @param {string} body
   * @param {any} args
   * @param {{deadline_s?: number, id?: string, timeoutMs?: number, admit?: () => boolean, delegation?: {player: string, epoch: string}}} options
   */
  act(op, body, args = {}, { deadline_s = 10, id = `${op}-${++this.n}`, timeoutMs, admit = () => true, delegation } = {}) {
    const msg = this.#snapshot({ jsonrpc:'2.0', id, method:op, params:{ body, deadline_s, args, ...(delegation === undefined ? {} : {delegation}) } });
    // A host may only RESTRICT final admission, never grant text authority.
    // This runs after pacing and again after the reentrant outgoing trace.
    return this.#route(msg, timeoutMs ?? (deadline_s + 5) * 1000, true, true, admit);
  }

  /** Takes the first queued message matching `pred`, waiting up to `timeoutMs`.
   * Unread ingress is limited to 1024 messages and 8 MiB of UTF-8 wire bytes.
   * Overflow clears the unusable inbox, closes ingress and rejects reads/actions
   * with WireError (adapter inbox overflow), even in non-strict mode.
   * Raw inbox is intentionally dynamic; schemas validate before public typed APIs.
   * @param {(message: any) => boolean} pred
   * @returns {Promise<any>}
   */
  next(pred = () => true, { timeoutMs = 10_000 } = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        done = true;
        // A silent peer never wakes the list: drop this waiter and its predicate now.
        this.waiters = this.waiters.filter(w => w !== look);
        reject(new WireError(`no matching message within ${timeoutMs} ms`));
      }, timeoutMs);
      let done = false;
      const look = () => {
        if (done) return;
        if (this.#inboxFault) {
          done = true;
          clearTimeout(timer);
          return reject(this.#inboxFault);
        }
        if (this.strict && this.violations.length) {
          done = true;
          clearTimeout(timer);
          const v = this.violations[0];
          return reject(new WireError(`adapter sent an off-spec message: ${v.errors.join('; ')}\n${JSON.stringify(v.msg)}`));
        }
        let i;
        try {
          i = this.inbox.findIndex(pred);
        } catch (err) { // fails this read only; later waiters must still wake
          done = true;
          clearTimeout(timer);
          return reject(err);
        }
        // Predicates are caller code and may synchronously trigger ingress.
        if (this.#inboxFault) {
          done = true;
          clearTimeout(timer);
          return reject(this.#inboxFault);
        }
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
    closeDiagnostic("client-close-call", {connection:this.diagnosticId});
    this.closing = true;
    // Cancellation settles opening before close() can synchronously emit open/error.
    this.#cancelOpen?.();
    this.pacer?.close();
    if (this.ws && !this.closed) this.ws.close(1000);
  }
}