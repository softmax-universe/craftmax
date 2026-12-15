import { request as httpRequest } from 'node:http';
import { spawn } from 'node:child_process';

// Resident-daemon transport used by the active Flightdeck launcher. No process
// ownership: closing a UI connection must never stop or restart the daemon.
export class CogletDaemon {
  constructor(endpoint) {
    this.url = new URL(endpoint);
    if (this.url.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(this.url.hostname) ||
        this.url.username || this.url.password || this.url.pathname !== '/' || this.url.search || this.url.hash)
      throw Error('COGLET_DAEMON_URL must be a numeric loopback HTTP origin');
  }
  request(path, { method = 'GET', body, signal } = {}) {
    if (!['/health', '/api/stream', '/api/command'].includes(path)) throw Error('Unsupported daemon route');
    return new Promise((resolve, reject) => {
      const request = httpRequest(new URL(path, this.url), { method, signal, headers: body ? {
        'content-type': 'application/json', 'content-length': body.length
      } : {} }, resolve);
      request.on('error', reject);
      request.end(body);
    });
  }
}

import { fileURLToPath } from 'node:url';

export const COGLET_REVISION = '84c2d2ba505f7c8eca10aa333ea5fcf1a63ea28f';

export const COGLET_REQUEST_BYTES = 32768;
const requestLine = (command, id) => JSON.stringify({ ...command, id }) + '\n';

// Reserve the widest safe request ID so the check does not depend on transport state.
export const fitsCogletRequest = (command, maxBytes = COGLET_REQUEST_BYTES) =>
  Buffer.byteLength(requestLine(command, Number.MAX_SAFE_INTEGER)) <= Math.min(maxBytes, COGLET_REQUEST_BYTES);

// Trusted-local JSONL only. Never retry a command whose commit is uncertain.
export class CogletProcess {
  constructor({ bin, args = [], env, maxBytes = COGLET_REQUEST_BYTES, maxResponseBytes = maxBytes, timeoutMs = 5000, maxPending = 16, onFailure = () => {} }) {
    this.maxBytes = maxBytes;
    this.maxResponseBytes = maxResponseBytes;
    this.timeoutMs = timeoutMs;
    this.maxPending = maxPending;
    this.onFailure = onFailure;
    this.pending = new Map();
    this.nextId = 0;
    this.buffer = Buffer.alloc(0);
    this.closed = false;
    this.child = spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'], shell: false, ...(env ? {env} : {}) });
    this.exited = new Promise(resolve => this.child.once('close', resolve));
    this.child.stderr.resume();
    this.child.on('error', error => this.fail(error));
    this.child.on('exit', () => this.fail(new Error('coglet process exited; outstanding effects uncertain')));
    this.child.stdin.on('error', error => this.fail(error));
    this.child.stdout.on('data', chunk => this.receive(chunk));
  }

  fail(error) {
    if (this.shutdown(error)) this.onFailure(error);
  }

  shutdown(error) {
    if (this.closed) return;
    this.closed = true;
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.pending.clear();
    this.child.kill();
    return true;
  }

  receive(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    let end;
    while ((end = this.buffer.indexOf(10)) >= 0) {
      if (end + 1 > this.maxResponseBytes) return this.fail(new Error('oversized coglet response'));
      const line = this.buffer.subarray(0, end);
      this.buffer = this.buffer.subarray(end + 1);
      let reply;
      try { reply = JSON.parse(line.toString('utf8')); }
      catch { return this.fail(new Error('invalid coglet JSONL')); }
      if (!reply || typeof reply.ok !== 'boolean' || !this.pending.has(reply.id)) {
        return this.fail(new Error('unmatched coglet response'));
      }
      const { resolve, reject, timer } = this.pending.get(reply.id);
      clearTimeout(timer);
      this.pending.delete(reply.id);
      if (reply.ok) resolve(reply.result);
      else reject(new Error(typeof reply.error === 'string' ? reply.error : 'coglet command refused'));
    }
    if (this.buffer.length >= this.maxResponseBytes) this.fail(new Error('oversized coglet response'));
  }

  request(command, timeoutMs = this.timeoutMs) {
    if (this.closed) return Promise.reject(new Error('coglet process closed'));
    if (this.pending.size >= this.maxPending) return Promise.reject(new Error('coglet queue full'));
    const id = ++this.nextId;
    const line = requestLine(command, id);
    if (Buffer.byteLength(line) > this.maxBytes) return Promise.reject(new Error('oversized coglet request'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error('coglet deadline; effects uncertain')), timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(line);
    });
  }

  close() {
    this.shutdown(new Error('coglet process closed; effects uncertain'));
    return this.exited;
  }
}

const COWORLD_COLD_MS = 60000;
const digest = /^[0-9a-f]{64}$/;
const eventKinds = new Set(['user.request', 'world.observation', 'world.surprise']);

