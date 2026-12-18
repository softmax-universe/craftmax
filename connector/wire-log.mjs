// Files first; no shipping, replay, retention policy or authority to execute actions.
import { openSync, writeSync, fsyncSync, closeSync, fstatSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { validateLogRecord as validateRecord, schemas } from '../driver/src/schema.mjs';
export { validateRecord };

/** Preserve validated framing/owned IDs even when a synthetic bearer is tiny.
 * Global substring replacement must not rewrite schema keys or trace join IDs.
 */
export function redactCredentials(message, tokens, { preserveFraming = true } = {}) {
  const ordered = [...new Set(tokens)].sort((a, b) => b.length - a.length);
  // Helper IDs are causal scope, not free text. Refuse a credential-bearing ID
  // before writing any envelope rather than leaking it or silently changing scope.
  if (preserveFraming && typeof message?.params?.body === 'string' &&
      ordered.some(token => message.params.body.includes(token))) throw Error('credential in helper ID');
  const pattern = new RegExp(ordered.map(token => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const scrubString = value => ordered.length ? value.replace(pattern, '[REDACTED]') : value;
  const walk = (value, path = '') => {
    if (typeof value === 'string') {
      const framing = ['.jsonrpc', '.method', '.params.body', '.result.status', '.result.code'].includes(path);
      const ownedId = path === '.id' && /^(?:action|hello)-[0-9a-f-]{36}$/.test(value) && !ordered.includes(value);
      return preserveFraming && (framing || ownedId) ? value : scrubString(value);
    }
    if (Array.isArray(value)) return value.map(v => walk(v, path));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, v]) =>
      [preserveFraming && protocolKeys.has(key) && !opaquePath(path) ? key : scrubString(key), walk(v, `${path}.${key}`)]));
    // A peer may reflect a numeric/boolean/null bearer as its JSON primitive,
    // not just as text. Redact that representation before privacy projection.
    const representation = JSON.stringify(value);
    return ordered.some(token => representation?.includes(token)) ? '[REDACTED]' : value;
  };
  const safe = walk(message);
  if (safe?.method === 'hello' && safe.params && typeof safe.params === 'object') safe.params.token = '[REDACTED]';
  return safe;
}
const protocolKeys = new Set();
const opaquePath = path => /(?:^|\.)(?:quest_state|evidence)(?:\.|$)/.test(path);
function collectKeys(schema) {
  if (!schema || typeof schema !== 'object') return;
  for (const key of Object.keys(schema.properties ?? {})) protocolKeys.add(key);
  for (const value of Object.values(schema)) if (value && typeof value === 'object') collectKeys(value);
}
for (const schema of schemas.values()) collectKeys(schema);
const digest = value => ({ sha256: createHash('sha256').update(JSON.stringify(value)).digest('hex') });
// Unrestricted strings are never stored. These fields are protocol identifiers,
// enums and item/block IDs, not player-provided names or model content.
const identifiers = new Set(['jsonrpc', 'id', 'method', 'body', 'status', 'code', 'version',
  'item', 'block', 'expectedBlock', 'from', 'to', 'what', 'kind', 'data_class', 'op']);
// Identifier-shaped strings only survive in typed protocol positions. Arbitrary
// evidence objects cannot smuggle chat under an `id`/`code` key.
export function privatePayload(value, key = '', path = '') {
  if (typeof value === 'string') {
    const structural = identifiers.has(key) && (
      ['.jsonrpc', '.id', '.method', '.status', '.code', '.params.body', '.result.status', '.result.code'].includes(path) ||
      (path === '.params.args.what' && ['inventory', 'block', 'sight', 'entities'].includes(value)) ||
      (/^minecraft:[a-z0-9_/.]+$/.test(value) &&
       ['.params.args.item', '.params.args.block', '.params.args.expectedBlock'].includes(path)));
    return value === '' || structural || (key === 'note' && value === 'block rule refused') ? value : digest(value);
  }
  if (Array.isArray(value)) return value.map(v => privatePayload(v, key, path));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => {
    const safeKey = protocolKeys.has(k) && !opaquePath(path) ? k : `sha256_${digest(k).sha256}`;
    return [safeKey, privatePayload(v, k, `${path}.${k}`)];
  }));
  return value;
}

