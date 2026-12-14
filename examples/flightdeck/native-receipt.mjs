import { fitsCogletRequest } from './coglet-host.mjs';

// Atomically persist the sample with the receipt only when no ordered flush
// barrier is pending and the combined JSONL fits. Large samples retain the
// original two-step path, never truncate or discard receipt evidence.
export function receiptPayload(product, action_id, outcome_json, correlation_id) {
  const payload = { action_id, outcome_json };
  if (product.pendingSurprises.length || product.steeringFlush || product.steering?.length || product.observation === undefined) return payload;
  const combined = { ...payload, observation_wire_json: product.observation };
  const seq = Number.MAX_SAFE_INTEGER;
  const event = { source: 'surface:' + 'f'.repeat(64), kind: 'body.receipt', payload: combined, correlation_id, seq, logical_time: seq };
  return fitsCogletRequest({ op: 'event', guest: 'product', event }, product.maxRequestBytes) ? combined : payload;
}

const receiptBytes = 8192; // Matches the guest's outcome_json limit.
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
const fits = value => Buffer.byteLength(JSON.stringify(value)) <= receiptBytes;

// The original receipt stays with the action trace. Keep exact fence fields
// and project evidence as whole values or prefixes of whole samples.
export function guestReceipt(outcome) {
  const raw = JSON.stringify(outcome);
  if (Buffer.byteLength(raw) <= receiptBytes) return raw;

  const result = {};
  const projected = isObject(outcome.result) ? { result, truncated: true } : { truncated: true };
  function keep(target, key, value) {
    if (value === undefined) return;
    target[key] = value;
    if (!fits(projected)) delete target[key];
  }

  keep(projected, 'source', outcome.source);
  if (projected.result) {
    keep(result, 'status', outcome.result.status);
    keep(result, 'code', outcome.result.code);
    keep(projected, 'id', outcome.id);
    if (isObject(outcome.result.evidence)) {
      const evidence = result.evidence = Object.create(null);
      if (fits(projected)) {
        const entries = Object.entries(outcome.result.evidence);
        for (const [key, value] of entries) {
          if (!Array.isArray(value)) keep(evidence, key, value);
        }
        for (const [key, value] of entries) {
          if (!Array.isArray(value)) continue;
          let lo = 0, hi = value.length;
          while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            evidence[key] = value.slice(0, mid);
            if (fits(projected)) lo = mid;
            else hi = mid - 1;
          }
          delete evidence[key];
          // Omit an entirely dropped sample list so it cannot look empty.
          if (lo || !value.length) keep(evidence, key, value.slice(0, lo));
        }
      } else delete result.evidence;
    }
    keep(result, 'note', outcome.result.note);
  }
  return JSON.stringify(projected);
}
