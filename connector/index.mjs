// adapter endpoint transport only. Runtime surface protocol and host policy are separate.
import { EventEmitter } from 'node:events';
import {consumeGroundingEffect} from './owner-grounding.mjs';
import {grantHostText} from '../minds/reply-filter/provenance.js';
import { setTimeout as sleep } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { decodeFrame, redactor, IngressBudget } from './security.mjs';
import { validateMessage, VERSION } from '../driver/src/schema.mjs';
import { OwnerTextGate } from '../minds/reply-filter/owner.js';
import { WireLog } from './wire-log.mjs';
import { WorldTape } from './world-tape.mjs';
import { ExpectedDelta } from './expected-delta.mjs';
import { assertSafeUnixSocketPathSync, isUnixSocketUrl, parseUnixSocketTarget } from './transport-guard.mjs';

const UNIX_PEER_HELLO_TOKEN = 'unix-peer';
const SERVICE_JWT_HELLO_TOKEN = 'service-jwt-header';

function tlsValueEqual(a, b) {
  if (a === b) return true;
  if (Buffer.isBuffer(a) && Buffer.isBuffer(b)) return a.equals(b);
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => tlsValueEqual(v, b[i]));
  }
  return false;
}

function sameTlsConfig(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = ['ca', 'cert', 'key', 'servername', 'minVersion', 'rejectUnauthorized'];
  return keys.every(k => tlsValueEqual(a[k], b[k]));
}

const textOps = new Set(['mc.reply', 'menu.open', 'villager.say']);

export function backoff(attempt, random = Math.random) {
  // Equal jitter: 1..2 then 2..4 seconds. Leave room for the default 5s
  // handshake inside the 10s recovery budget even after a long outage.
  const cap = 2000 * 2 ** Math.min(attempt, 1);
  return cap / 2 + random() * cap / 2;
}
const local = (code) => ({ status: 'cancelled', code, note: '', evidence: {} });

/** Many authenticated adapter connections, no game logic, no offline action queue.
 * `act` returns an adapter result or an explicitly local transport disposition.
 * Local dispositions are NOT fabricated wire results (see README).
 */