export class WireLog {
  #fd; #seq = 0; #failed = false; #contexts = new WeakSet(); #session = randomUUID();
  #health = new Map();
  #issued = new Set(); #credentials = new Set(); #connector; #recordEpisodes;
  bindConnector(connector) {
    if (this.#connector && this.#connector !== connector) throw Error('wire log already belongs to another Connector');
    this.#connector = connector;
  }
  addCredentials(tokens) {
    for (const token of tokens) {
      if (typeof token !== 'string' || !token.length) throw Error('invalid credential');
      this.#credentials.add(token);
    }
  }
  constructor(path, { recordEpisodes = false } = {}) {
    this.#recordEpisodes = recordEpisodes;
    // Exclusive new file per process. Never append with reset seq/session, follow
    // symlinks, truncate evidence, or inherit an existing permissive file.
    this.#fd = openSync(path, 'wx', 0o600);
    if (!fstatSync(this.#fd).isFile()) { this.close(); throw Error('regular wire log required'); }
  }
  #write(fields) {
    if (this.#failed || this.#fd === undefined) throw Error('wire log unavailable');
    const seq = this.#seq + 1;
    const health = this.#health.get(fields.server);
    const server_health = health?.generation === fields.generation ? health.sample : null;
    const row = { server_health, version: 1, session: this.#session, seq, logical_time: seq, at: Date.now(), ...fields };
    if (!validateRecord(row).ok) throw Error('invalid wire log record');
    const raw = Buffer.from(JSON.stringify(row) + '\n');
    if (raw.length > 1_048_576) throw Error('wire log record too large');
    try {
      for (let off = 0; off < raw.length;) {
        const n = writeSync(this.#fd, raw, off, raw.length - off);
        if (!n) throw Error('short wire log write');
        off += n;
      }
      fsyncSync(this.#fd);
    } catch { this.#failed = true; throw Error('wire log write failed'); }
    this.#seq = seq;
    const context = Object.freeze({ session: this.#session, seq, kind: row.kind,
      correlation_id: row.correlation_id, server: row.server, body: row.body, generation: row.generation,
      direction: row.direction, server_health: row.server_health, ...(this.#recordEpisodes ? { episode: row.episode } : {}),
      wire_id: row.kind === 'wire' ? row.payload.message.id ?? null : null });
    this.#contexts.add(context);
    return context;
  }
  check(context, { server, body, generation } = {}) {
    if (!this.#contexts.has(context) || (server !== undefined && server !== context.server) ||
        (body !== undefined && body !== context.body) || (generation !== undefined && generation !== context.generation)) {
      throw Error('foreign or stale trace context');
    }
    return context;
  }
  wire({ server, generation, direction, message, episode }, context) {
    const body = context?.body ?? message.params?.body ?? null;
    if ([...this.#credentials].some(token => server?.includes(token) || body?.includes(token))) throw Error('credential in envelope identity');
    if (direction === 'to_adapter' && message.method === 'hello') this.#health.delete(server);
    if (direction === 'to_runtime' && message.method === 'server.health') {
      const {tps, mspt, at} = message.params;
      const sample = {tps, mspt, at};
      const safe = redactCredentials(sample, [...this.#credentials], {preserveFraming:false});
      this.#health.set(server, {generation, sample: Object.values(safe).every(v => typeof v === 'number') ? Object.freeze(sample) : null});
    }
    const original = JSON.stringify(message);
    message = redactCredentials(message, [...this.#credentials]);
    const credentialRedacted = JSON.stringify(message) !== original;
    const issuedKey = JSON.stringify([server, generation, message.id]);
    // Shape is not proof of issuance. Retain completed IDs for duplicate receipt
    // lookup, but only in the endpoint/generation where a send was recorded.
    if (direction === 'to_runtime' && typeof message.id === 'string' &&
        !this.#issued.has(issuedKey)) {
      message = { ...message, id: `unmatched-${digest(message.id).sha256}` };
    }
    if (context) {
      this.check(context, { server, generation, body: message.params?.body });
      if (direction === 'to_runtime' && (context.kind !== 'wire' || context.direction !== 'to_adapter' || context.wire_id !== message.id)) throw Error('invalid receipt cause');
      if (direction === 'to_adapter' && context.kind === 'wire' && context.direction !== 'to_runtime') throw Error('invalid action cause');
    }
    const binding = this.#recordEpisodes ? { episode: context ? context.episode : this.#captureEpisode(episode) } : {};
    const written = this.#write({ source: 'connector', kind: 'wire', server, generation, ...binding,
      body: context?.body ?? message.params?.body ?? null, direction,
      correlation_id: context?.correlation_id ?? message.id ?? `event-${randomUUID()}`,
      payload: { message: privatePayload(message), cause_seq: context?.seq ?? null, credential_redacted: credentialRedacted } });
    if (direction === 'to_adapter') this.#issued.add(issuedKey);
    return written;
  }
  #captureEpisode(episode) {
    if (!episode || Object.values(episode).some(value => typeof value === 'string' &&
        [...this.#credentials].some(token => value.includes(token)))) return null;
    return Object.freeze({ ...episode });
  }
  decision(trigger, data) {
    this.check(trigger);
    if (trigger.kind !== 'wire' || trigger.direction !== 'to_runtime') throw Error('decision requires triggering received wire event');
    return this.#local('decision', 'mind', trigger, data);
  }
  modelCall(decision, data) {
    this.check(decision);
    if (decision.kind !== 'decision') throw Error('model call requires decision');
    return this.#local('model_call', 'model', decision, data);
  }
  #local(kind, source, cause, data) {
    if ([...this.#credentials].some(token => cause.server?.includes(token) || cause.body?.includes(token))) throw Error('credential in envelope identity');
    const binding = this.#recordEpisodes ? { episode: cause.episode } : {};
    return this.#write({ source, kind, server: cause.server, body: cause.body, ...binding,
      generation: cause.generation, direction: 'local', correlation_id: cause.correlation_id,
      payload: { cause_seq: cause.seq, data: digest(redactCredentials(data, [...this.#credentials], { preserveFraming: false })) } });
  }
  close() { if (this.#fd !== undefined) { closeSync(this.#fd); this.#fd = undefined; } }
}

export function validateSession(rows) {
  const sessions = new Map();
  for (const row of rows) {
    if (!validateRecord(row).ok) throw Error('invalid wire log record');
    if (row.kind === 'wire' && row.payload.message.params?.body !== undefined &&
        row.body !== row.payload.message.params.body) throw Error('wire helper identity mismatch');
    let prior = sessions.get(row.session);
    if (!prior) { prior = new Map(); sessions.set(row.session, prior); }
    if (row.seq !== prior.size + 1 || row.logical_time !== row.seq) throw Error('wire log sequence gap');
    const cause = row.payload.cause_seq;
    if (cause !== null) {
      const parent = prior.get(cause);
      if (!parent || parent.correlation_id !== row.correlation_id || parent.server !== row.server ||
          parent.generation !== row.generation || parent.body !== row.body ||
          parent.episode?.appId !== row.episode?.appId || parent.episode?.traceId !== row.episode?.traceId ||
          parent.episode?.otelTraceId !== row.episode?.otelTraceId) throw Error('invalid causal link');
      if (row.kind === 'decision' && (parent.kind !== 'wire' || parent.direction !== 'to_runtime')) throw Error('invalid decision cause');
      if (row.kind === 'model_call' && parent.kind !== 'decision') throw Error('invalid model cause');
      if (row.kind === 'wire' && row.direction === 'to_runtime' &&
          (parent.kind !== 'wire' || parent.direction !== 'to_adapter' ||
           parent.payload.message.id !== row.payload.message.id)) throw Error('invalid receipt cause');
      if (row.kind === 'wire' && row.direction === 'to_adapter' &&
          !(parent.kind === 'decision' || parent.kind === 'model_call' ||
            (parent.kind === 'wire' && parent.direction === 'to_runtime'))) throw Error('invalid action cause');
    }
    prior.set(row.seq, row);
  }
}

export function traceRecords(rows, id) {
  validateSession(rows);
  const actions = rows.filter(r => r.kind === 'wire' && r.direction === 'to_adapter' &&
    r.payload.message.id === id && r.payload.message.method !== 'hello');
  if (actions.length !== 1) throw Error('action id absent or ambiguous');
  const action = actions[0];
  const chain = rows.filter(r => r.session === action.session && r.correlation_id === action.correlation_id &&
    r.server === action.server && r.generation === action.generation);
  const bySeq = new Map(chain.map(r => [r.seq, r]));
  const selected = new Set(chain.filter(r => r.seq >= action.seq && r.kind === 'wire' && r.payload.message.id === id).map(r => r.seq));
  const decisionCutoffs = new Map();
  let cursor = action, dispatchSeq = action.seq;
  while (true) {
    // Each receipt-chain ancestor has its own dispatch boundary. A later call
    // on its reused decision cannot retroactively cause that ancestor action.
    if (cursor.kind === 'wire' && cursor.direction === 'to_adapter') dispatchSeq = cursor.seq;
    if (cursor.kind === 'decision') decisionCutoffs.set(cursor.seq, dispatchSeq);
    if (cursor.payload.cause_seq === null) break;
    const parent = bySeq.get(cursor.payload.cause_seq);
    if (!parent || selected.has(parent.seq)) break;
    selected.add(parent.seq); cursor = parent;
  }
  for (const row of chain) if (row.kind === 'model_call' &&
    row.seq < decisionCutoffs.get(row.payload.cause_seq)) selected.add(row.seq);
  // Completed pending entries are intentionally not retained by Connector. Later
  // observed duplicate receipts can therefore be root-correlated by wire ID;
  // never hide them simply because their correlation differs from the trigger.
  return rows.filter(r => r.session === action.session && (selected.has(r.seq) ||
    (r.kind === 'wire' && r.direction === 'to_runtime' && r.server === action.server &&
     r.generation === action.generation && r.payload.message.id === id && r.seq > action.seq)));
}

// Exact multiset comparison, never a subset or a forged receipt from audit data.
// Use only an isolated recorded window with no missing/uncertain receipts.
export function compareActions(rows, audit, { credentials } = {}) {
  if (!Array.isArray(credentials) || !credentials.length || credentials.some(token => typeof token !== 'string' || !token.length)) throw Error('wire/audit equality indeterminate: credentials required');
  if (!Array.isArray(audit) || audit.some(r => !r || typeof (r.id ?? r.action?.id) !== 'string' ||
      !r.result || typeof r.result !== 'object' || Array.isArray(r.result) || typeof r.result.status !== 'string')) throw Error('wire/audit action mismatch: malformed audit row');
  validateSession(rows);
  const outbound = rows.filter(r => r.kind === 'wire' && r.direction === 'to_adapter' && r.payload.message.method !== 'hello');
  const scope = r => JSON.stringify([r.session, r.server, r.generation, r.payload.message.id]);
  const helloScopes = new Set(rows.filter(r => r.kind === 'wire' && r.direction === 'to_adapter' && r.payload.message.method === 'hello').map(scope));
  const receipts = rows.filter(r => r.kind === 'wire' && r.direction === 'to_runtime' &&
    Object.hasOwn(r.payload.message, 'id') && !helloScopes.has(scope(r)));
  if (receipts.some(r => r.payload.credential_redacted)) throw Error('wire/audit equality indeterminate: credential-redacted receipt');
  const sentScopes = new Map();
  for (const row of outbound) {
    const key = scope(row);
    sentScopes.set(key, Math.min(sentScopes.get(key) ?? Infinity, row.seq));
  }
  if (receipts.some(r => !sentScopes.has(scope(r)))) throw Error('wire/audit action mismatch: foreign receipt');
  if (receipts.some(r => r.seq <= sentScopes.get(scope(r)))) throw Error('wire/audit action mismatch: receipt before dispatch');
  if (new Set(outbound.map(r => r.payload.message.id)).size !== outbound.length) throw Error('wire/audit action mismatch: ambiguous action ID');
  const receivedScopes = new Set();
  for (const receipt of receipts) {
    const key = scope(receipt);
    if (receivedScopes.has(key)) throw Error('wire/audit action mismatch: duplicate receipt');
    receivedScopes.add(key);
  }
  if (sentScopes.size !== receivedScopes.size) throw Error('wire/audit action mismatch: missing receipt');
  const expected = audit.map(r => {
    const scrubbed = redactCredentials({ result: r.result }, credentials).result;
    if (JSON.stringify(scrubbed) !== JSON.stringify(r.result)) throw Error('wire/audit equality indeterminate: credential-redacted result');
    return { id: r.id ?? r.action?.id, result: privatePayload(scrubbed) };
  });
  const actual = receipts.map(r => ({ id: r.payload.message.id, result: r.payload.message.result }));
  const canonical = v => JSON.stringify(v, function(k, x) {
    return x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x;
  });
  const same = (a, b) => canonical(a.map(canonical).sort()) === canonical(b.map(canonical).sort());
  if (!same(actual, expected) || !same(outbound.map(r => r.payload.message.id), expected.map(r => r.id))) throw Error('wire/audit action mismatch');
  return { actions: outbound.length, results: receipts.length, audit: expected.length };
}
