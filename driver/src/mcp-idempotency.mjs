// @ts-check
// Process-local stdio replay fence. No JSON-RPC-id fallback or reconnect replay.
import { createHash } from 'node:crypto';

const canonical = value => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort()
    .map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
};
const failure = text => ({ isError: true, content: [{ type: 'text', text }] });

export class McpIdempotency {
  #entries = new Map();
  constructor({ capacity = 256, retentionMs = 300_000, maxResultBytes = 65_536,
    now = () => performance.now() } = {}) {
    if (!Number.isSafeInteger(capacity) || capacity < 1 || !Number.isFinite(retentionMs) || retentionMs < 0
      || !Number.isSafeInteger(maxResultBytes) || maxResultBytes < 1) throw Error('invalid operation cache limits');
    this.capacity = capacity; this.retentionMs = retentionMs;
    this.maxResultBytes = maxResultBytes; this.now = now;
  }
  run(id, binding, generation, execute) {
    if (typeof id !== 'string' || !id.length || Buffer.byteLength(id) > 256)
      return Promise.resolve(failure('invalid operation_id: expected 1..256 UTF-8 bytes'));
    // Only confirmed results expire; pending and uncertain effects stay pinned.
    const now = this.now();
    for (const [key, entry] of this.#entries)
      if (entry.expires !== null && entry.expires <= now) this.#entries.delete(key);
    const digest = createHash('sha256').update(canonical(binding)).digest('hex');
    const existing = this.#entries.get(id);
    if (existing) {
      if (existing.digest !== digest || existing.generation !== generation)
        return Promise.resolve(failure('operation_conflict'));
      return existing.promise;
    }
    if (this.#entries.size >= this.capacity) return Promise.resolve(failure('operation_capacity'));
    const entry = { digest, generation, expires: null, promise: null };
    // Reserve synchronously before invoking any effect, including reentrant calls.
    this.#entries.set(id, entry);
    entry.promise = Promise.resolve().then(execute).then(result => {
      if (Buffer.byteLength(JSON.stringify(result)) > this.maxResultBytes)
        return failure('operation_uncertain: result exceeds retention limit; do not retry');
      entry.expires = this.now() + this.retentionMs;
      return result;
    }).catch(() => failure('operation_uncertain: effect outcome unavailable; do not retry'));
    return entry.promise;
  }
}