export class Connector extends EventEmitter {
  #textSafety;
  // Read-only host prerequisite; native text admission still performs all fences.
  get groundingEnabled() { return !!this.#textSafety; }
  canGround(body,owner) {
    const route=this.routes.get(body),s=this.servers.get(route?.server);
    if(!this.#textSafety || !owner || !route?.capabilities?.ops?.includes('mc.reply') || !s?.ready || s.draining)return false;
    try {
      const c=this.#textSafety.context(body,{server:s.id,generation:s.generation});
      return this.routes.get(body)===route && this.servers.get(s.id)===s && s.ready && !s.draining &&
        c?.owner===owner && c.available===true && typeof c.custody==='string' && !!c.custody &&
        ['minor','adult'].includes(c.policy?.data_class) && c.policy.owner_online===true && c.policy.reply_allowed===true;
    } catch {return false;}
  }
  #expectedDelta = new ExpectedDelta();
  #textBusy = new Set();
  #actionObservations = new WeakMap();
  #receiptSequences = new WeakMap();
  #preSendRefusals = new WeakSet();
  /** True only for an exact local outcome issued before send custody began. */
  definitelyNotSent(outcome) { return this.#preSendRefusals.has(outcome); }
  /** Last event sequence before this exact terminal Adapter frame arrived. */
  receiptSequence(result) { return this.#receiptSequences.get(result); }
  /** Immutable admitted snapshot metadata, bound to the actual result object. */
  actionObservation(result) { return this.#actionObservations.get(result); }
  /** Reply budget from the current authenticated handshake for this body. */
  replyLimit(body, dataClass) {
    const route = this.routes.get(body), server = this.servers.get(route?.server);
    if (!server?.ready || server.draining || route.generation !== server.generation) return;
    if (dataClass === 'minor' || dataClass === 'adult') return server.hello.limits.reply_chars[dataClass];
  }
  constructor({ servers, minIntervalMs = 100, maxPending = 1000,
    maxRoutes = 10_000, ingressRate = 2000, ingressBurst = 4000,
    handshakeMs = 5000, silenceMs = 30_000, pingMs = 10_000,
    resultGraceMs = 5000, worldIdentity = false, random = Math.random, log = () => {}, now = () => performance.now(), textSafety, wireLog, worldTape, notificationEpisode = () => null }) {
    super();
    if (textSafety !== undefined && (typeof textSafety?.root !== 'string' ||
        !textSafety.root.length || typeof textSafety.context !== 'function')) throw new Error('invalid textSafety');
    if (wireLog !== undefined && !(wireLog instanceof WireLog)) throw Error('invalid wireLog');
    if (worldTape !== undefined && (!(worldTape instanceof WorldTape) || !wireLog)) throw Error('worldTape requires WireLog');
    this.worldTape = worldTape;
    worldTape?.bindConnector(this);
    this.wireLog = wireLog;
    this.notificationEpisode = notificationEpisode;
    this.#textSafety = textSafety && { root: textSafety.root, context: textSafety.context };
    if (!Array.isArray(servers)) throw new Error('servers required');
    for (const [name, value] of Object.entries({ minIntervalMs, maxPending, maxRoutes, ingressRate, ingressBurst, handshakeMs, silenceMs, pingMs, resultGraceMs })) {
      if (!Number.isSafeInteger(value) || value < 1) throw new Error(`invalid ${name}`);
    }
    if (typeof now !== 'function') throw new Error('invalid now');
    this.routes = new Map();
    this.servers = new Map();
    this.options = { worldIdentity, minIntervalMs, maxPending, maxRoutes, ingressRate, ingressBurst, handshakeMs, silenceMs, pingMs, resultGraceMs, random, log, now };
    this.running = false;
    this.credentials = new Set();
    this.generations = new Map();
    this.reconcileServers(servers);
  }

  /** Atomically validate membership, then drain removals/changes without cancelling receipts. */
  reconcileServers(servers) {
    if (!Array.isArray(servers)) throw new Error('invalid server config');
    const wanted = new Map();
    for (const entry of servers) {
      if (!entry || typeof entry !== 'object') throw new Error('invalid server config');
      const { id, url, socketPath, token, credential, tls, maxAuthRetries = 3, serverHealth = false } = entry;
      if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id) || wanted.has(id)) {
        throw new Error('invalid server config');
      }
      if (!Number.isSafeInteger(maxAuthRetries) || maxAuthRetries < 0) throw new Error('invalid server config');
      if (typeof serverHealth !== 'boolean') throw new Error('invalid server config');
      if (credential !== undefined && typeof credential !== 'function') throw new Error('invalid server config');
      if (credential !== undefined && token !== undefined) throw new Error('invalid server config');
      if (tls !== undefined && (typeof tls !== 'object' || tls === null || Array.isArray(tls) || tls.rejectUnauthorized === false)) {
        throw new Error('invalid server config');
      }
      const safeTls = tls ? Object.fromEntries(
        Object.entries(tls).filter(([k, v]) => ['ca', 'cert', 'key', 'servername', 'minVersion'].includes(k) && v !== undefined),
      ) : null;

      let normalizedUrl = url;
      let unixSocketPath = null;
      if (socketPath !== undefined || isUnixSocketUrl(url)) {
        if (socketPath !== undefined && url !== undefined) throw new Error('invalid server config');
        if (credential !== undefined) throw new Error('unix socket transport does not accept bearer credential callback');
        unixSocketPath = parseUnixSocketTarget(socketPath ?? url);
        normalizedUrl = `ws+unix://${unixSocketPath}:/`;
      } else {
        let u;
        try { u = new URL(url); } catch { throw new Error('invalid server config'); }
        if (!['ws:', 'wss:'].includes(u.protocol) || u.username || u.password || u.search || u.hash) {
          throw new Error('invalid server config');
        }
        if (u.protocol === 'ws:' && !['127.0.0.1', '[::1]', 'localhost'].includes(u.hostname)) {
          throw new Error('non-loopback endpoints require wss');
        }
      }

      let resolvedToken = token;
      if (credential === undefined) {
        if (unixSocketPath && resolvedToken === undefined) {
          resolvedToken = UNIX_PEER_HELLO_TOKEN;
        }
        if (typeof resolvedToken !== 'string' || !resolvedToken || /[\u0000-\u0020\u007f]/.test(resolvedToken) || '[REDACTED]'.includes(resolvedToken)) {
          throw new Error('invalid server config');
        }
      }
      wanted.set(id, {
        id,
        url: normalizedUrl,
        unixSocketPath,
        token: resolvedToken,
        credential: credential ?? null,
        tls: safeTls ? { ...safeTls, rejectUnauthorized: true } : null,
        maxAuthRetries,
        serverHealth,
      });
    }
    this.wireLog?.bindConnector(this);
    // Retain historical credentials for redaction after rotation/removal too.
    for (const c of wanted.values()) if (c.token && c.token !== UNIX_PEER_HELLO_TOKEN) this.credentials.add(c.token);
    this.wireLog?.addCredentials(this.credentials);
    for (const [id, s] of this.servers) {
      const next = wanted.get(id);
      if (next && next.url === s.url && next.token === s.token && next.credential === s.credential
          && next.maxAuthRetries === s.maxAuthRetries && next.serverHealth === s.serverHealth && sameTlsConfig(next.tls, s.tls)) {
        const withdrawing = s.draining || s.rotating;
        s.draining = false; s.rotating = false; s.replacement = null;
        // A withdrawn removal may have cancelled the only pending retry.
        if (withdrawing && this.running && !s.disabled && !s.ws) this.#dial(s);
      } else if (next && next.url === s.url) {
        // Credential-only rotation does not make a healthy helper unavailable
        // while long-lived receipts finish. Keep OLD accepted until NEW is ready.
        s.draining = false; s.rotating = true; s.replacement = next;
        queueMicrotask(() => this.#completeDrain(s));
      } else {
        s.draining = true; s.rotating = false; s.replacement = next ?? null;
        clearTimeout(s.retry); s.retry = null;
        queueMicrotask(() => this.#completeDrain(s));
      }
      wanted.delete(id);
    }
    for (const config of wanted.values()) this.#addServer(config);
  }

  #addServer(config, generation = 0) {
    const s = { ...config, ws: null, generation, attempt: 0, authFailures: 0, authForceRefresh: false, dialing: false, dialSeq: 0, pending: new Map(), ready: false, disabled: false, draining: false, rotating: false };
    this.servers.set(s.id, s);
    if (this.running) this.#dial(s);
  }

  #completeDrain(s) {
    if ((!s.draining && !s.rotating) || s.pending.size || this.servers.get(s.id) !== s) return;
    const replacement = s.replacement;
    this.#disconnect(s, false);
    this.servers.delete(s.id);
    if (replacement) this.#addServer(replacement, s.generation);
    this.#status({ server: s.id, state: replacement ? 'rotating' : 'drained' });
  }

  #status(status) {
    // Optional host diagnostics never become transport failures. Snapshot like
    // EventEmitter, retaining once/remove semantics and isolating each observer.
    for (const listener of this.rawListeners('status')) {
      try { listener.call(this, status); }
      catch { /* No recursive diagnostics or observer error text. */ }
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    for (const s of this.servers.values()) if (!s.disabled) this.#dial(s);
  }

  stop() {
    this.running = false;
    // A close observer may stop/start synchronously. Retire only the sessions
    // present at entry, never replacement sockets or credential acquisitions.
    const sessions = [...this.servers.values()].map(s => ({ s, ws: s.ws, dialSeq: s.dialSeq }));
    for (const { s, ws, dialSeq } of sessions) {
      if (s.dialSeq === dialSeq) this.#disconnect(s, false, ws);
    }
  }

  health() {
    return [...this.servers.values()].map(({ id, ready, disabled, draining, rotating, generation, pending }) =>
      ({ id, ready, disabled, draining, rotating, generation, pending: pending.size }));
  }

  /** Read-only correlation for an observed task ID, never evidence of completion.
   * No args, owner text, credentials or unrelated pending requests are exposed.
   */
  pendingTask(body, id) {
    const route = this.routes.get(body), s = this.servers.get(route?.server);
    const task = s?.pending.get(id);
    if (!this.running || !s?.ready || route.generation !== s.generation ||
        !task || task.body !== body || task.route !== route) return undefined;
    return Object.freeze({task_id:id, operation:task.op});
  }

  #record(s, direction, message, trace, episode) {
    try {
      // Endpoint IDs, like helper IDs, are causal scope. Never rewrite them or
      // allow a current/removed credential to escape through envelope metadata.
      const body = trace?.body ?? message.params?.body;
      if (this.wireLog && [...this.credentials].some(token => s.id.includes(token) || body?.includes(token))) throw Error('credential in envelope identity');
      const context = this.wireLog?.wire({ server: s.id, generation: s.generation, direction, message, episode }, trace);
      if (context) this.worldTape?.record(this.wireLog, context, message, [...this.credentials]);
      return context;
    }
    catch (error) {
      s.disabled = true; this.#disconnect(s, false);
      if (error.code?.startsWith('world_tape_')) this.#status({ server: s.id, state: 'world-tape-refused', reason: error.code });
      throw Error('wire log failed');
    }
  }

  #log(s, direction, message, trace, episode) {
    const transport = s.ws;
    const context = direction === 'to_runtime' ? this.#record(s, direction, message, trace, episode) : undefined;
    const scrub = redactor([...this.credentials]);
    try { this.options.log(scrub({ server: s.id, generation: s.generation, direction, message })); }
    catch {
      if (s.ws === transport) { s.disabled = true; this.#disconnect(s, false, transport); }
      throw new Error('wire log failed');
    }
    return context;
  }

  #send(s, msg) {
    const transport = s.ws;
    this.#log(s, 'to_adapter', msg);
    if (s.ws !== transport || transport?.readyState !== WebSocket.OPEN) throw new Error('transport changed');
    this.#record(s, 'to_adapter', msg);
    transport.send(JSON.stringify(msg));
  }

  #handleServerAuthFailure(s, ws, cause, closeCode) {
    if (s.credential && s.authFailures < s.maxAuthRetries) {
      s.authFailures += 1;
      s.authForceRefresh = true;
      this.#disconnect(s, true, ws, { cause, closeCode });
      return;
    }
    s.disabled = true;
    this.#disconnect(s, false, ws, { cause, closeCode });
    this.#status({ server: s.id, state: 'refused' });
  }

