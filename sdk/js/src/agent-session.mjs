// @ts-check
// Shared, bounded observation session for coding-agent tools and examples.
import { Connector, endpointConfig } from './client.mjs';
import {randomUUID} from 'node:crypto';

export class AgentSession {
  /** @param {Connector} [connector] */
  constructor(connector = new Connector({...endpointConfig(), pace:true}), capacity = 1000) {
    this.connector = connector;
    this.capacity = capacity;
    this.helpers = new Map();
    this.history = [];
    this.cursor = 0;
    this.listeners = new Set();
    this.closed = false;
    this.fault = null;
  }
  /** Synchronous host observation hook, before inbox removal. */
  ingest(message) {}
  async connect() {
    try {
      await this.connector.connect();
      this.pump = this.#pump();
      return this;
    } catch (error) { this.close(); throw error; }
  }
  async #pump() {
    try {
      while (!this.closed) {
        const message = await this.connector.next(m => {
          if(typeof m.method!=='string')return false;
          // Ingest before next removes/resolves, not in a later pump microtask.
          this.ingest(m);return true;
        }, { timeoutMs: 2 ** 31 - 1 });
        this.observe(message);
      }
    } catch (error) {
      if (!this.closed) { this.fault = error; this.close(); }
    }
  }
  observe(message) {
    const { method, params } = message;
    if (method === 'body.appeared') this.helpers.set(params.body, { body: params.body, ...params.data, state: null });
    // A departed body is on another server; body.appeared restores it if it returns.
    if (method === 'body.gone' || method === 'body.departed') this.helpers.delete(params.body);
    if (method === 'mc.state' && this.helpers.has(params.body)) this.helpers.get(params.body).state = params.data;
    this.history.push({ cursor: ++this.cursor, ...message });
    if (this.history.length > this.capacity) this.history.shift();
    for (const notify of this.listeners) notify();
  }
  check() {
    if (this.fault) throw this.fault;
    if (this.closed) throw new Error('adapter session closed');
  }
  /** @param {string} [id]
   * @returns {string}
   */
  body(id) {
    this.check();
    if (id !== undefined) return id; // Unknown/killed IDs still go to the adapter for its normal refusal.
    if (this.helpers.size !== 1) throw new Error('body is required unless exactly one helper is available');
    return this.helpers.keys().next().value;
  }
  /**
   * @template {keyof import('./protocol.d.ts').OpArgsMap} K
   * @param {K} op
   * @param {string | undefined} body
   * @param {import('./protocol.d.ts').OpArgsMap[K]} args
   * @param {{admit?: () => boolean}} [admission] Host-only final-write guard, never wire data.
   * @returns {Promise<import('./protocol.d.ts').OpResponse<K>>}
   */
  async request(op, body, args, deadline_s = 10, admission = {}) {
    const response = await this.connector.act(op, this.body(body), args,
      {deadline_s, id:`session-act-${randomUUID()}`, ...(admission.admit ? {admit: admission.admit} : {})});
    this.connector.ops.delete(response.id);
    if (response.error) throw new Error(`adapter protocol error: ${response.error.message}`);
    return response;
  }

  /**
   * @template {keyof import('./protocol.d.ts').OpArgsMap} K
   * @param {K} op
   * @param {string | undefined} body
   * @param {import('./protocol.d.ts').OpArgsMap[K]} args
   * @param {{admit?: () => boolean}} [admission]
   * @returns {Promise<import('./protocol.d.ts').OpResult<K>>}
   */
  async act(op, body, args, deadline_s = 10, admission = {}) {
    return (await this.request(op,body,args,deadline_s,admission)).result;
  }
  /**
   * @template {keyof import('./protocol.d.ts').EventDataMap} [K=keyof import('./protocol.d.ts').EventDataMap]
   * @param {{cursor?: number, op?: K, wait_s?: number}} options
   * @returns {Promise<{events: Array<import('./protocol.d.ts').WireEvent<K> & {cursor: number}>, cursor: number, truncated: boolean}>}
   */
  async events({ cursor = 0, op, wait_s = 0 } = {}) {
    this.check();
    const read = () => {
      const oldest = this.history[0]?.cursor ?? this.cursor + 1;
      return { events: this.history.filter(e => e.cursor > cursor && (!op || e.method === op)),
        cursor: this.cursor, truncated: cursor < oldest - 1 };
    };
    if (read().events.length || wait_s === 0) return read();
    await new Promise(/** @param {(value?: void) => void} resolve */ (resolve, reject) => {
      const finish = error => {
        clearTimeout(timer); this.listeners.delete(notify);
        if (error) reject(error); else resolve();
      };
      const notify = () => {
        try { this.check(); if (read().events.length) finish(); }
        catch (error) { finish(error); }
      };
      const timer = setTimeout(finish, wait_s * 1000);
      this.listeners.add(notify);
      notify();
    });
    return read();
  }
  close() {
    this.closed = true;
    // Cleanup must reach every waiter even when a diagnostic callback throws.
    const attempt=fn=>{try{fn();}catch(error){this.fault??=error;}};
    attempt(()=>this.connector.close());
    for (const notify of [...this.listeners]) attempt(notify);
  }
}