// Transport facade only. A committed guest action is not a body receipt. The
// caller must admit effects through fsf-body; no replay or implicit dispatch.
export class CogletHost {
  constructor({ stateRoot, bin = process.env.COGLET_BIN ?? fileURLToPath(new URL('../coglet-companion/target/release/craftmax-coglet-companion', import.meta.url)), args,
    onOutput = () => {}, traceLimit = 128, ...processOptions } = {}) {
    if (typeof stateRoot !== 'string' || !stateRoot || typeof onOutput !== 'function' ||
        !Number.isInteger(traceLimit) || traceLimit < 1 || traceLimit > 1024) throw Error('invalid native host configuration');
    this.processOptions = { ...processOptions, bin, args: args ?? [stateRoot] };
    this.process = new CogletProcess(this.processOptions);
    this.onOutput = onOutput;
    this.traceLimit = traceLimit;
    this.entries = [];
    this.ready = false;
  }
  async boot() {
    const result = await this.process.request({ op: 'boot' });
    if (result?.revision !== COGLET_REVISION || result.state !== 'ready') {
      this.close(); throw Error('native Coglet revision/readiness mismatch');
    }
    this.productBase = result.product_base;
    this.ready = true;
    return result;
  }
  async event(guest, event) {
    if (!this.ready) throw Error('native host not booted');
    // Serialize before awaiting: callers cannot mutate admitted request identity.
    const input = structuredClone(event);
    if (!['fast', 'slow', 'face', 'memory', 'coworld', 'product'].includes(guest) || !input || !Number.isSafeInteger(input.seq) || input.seq < 0 ||
        !Number.isSafeInteger(input.logical_time) || input.logical_time < 0 ||
        (guest === 'fast' && !eventKinds.has(input.kind) && !input.kind?.startsWith('slow.'))) throw Error('invalid native guest event');
    // One admitted event owns delivery until all outputs settle. Refuse rather
    // than queue another event across an uncertain external effect boundary.
    if (this.active) throw Error('native host busy');
    this.active = true;
    let result;
    try {
      // The first coworld step after open loads the full voxel/skill state and compiles the guest;
      // measured at >10s on a loaded runner. Later steps keep the normal deadline.
      const cold = guest === 'coworld' && !this.coworldWarm;
      result = await this.process.request({ op: 'event', guest, event: input }, cold ? Math.max(this.process.timeoutMs, COWORLD_COLD_MS) : undefined);
      if (guest === 'coworld') this.coworldWarm = true;
      if (!this.ready || this.process.closed) throw Error('native host closed during event');
      const journal = result?.committed?.journal;
      if (result?.revision !== COGLET_REVISION || result.guest !== guest || journal?.status !== 'committed' ||
          !digest.test(journal.record_hash) || !Array.isArray(journal.actions) || journal.actions.length > 128 ||
          journal.actions.some(a => typeof a?.capability !== 'string' || typeof a.id !== 'string' || !a.args || typeof a.args !== 'object')) {
        throw Error('invalid native committed effects');
      }
      const entry = { guest, kind: input.kind, seq: input.seq, correlation_id: input.correlation_id,
        record_hash: journal.record_hash, actions: journal.actions };
      const requests = journal.llm_requests ?? [];
      if (!Array.isArray(requests) || requests.length > 1 || requests.some(r =>
        r?.capability !== 'llm.complete' || !/^[0-9a-f]{32}$/.test(r.id) ||
        !/^[0-9a-f]{32}$/.test(r.correlation_id) || typeof r.model !== 'string' ||
        !r.input || typeof r.input !== 'object' || Array.isArray(r.input))) throw Error('invalid native model requests');
      entry.llm_requests = requests;
      this.entries.push(structuredClone(entry));
      if (this.entries.length > this.traceLimit) this.entries.shift();
      for (const action of journal.actions) {
        if (!this.ready || this.process.closed) throw Error('native host closed during output');
        // Connector/receiver delivery can be asynchronous. A rejected receipt
        // must fence remaining outputs rather than escape as an unhandled promise.
        await this.onOutput(structuredClone({ type: action.capability, guest, action, record_hash: journal.record_hash }));
      }
      for (const request of requests) {
        if (!this.ready || this.process.closed) throw Error('native host closed during model output');
        await this.onOutput(structuredClone({ type: 'llm.complete', guest, request, record_hash: journal.record_hash }));
      }
      if (!this.ready || this.process.closed) throw Error('native host closed during output');
      return result;
    } catch (error) {
      // The companion drops its owner on any event error; require a new explicit
      // host session. Never silently boot, retry, or infer uncommitted effects.
      this.close();
      throw new Error(`native ${guest} event ${input.kind} (seq ${input.seq}) refused: ${error.message}`, { cause: error });
    } finally {
      this.active = false;
    }
  }
  async gate(command) {
    if (!this.ready || this.active) throw Error('native gate unavailable');
    this.active = true;
    try { return await this.process.request(command, 60000); }
    finally { this.active = false; }
  }
  // Factory owns its DB/WAL coordinator, not the body. This API exposes only
  // its retained ticket record; queued/building never imply completed work.
  async command(ticket, command) {
    if (!this.ready) throw Error('native host not booted');
    if (!/^[0-9a-f]{32}$/.test(ticket) || !command || typeof command !== 'object' || Array.isArray(command)) {
      throw Error('invalid native Factory command');
    }
    const input = structuredClone(command);
    if (this.active) throw Error('native host busy');
    this.active = true;
    try {
      const record = await this.process.request({ op: 'command', ticket, command: input });
      if (!this.ready || this.process.closed) throw Error('native host closed during Factory command');
      if (!record || !/^coglet:[0-9a-f]{64}$/.test(record.owner) ||
          !['queued', 'building', 'gate_running', 'done', 'failed'].includes(record.state) ||
          !record.request || typeof record.request !== 'object' || Array.isArray(record.request) ||
          !Object.hasOwn(record, 'completion') || !Object.hasOwn(record, 'failure')) {
        throw Error('invalid native Factory record');
      }
      this.entries.push(structuredClone({ guest: 'factory', kind: 'factory.ticket', ticket, record }));
      if (this.entries.length > this.traceLimit) this.entries.shift();
      return structuredClone(record);
    } catch (error) {
      this.close();
      throw new Error(`native Factory command refused: ${error.message}`, { cause: error });
    } finally {
      this.active = false;
    }
  }
  // Generic Factory only emits model requests after a real guest commit. Provider
  // replies return through the same immutable inbox, never a JS synthesis shortcut.
  async submitCapability({ticket, request, targetProfile}, {modelPort, signal} = {}) {
    if (!this.ready || this.active) throw Error('native host unavailable');
    const { minecraftTarget } = await import('./factory-skills.mjs');
    if (JSON.stringify(targetProfile) !== JSON.stringify(minecraftTarget()))
      throw Error('Factory target differs from provisioned Minecraft profile');
    this.active = true;
    try {
      let result = await this.process.request({op:'capability',request,reply:false},60000);
      for (let pass = 0; pass < 3; pass++) {
        const slot = result?.slot;
        if (slot?.request?.ticket !== ticket) throw Error('Factory ticket mismatch');
        if (!Array.isArray(result.records) || result.records.some(r => r.status !== 'committed' || !digest.test(r.record_hash)))
          throw Error('Factory commit missing');
        if (slot.outcome?.status === 'proposed') {
          const fields = result.records.flatMap(r => r.logs ?? []).find(l => l.fields?.ticket === ticket)?.fields;
          if (!fields?.proposal_id) throw Error('Factory retained proposal identity missing');
          return {proposal_id:fields.proposal_id,patch:slot.outcome.patch};
        }
        if (slot.outcome?.status !== 'pending' || signal?.aborted) throw Error('Factory capability refused or cancelled');
        const pending = result.records.flatMap(r => r.llm_requests ?? []);
        const effect = pending.find(r => r.id === slot.request_id);
        if (!effect || effect.model !== 'minecraft-factory' || typeof effect.input?.prompt !== 'string')
          throw Error('Factory committed model request missing');
        const reply = await modelPort.dispatch({kind:'llm.complete',correlation_id:effect.id,
          payload:{purpose:'native-factory-skill',prompt:effect.input.prompt,schema:{type:'object'}}}, {signal});
        if (signal?.aborted) throw Error('Factory cancelled');
        if (reply?.kind !== 'llm.reply' || reply.correlation_id !== effect.id) throw Error('Factory provider reply mismatch');
        result = await this.process.request({op:'capability',reply:true,request:{request_id:effect.id,
          status:reply.payload?.error ? 'failed' : 'succeeded',
          ...(reply.payload?.error ? {error:{code:'provider_failure',message:'Factory provider failed'}} :
            {output:{text:JSON.stringify(reply.payload?.reply ?? null)}})}},60000);
      }
      throw Error('Factory model step bound exceeded');
    } catch (error) { this.close(); throw error; }
    finally { this.active = false; }
  }
  // Explicit operator reconciliation only, after an exact adapter Stop receipt.
  // A fresh process cannot publish any old outputs; the archived WAL is retained.
  async resetProduct(check = () => {}) {
    await this.close();
    check();
    this.process = new CogletProcess(this.processOptions);
    this.coworldWarm = false; // Module/replay cache belongs to the replaced process.
    try {
      await this.boot();
      check();
      const result = await this.process.request({ op: 'reset_product' });
      if (result?.revision !== COGLET_REVISION || result.state !== 'ready') throw Error('native product reset refused');
      this.entries.length = 0;
    } catch (error) { await this.close(); throw error; }
  }
  deliver(event) { return this.event('fast', event); }
  trace() { return structuredClone(this.entries); }
  close() { this.ready = false; return this.process.close(); }
}