  #dial(s) {
    if (!this.running || s.disabled || s.draining || s.ws || s.dialing) return;
    if (s.unixSocketPath) {
      try {
        assertSafeUnixSocketPathSync(s.unixSocketPath);
      } catch {
        this.#disconnect(s, true, null, { cause: 'unsafe-unix-socket' });
        return;
      }
    }
    if (!s.credential) {
      this.#openServerSocket(s, s.token, false);
      return;
    }
    const dialSeq = ++s.dialSeq;
    const forceRefresh = s.authForceRefresh;
    s.dialing = true;
    // Credential acquisition has its own pre-socket handshakeMs budget.
    s.credentialTimer = setTimeout(() => {
      if (!this.running || s.disabled || s.draining || s.dialSeq !== dialSeq) return;
      s.dialSeq += 1; // Fence late provider settlement before recovery callbacks.
      this.#handleServerAuthFailure(s, null, 'credential-timeout', 4001);
    }, this.options.handshakeMs);
    Promise.resolve()
      .then(() => s.credential({ forceRefresh }))
      .then(resolved => {
        if (!this.running || s.disabled || s.draining || s.dialSeq !== dialSeq) return;
        clearTimeout(s.credentialTimer); s.credentialTimer = null;
        s.dialing = false;
        if (typeof resolved !== 'string' || !resolved || /[\u0000-\u0020\u007f]/.test(resolved) || '[REDACTED]'.includes(resolved)) {
          throw new Error('invalid dynamic server credential');
        }
        this.credentials.add(resolved);
        this.wireLog?.addCredentials(this.credentials);
        this.#openServerSocket(s, resolved, true);
      })
      .catch(() => {
        if (!this.running || s.disabled || s.draining || s.dialSeq !== dialSeq) return;
        s.dialing = false;
        this.#handleServerAuthFailure(s, null, 'credential-refresh-failed', 4001);
      });
  }

  #openServerSocket(s, authToken, sendBearerHeader) {
    if (!this.running || s.disabled || s.draining || s.ws) return;
    if (s.unixSocketPath) {
      try {
        assertSafeUnixSocketPathSync(s.unixSocketPath);
      } catch {
        this.#disconnect(s, true, null, { cause: 'unsafe-unix-socket' });
        return;
      }
    }
    s.generation = (this.generations.get(s.id) ?? 0) + 1;
    this.generations.set(s.id, s.generation);
    s.ready = false;
    s.lastSend = -Infinity;
    s.admission = null;
    s.bodyNext = new Map();
    s.lastReceive = performance.now();
    s.ingress = new IngressBudget(this.options.ingressRate, this.options.ingressBurst);
    s.helloId = `hello-${randomUUID()}`;
    s.poseHello = true;
    // Transport-authenticated RS256 service JWTs travel in the HTTPS/WSS
    // Authorization header and exceed hello.params.token's 512-char wire limit.
    const helloToken = sendBearerHeader ? SERVICE_JWT_HELLO_TOKEN : authToken;
    const wsOpts = {
      maxPayload: 1024 * 1024,
      perMessageDeflate: false,
      autoPong: false,
      handshakeTimeout: this.options.handshakeMs,
      rejectUnauthorized: true,
      ...(s.tls ?? {}),
      ...(sendBearerHeader ? { headers: { authorization: `Bearer ${authToken}` } } : {}),
    };
    const ws = new WebSocket(s.url, wsOpts);
    s.ws = ws;
    const current = () => this.running && s.ws === ws;
    s.handshake = setTimeout(() => { if (current()) this.#disconnect(s, true, ws, { cause: 'handshake-timeout' }); }, this.options.handshakeMs);
    ws.on('unexpected-response', (_req, res) => {
      if (!current()) return;
      res?.resume?.();
      if (res?.statusCode === 401) {
        this.#handleServerAuthFailure(s, ws, 'http-unauthorized', 4001);
      } else if (res?.statusCode === 403) {
        s.disabled = true;
        this.#disconnect(s, false, ws, { cause: 'http-forbidden', closeCode: 4003 });
        this.#status({ server: s.id, state: 'refused' });
      } else {
        this.#disconnect(s, true, ws, { cause: 'unexpected-response' });
      }
    });
    ws.on('open', () => {
      if (!current()) return;
      try { this.#send(s, { jsonrpc: '2.0', id: s.helloId, method: 'hello', params: { version: VERSION, token: helloToken, extensions: this.options.worldIdentity ? ['owner_snapshot_v1','world_identity_v1'] : ['owner_snapshot_v1'], ...(s.serverHealth ? { capabilities: ['server.health'] } : {}) } }); }
      catch { this.#disconnect(s, true, ws); }
    });
    ws.on('message', (data, binary) => {
      if (!current()) return;
      try {
        if (binary) throw new Error('binary frame');
        if (!s.ingress.accept()) throw Error('wire rate limit');
        const msg = decodeFrame(data, binary, m => m?.id === s.helloId ? 'hello' : s.pending.get(m?.id)?.op);
        const p = s.pending.get(msg?.id);
        s.lastReceive = performance.now();
        if (!s.ready) {
          if (msg.id !== s.helloId) throw new Error('message before hello');
          this.#log(s, 'to_runtime', msg);
          if (!current()) return; // log hooks can synchronously replace the session
          if (msg.error) {
            if (s.poseHello && msg.error.code === -32602 && msg.error.data?.code === 'bad_args') {
              s.poseHello = false;
              s.helloId = `hello-${randomUUID()}`;
              this.#send(s, {jsonrpc:'2.0',id:s.helloId,method:'hello',params:{version:VERSION,token:helloToken}});
              return;
            }
            if (msg.error.data?.code === 'unauthorized') {
              this.#handleServerAuthFailure(s, ws, 'hello-unauthorized', 4001);
              return;
            }
            s.disabled = true;
            this.#disconnect(s, false, ws);
            this.#status({ server: s.id, state: 'refused' });
            return;
          }
          clearTimeout(s.handshake);
          s.hello = msg.result;
          // Smooth admission, not burst credit: use this session's advertised
          // connection/body rates plus a small transport/timer safety margin.
          s.connectionGap = Math.max(this.options.minIntervalMs, 1000 / s.hello.limits.actions_per_s_connection + 5);
          s.bodyGap = 1000 / s.hello.limits.actions_per_s_body + 5;
          s.ready = true;
          // Reset only after successful auth, never on TCP open.
          s.attempt = 0;
          s.authFailures = 0;
          s.authForceRefresh = false;
          s.seq = 0;
          s.ping = setInterval(() => {
            if (!current()) return;
            if (performance.now() - s.lastReceive >= this.options.silenceMs) this.#disconnect(s, true, ws, { cause: 'silence-timeout' });
            else ws.ping();
          }, this.options.pingMs);
          this.#status({ server: s.id, state: 'ready' });
          return;
        }
        if (msg.method) {
          if (msg.method === 'server.health' &&
              !(s.serverHealth && s.poseHello && s.hello.capabilities?.includes('server.health'))) {
            throw new Error('server health was not negotiated');
          }
          if (msg.params.seq !== s.seq + 1) throw new Error('event sequence gap or regression');
          s.seq = msg.params.seq;
          const body = msg.params.body;
          if (msg.method === 'body.appeared') {
            if (!this.routes.has(body) && this.routes.size >= this.options.maxRoutes) throw Error('route limit');
            this.routes.set(body, { server: s.id, generation: s.generation, capabilities: msg.params.data.capabilities });
          }
          // Late events from a previous owner must not drive or kill a helper
          // now routed elsewhere. Snapshot ownership so an owned departure is
          // delivered once even though its route is retired before callbacks.
          const route = this.routes.get(body);
          const ownsRoute = route?.server === s.id;
          if (ownsRoute && ['body.gone', 'body.departed'].includes(msg.method)) this.routes.delete(body);
          const taskId = ownsRoute && msg.method === 'mc.state' ? msg.params.data.task : null;
          const candidate = taskId ? s.pending.get(taskId) : undefined;
          const action = candidate && candidate.body === body && candidate.route === route ? candidate : undefined;
          // Commit sequence/route fences before any reentrant host log callback.
          const episode = this.wireLog && ownsRoute ? this.notificationEpisode(msg, action?.trace?.episode) : null;
          const trace = this.#log(s, 'to_runtime', msg, undefined, episode);
          if (!current()) return;
          if (typeof action?.onStarted === 'function' && s.pending.get(taskId) === action && this.routes.get(body) === route) {
            const notify = action.onStarted; action.onStarted = undefined;
            // Observation is proof of this exact task starting, NOT a terminal result.
            // The host observer is optional: its failure is not a protocol failure.
            try {
              notify({ id: taskId, source: 'observation', status: 'started',
                body, state: structuredClone(msg.params) });
            } catch {
              this.#status({ server: s.id, state: 'follow-start-observer-failed' });
            }
          }
          if (!current()) return; // onStarted (or its diagnostics) may replace the session.
          if (ownsRoute || msg.method === 'server.health') {
            const notification = { server: s.id, message: msg, ...(trace ? { trace } : {}) };
            // Snapshot raw wrappers to retain EventEmitter once/removal semantics.
            // Optional consumers cannot turn validated events into protocol failures.
            for (const listener of this.rawListeners('notification')) {
              if (!current()) return; // Never publish old work into a restarted session.
              try { listener.call(this, notification); }
              catch { this.#status({ server: s.id, state: 'notification-observer-failed' }); }
            }
          }
        } else {
          const receiptSequence = s.seq; // Capture before reentrant log hooks.
          const trace = this.#log(s, 'to_runtime', msg, p?.trace);
          if (!current()) return;
          if (p) {
            const context = trace ? { trace } : {};
            if (msg.error) {
              this.#finish(s, msg.id, { source: 'protocol', error: msg.error, ...context });
            } else {
              this.#finish(s, msg.id, { source: 'adapter', result: msg.result, ...context }, receiptSequence);
            }
          } else {
            // A duplicate completed response is harmless; never deliver a second outcome.
            this.#status({ server: s.id, state: 'unmatched-response' });
          }
        }
      } catch {
        // Fence failed-session routes and sends before publishing any host callback.
        // Cleanup remains bound to this socket, never a replacement from a log hook.
        this.#disconnect(s, true, ws, { cause: 'protocol-failure' });
        this.#status({ server: s.id, state: 'protocol-failure' });
      }
    });
    const control = (data, ping) => {
      if (!current()) return;
      if (!s.ingress.accept()) return this.#disconnect(s, true, ws, { cause: 'control-rate-limit' });
      s.lastReceive = performance.now();
      if (ping) ws.pong(data);
    };
    ws.on('pong', data => control(data, false));
    ws.on('ping', data => control(data, true));
    ws.on('error', () => { if (current()) this.#disconnect(s, true, ws, { cause: 'socket-error' }); });
    ws.on('close', (code) => {
      if (!current()) return;
      if (code === 4001 && s.credential) {
        this.#handleServerAuthFailure(s, ws, 'peer-close', code);
        return;
      }
      if ([4001, 4002, 4003].includes(code)) s.disabled = true;
      this.#disconnect(s, !s.disabled, ws, { cause: 'peer-close', closeCode: code });
    });
  }

  #finish(s, id, outcome, receiptSequence) {
    const p = s.pending.get(id);
    if (!p) return;
    s.pending.delete(id);
    clearTimeout(p.timer);
    const result = { id, ...outcome };
    if (outcome.source === 'adapter') this.#receiptSequences.set(result, receiptSequence);
    if (outcome.source === 'adapter') this.#actionObservations.set(result, p.observation);
    // The reserved stop slot cannot bypass the adapter's own rolling limits.
    // A refused safety stop is not physical quiescence: retire this transport,
    // whose close cancels its tasks, before publishing the refusal. Never replay
    // the stop or ordinary pending work. Other helpers on this endpoint also
    // lose their route and must reconcile on a fresh connection.
    // Only a scoped barrier from the still-current route owns that transport
    // fence. An authoritative revoked-lease refusal proves the barrier no
    // longer owns native work, even when preview replacement kept the route.
    // Preserve its unconfirmed result without clearing a successor's ghost;
    // other refusals and bare emergency Stop retain fail-closed behavior.
    const revokedScope = p.scopedStop && outcome.source === 'adapter' &&
      outcome.result?.status === 'rejected' && outcome.result.code === 'authority_revoked';
    if (p.safetyStop && outcome.source !== 'local' && !revokedScope &&
        (!p.scopedStop || this.routes.get(p.body) === p.route) &&
        !(outcome.result?.status === 'done' && outcome.result.code === 'stopped')) {
      this.#disconnect(s, true, s.ws, { cause: 'safety-stop-refused' });
    }
    this.#expectedDelta.finish(p.expectedDelta, outcome);
    p.resolve(result);
    queueMicrotask(() => this.#completeDrain(s));
    // Optional projection runs only after terminal custody is committed. Neither
    // it nor its diagnostic observers may change a receipt or interrupt teardown.
    if (p.spatial) {
      try {
        this.emit('landmark-outcome', {...p.spatial, id, body:p.body,
          server:s.id, generation:p.route.generation, ...structuredClone(outcome)});
      } catch {
        this.#status({ server: s.id, state: 'landmark-observer-failed' });
      }
    }
  }

  #disconnect(s, retry, expected = s.ws, { cause = 'transport', closeCode, actionId } = {}) {
    if (s.ws !== expected) return;
    s.dialSeq += 1;
    clearTimeout(s.credentialTimer); s.credentialTimer = null;
    s.dialing = false;
    const lost = s.ready && s.ws ? { server: s.id, generation: s.generation,
      intentional: !this.running || s.draining || s.rotating, disabled: s.disabled } : null;
    // Snapshot before settling pending work. Do not expose peer close/error text,
    // arguments, body/owner identities or credentials through diagnostics.
    const at = performance.now();
    const entry = actionId ? [actionId, s.pending.get(actionId)] : s.pending.entries().next().value;
    const action = entry?.[1];
    let diagnostic;
    try {
      diagnostic = redactor([...this.credentials])({ cause, ...(closeCode === undefined ? {} : { closeCode }),
        receiveAgeMs: Math.max(0, at - s.lastReceive), pending: s.pending.size,
        ...(action ? { pendingAction: { id: entry[0], op: action.op,
          ageMs: Math.max(0, at - action.startedAt), deadlineMs: action.deadlineMs } } : {}) });
    } catch { /* Diagnostics must not prevent fencing or retry. */ }
    clearTimeout(s.handshake);
    clearInterval(s.ping);
    const ws = s.ws;
    s.ws = null; // fence all callbacks before disposing the transport
    s.ready = false;
    for (const [body, route] of this.routes) if (route.server === s.id) this.routes.delete(body);
    for (const id of s.pending.keys()) this.#finish(s, id, { source: 'local', result: local('disconnected') });
    if (ws) ws.terminate();
    clearTimeout(s.retry);
    if (retry && this.running && !s.disabled && !s.draining) {
      const delayMs = backoff(s.attempt++, this.options.random);
      const generation = s.generation;
      const timer = setTimeout(() => {
        if (s.retry !== timer || s.generation !== generation) return;
        s.retry = null;
        this.#dial(s);
      }, delayMs);
      s.retry = timer;
      // Host callbacks may synchronously stop/start. Publish only after the
      // cancellable retry exists; no lifecycle mutation follows the callback.
      this.#status({ server: s.id, state: 'backoff', delayMs, ...diagnostic });
    }
    // One event per authenticated generation, including terminal close codes.
    // All lifecycle mutation is complete before this reentrant observer runs.
    if (lost) {
      try { this.emit('transport-closed', lost); }
      catch {
        this.#status({ server: s.id, state: 'transport-close-observer-failed' });
      }
    }
  }

  /** No hidden queue or replay. Pacing rejection means nothing was sent.
   * Each call receives a fresh transport ID; caller correlations belong to the host.
   */
  async act(op, body, args = {}, options = {}) {
    const route = this.routes.get(body);
    const scope = { server: route?.server, generation: route?.generation, body, op };
    const outcome = await this.#act(op, body, args, options);
    // Exactly the outcome returned to the caller, including pre-send refusals and
    // text-gate dispositions. Never label a local result an adapter receipt.
    // Optional projection: neither it nor its diagnostic observers may replace
    // the disposition with an exception after a confirmed world effect.
    try {
      this.emit('action-outcome', { ...scope, ...structuredClone(outcome) });
    } catch {
      this.#status({ server: scope.server, state: 'action-observer-failed' });
    }
    return outcome;
  }

  async #act(op, body, args = {}, { deadline_s = 10, trace, wireEpisode, onStarted, delegation, previewLease, landmark, admit = () => true, safetyStop = false, hostGrounding, waitForPacing, dispatchSignal } = {}) {
    const route = this.routes.get(body);
    const s = this.servers.get(route?.server);
    const id = `action-${randomUUID()}`;
    const preSend = result => {
      const outcome = { id, source: 'local', result };
      this.#preSendRefusals.add(outcome);
      return outcome;
    };
    let sendAttempted = false;
    const refuse = code => sendAttempted ? { id, source: 'local', result: local(code) } : preSend(local(code));
    const grounding=hostGrounding===undefined?null:consumeGroundingEffect(hostGrounding,body,args?.text);
    if(hostGrounding!==undefined && (op!=='mc.reply' || !grounding))return refuse('text_suppressed');
    if (typeof admit !== 'function' || typeof safetyStop !== 'boolean' || safetyStop && op !== 'mc.stop') return refuse('bad_args');
    if (!this.running || !s?.ready || route.generation !== s.generation) return refuse('disconnected');
    if (s.draining) return refuse('draining');
    if (trace) {
      try {
        this.wireLog.check(trace, { server: s.id, body, generation: s.generation });
        if (trace.kind === 'wire' && trace.direction !== 'to_runtime') throw Error('invalid action cause');
      }
      catch { return refuse('bad_trace'); }
    }
    const transport = s.ws;
    let msg;
    // Snapshot JSON before validation: caller getters/toJSON and the synchronous
    // logger must not change the payload after its schema/limit checks.
    try { msg = JSON.parse(JSON.stringify({ jsonrpc: '2.0', id, method: op, params: { body, deadline_s, args, ...(delegation === undefined ? {} : {delegation}), ...(previewLease===undefined?{}:{preview_lease:previewLease}) } })); }
    catch { return refuse('bad_args'); }
    if (s.ws !== transport || !s.ready || s.draining || this.routes.get(body) !== route) return refuse('disconnected');
    op = msg.method;
    ({ body, deadline_s, args } = msg.params);
    if (!validateMessage('to_adapter', msg).ok || op === 'hello') return refuse('bad_args');
    if (!route.capabilities.ops.includes(op)) return refuse('unsupported');
    const limits = s.hello.limits;
    // A safety-enabled route applies its authenticated class budget inside the
    // owner gate. The outer size bound must not impose the minor budget on adults.
    const replyLimit = this.#textSafety ? Math.max(limits.reply_chars.minor, limits.reply_chars.adult)
      : Math.min(limits.reply_chars.minor, limits.reply_chars.adult);
    if (deadline_s > limits.deadline_s_max ||
        (op === 'mc.reply' && args.text.length > replyLimit)) {
      return refuse('limit_exceeded');
    }
    const pacingDelay = at => Math.max(s.lastSend + s.connectionGap, s.bodyNext.get(body) ?? -Infinity) - at;
    const paced = () => {
      const at = this.options.now();
      // Expire absent helpers too; admission memory is bounded by recent sends,
      // not every helper ever seen during a long-lived connection.
      for (const [key, next] of s.bodyNext) if (at >= next) s.bodyNext.delete(key);
      // At most one scoped barrier plus one bare emergency Stop per body.
      // A held scoped receipt must not consume the bare emergency reserve.
      if (safetyStop && op === 'mc.stop') return [...s.pending.values()].some(p=>p.op==='mc.stop' && p.observation?.body===body && (msg.params.preview_lease!==undefined || args.owner_stop_epoch!==undefined || !p.scopedStop));
      return s.pending.size >= this.options.maxPending ||
        pacingDelay(at) > 0;
    };
    // Opt-in native calls wait only BEFORE their one send. Another body may
    // consume the connection window while we sleep; re-read it without replay.
    // Bound contention by the caller's deadline; pending limits still refuse.
    if (waitForPacing === true && !safetyStop) {
      const until = performance.now() + deadline_s * 1000;
      for (;;) {
        if (dispatchSignal?.aborted) return refuse('authority_revoked');
        if (!this.running || s.ws !== transport || !s.ready || s.draining || this.routes.get(body) !== route)
          return refuse('disconnected');
        const remaining = until - performance.now();
        if (remaining <= 0) return refuse('paced');
        const delay = pacingDelay(this.options.now());
        if (delay <= 0 || s.pending.size >= this.options.maxPending) break;
        try { await sleep(Math.min(Math.ceil(delay) + 1, remaining), undefined, { signal: dispatchSignal }); }
        catch (error) {
          if (error.name !== 'AbortError') throw error;
          return refuse('authority_revoked');
        }
      }
    }
    if (paced()) return refuse('paced');
    const dispatch = (verify) => {
      if (!this.running || !s.ready || s.draining || s.ws !== transport || this.routes.get(body) !== route) return Promise.resolve(refuse('disconnected'));
      if (paced()) return Promise.resolve(refuse('paced'));
      const deltaRefusal = () => {
        const blocked = this.#expectedDelta.check(route, op, args);
        return blocked && preSend({ ...local(blocked.code), evidence: blocked.evidence });
      };
      const blocked = deltaRefusal();
      if (blocked) return Promise.resolve(blocked);
      const ws = s.ws;
      const admission = s.admission = Symbol();
      let finalAdmission;
      // Both host hooks can reenter. No callbacks may follow final admission.
      try {
        this.#log(s, 'to_adapter', msg);
        // Restrictive host fence only; it cannot bypass schema, route, text or
        // adapter authorization. Text context must be checked after this hook,
        // since even an approving hook may have revoked text availability.
        finalAdmission = admit();
        if (finalAdmission !== true && typeof finalAdmission !== 'function') return Promise.resolve(refuse('authority_revoked'));
        if (verify && !verify()) return Promise.resolve(refuse('text_suppressed'));
      } catch {
        this.#disconnect(s, true, ws);
        return Promise.resolve(refuse('disconnected'));
      }
      if (!this.running || s.ws !== ws || !s.ready || s.draining || this.routes.get(body) !== route) return Promise.resolve(refuse('disconnected'));
      if (s.admission !== admission || paced()) return Promise.resolve(refuse('paced'));
      // A prepared admission may supply a callback-free custody predicate. Run
      // it after text lookups and injected clocks, immediately before send custody.
      if (typeof finalAdmission === 'function' && finalAdmission() !== true) return Promise.resolve(refuse('host_action_superseded'));
      const finalBlocked = deltaRefusal();
      if (finalBlocked) return Promise.resolve(finalBlocked);
      const expectedDelta = this.#expectedDelta.begin(route, op, args);
      return new Promise((resolve) => {
        const deadlineMs = deadline_s * 1000;
        const timer = setTimeout(() => this.#disconnect(s, true, ws, { cause: 'result-timeout', actionId: id }), deadlineMs + this.options.resultGraceMs);
        s.pending.set(id, { op, expectedDelta, safetyStop, previewLease:msg.params.preview_lease, scopedStop:msg.params.preview_lease!==undefined || args.owner_stop_epoch!==undefined, body, route, startedAt: performance.now(), deadlineMs, onStarted: op === 'mc.follow' ? onStarted : undefined, resolve, timer, trace, observation: Object.freeze({op: msg.method, body: msg.params.body, click: op === 'villager.say' ? msg.params.args.click : undefined}) });
        if (['mc.blueprint','mc.fill_area','mc.clear_area'].includes(op))
          s.pending.get(id).spatial = {op,args:structuredClone(msg.params.args),landmark:structuredClone(landmark)};
        try {
          // No host callback follows final admission. This is a send attempt, not
          // proof of delivery; only a received adapter result confirms it.
          sendAttempted = true;
          const actionTrace = this.#record(s, 'to_adapter', msg, trace, wireEpisode);
          s.pending.get(id).trace = actionTrace;
          ws.send(JSON.stringify(msg));
          s.lastSend = this.options.now();
          s.bodyNext.set(body, s.lastSend + s.bodyGap);
        } catch { this.#disconnect(s, true, ws); }
      });
    };
    // Ambient broadcasts have no trusted owner/click provenance yet. Never let
    // an advertised capability turn this new text surface into a raw send path.
    if (op === 'villager.say_local') return refuse('text_suppressed');
    if (!textOps.has(op)) return dispatch();
    if (!this.#textSafety) return refuse('text_suppressed');
    let reservedOwner, grant;
    try {
      const readContext = (checkPacing = true) => {
        if (!this.running || !s.ready || s.draining || s.ws !== transport || this.routes.get(body) !== route) return null;
        // Host-owned authenticated lookup; never take owner/class/click from args.
        const c = structuredClone(this.#textSafety.context(body, { server: s.id, generation: s.generation }));
        if (!this.running || !s.ready || s.draining || s.ws !== transport || this.routes.get(body) !== route) return null;
        // This check occurs inside the durable gate, before reserving any text.
        // Reentrant lookups may have consumed admission with another action.
        if (checkPacing && paced()) return null;
        if (c?.policy) c.policy.reply_chars = structuredClone(s.hello.limits.reply_chars);
        return c;
      };
      let admittedContext;
      const context = () => (admittedContext = readContext());
      const owner = context()?.owner;
      if (typeof owner !== 'string' || !owner.length || grounding && grounding.owner!==owner) return refuse('text_suppressed');
      if (this.#textBusy.has(owner)) return refuse('text_busy');
      this.#textBusy.add(owner);
      reservedOwner = owner;
      const gate = new OwnerTextGate(this.#textSafety.root, owner);
      let outcome;
      let action={kind:op,body,correlation_id:id,payload:args};
      if(grounding) {
        if(!grounding.live())return refuse('authority_revoked');
        grant=grantHostText(this.#textSafety.root,action,context());action=grant.action;
      }
      const checked = await gate.send(action, context, async action => {
        const ownerEpoch=grounding?.presenceEpoch??args.owner_presence_epoch;
        const stopEpoch=grounding?.stopEpoch??args.owner_stop_epoch;
        msg.params.args = {...action.payload,...(ownerEpoch===undefined?{}:{owner_presence_epoch:ownerEpoch}),...(stopEpoch===undefined?{}:{owner_stop_epoch:stopEpoch})};
        if (!validateMessage('to_adapter', msg).ok) throw new Error('invalid filtered frame');
        const admitted = JSON.stringify(admittedContext);
        outcome = await dispatch(() => JSON.stringify(readContext(false)) === admitted);
        // Only this writer can certify that final admission refused before any
        // send attempt. Do not retain a durable text reservation for that case.
        if (outcome.source === 'local' && !sendAttempted) return {
          kind: 'text.not_sent', body, correlation_id: action.correlation_id,
        };
        // After send custody begins, retain reservations on every uncertainty.
        if (outcome.source !== 'adapter') throw new Error('uncertain text delivery');
        return { kind: 'mc.result', body, correlation_id: action.correlation_id, payload: outcome.result };
      });
      return checked.sent || checked.rule === 'not-sent' ? outcome : refuse('text_suppressed');
    } catch {
      return refuse('text_safety_error');
    } finally {
      grant?.release();
      if (reservedOwner !== undefined) this.#textBusy.delete(reservedOwner);
    }

  }
}