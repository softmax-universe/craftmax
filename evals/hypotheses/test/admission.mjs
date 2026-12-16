// Test-local host admission, NOT a production attestation API or planner.
// Only this fixture's correlated query responses may reach the advisory ledger.
import {performance} from 'node:perf_hooks';

export class FixtureAdmission {
  #issued = new WeakMap();
  #used = new Set();
  #revision = 0;
  #stopped = false;
  constructor(ledger, scope, {clock = () => performance.now(), maxAgeMs = 5000} = {}) {
    this.ledger = ledger;
    this.scope = Object.freeze({...scope});
    this.clock = clock;
    this.maxAgeMs = maxAgeMs;
  }
  authorized(scope) {
    return !this.#stopped && scope?.claimed === true &&
      ['ownerId','worldId','body'].every(k => scope[k] === this.scope[k]);
  }
  require(scope) {
    if (!this.authorized(scope)) throw Error('fixture admission denied');
  }
  changed() { this.#revision++; }
  stop() { this.#stopped = true; this.changed(); }
  // Called ONLY after awaiting this host's exact mc.query request. No receipt
  // metadata, raw world prose or beliefs provide scope/claim/Stop authority.
  issued(response, {requestId, episode, coordinate}, scope) {
    this.require(scope);
    if (response?.id !== requestId || response.result?.status !== 'done' ||
        response.result.code !== 'queried' || response.result.evidence?.what !== 'clear_path' ||
        typeof response.result.evidence.clear !== 'boolean') throw Error('unusable observation');
    const record = {requestId,episode,coordinate:{...coordinate},clear:response.result.evidence.clear,
      revision:this.#revision,at:this.clock()};
    this.#issued.set(response, record);
    return response;
  }
  observe(id, response, expectedClear, scope) {
    this.require(scope);
    const e = this.#issued.get(response);
    if (!e || e.revision !== this.#revision || this.clock()-e.at > this.maxAgeMs ||
        this.clock() < e.at || this.#used.has(e.requestId)) return false;
    // Consume once even when the ledger rejects dependent support or retirement.
    this.#used.add(e.requestId);
    return this.ledger.observe(id, {id:e.requestId,episode:e.episode,coordinate:e.coordinate},
      {counterexample:e.clear !== expectedClear});
  }
}

export function disposableConsent(env) {
  if (env.CRAFTMAX_HYPOTHESES_PAPER !== '1' || env.CRAFTMAX_HYPOTHESES_DISPOSABLE !== 'YES_RESET_PLOT') {
    throw Error('explicit disposable Paper consent required (YES_RESET_PLOT)');
  }
  if (env.CRAFTMAX_CONFIG) throw Error('custom fixture config is not allowed');
  if (env.MC_HOST !== '127.0.0.1' || !env.CRAFTMAX_STATE || !env.ADAPTER_TOKEN_FILE ||
      !env.RCON_PASSWORD || !env.MC_PORT || !env.RCON_PORT || !env.ADAPTER_PORT) {
    throw Error('explicit loopback disposable server env required');
  }
}
