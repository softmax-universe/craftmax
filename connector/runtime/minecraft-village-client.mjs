// One shared product connection for all body-scoped native adapters. Do not
// open one adapter connection per helper: Paper replaces an existing connection.
import { Connector } from '../../driver/src/client.mjs';
import { grantHostVillageText } from '../../minds/reply-filter/provenance.js';

export class MinecraftVillageClient {
  #contexts = new Map(); #current; #contextFor; #now; #root;
  constructor({ endpoint, root, current, contextFor, now }) {
    if (typeof root !== 'string' || typeof current !== 'function' || typeof contextFor !== 'function' || typeof now !== 'function') throw Error('trusted village context required');
    this.#root = root; this.#current = current; this.#contextFor = contextFor; this.#now = now;
    this.client = new Connector({ ...endpoint, pace: true, textSafety: { root, context: body => {
      const entry = this.#contexts.get(body);
      return entry && entry.current() ? entry.context : null;
    } } });
  }
  connect() { return this.client.connect(); }
  close() { this.#contexts.clear(); this.client.close(); }
  async act(op, body, args, options) {
    const response = await this.client.act(op, body, args, { ...options,
      admit: () => this.#current(body) && (!options?.admit || options.admit()) });
    if (response.error) throw Error('adapter RPC error');
    return { source: 'adapter', result: response.result };
  }
  // Only finite reviewed village dialogue receives host provenance. Unreviewed
  // model prose still fails closed; catalog validation is NOT text authority.
  speak = async ({ op, body, args, request, deadline_s }) => {
    if (this.#contexts.has(body)) throw Error('speech already in flight');
    // Each independent native process may have its own monotonic epoch. The
    // trusted parent selects the calibrated clock by this original body-bound
    // request; older zero-argument clocks remain valid on a shared epoch.
    const live = () => this.#current(body) && this.#now(request) < request.deadline;
    if (!live()) throw Error('speech authority expired');
    const context = structuredClone(this.#contextFor(body, request));
    // Host must derive presence/class/click from authenticated observations.
    // No request payload can supply these grant fields.
    if (!context || context.villager !== body) throw Error('missing village authority');
    const expected = JSON.stringify(context);
    const current = () => live() && JSON.stringify(this.#contextFor(body, request)) === expected;
    const entry = { context, current };
    this.#contexts.set(body, entry);
    let grant;
    try {
      grant = grantHostVillageText(this.#root, { kind: op, body, payload: args }, context);
      const response = await this.client.act(op, body, args, { id: grant.action.correlation_id, deadline_s, admit: current });
      if (response.error) throw Error('adapter speech RPC error');
      return { source: 'adapter', result: response.result };
    } finally {
      grant?.release();
      if (this.#contexts.get(body) === entry) this.#contexts.delete(body);
    }
  };
}
