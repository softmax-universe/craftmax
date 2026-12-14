// Fail closed before schema validation, callbacks or diagnostic formatting.
import { TextDecoder } from 'node:util';
import { validateMessage } from '../driver/src/schema.mjs';

export function decodeFrame(data, binary = false, op) {
  // Only configured area receipts need the larger bounded envelope. Resolve the
  // pending op after bounded parsing; unrelated messages keep the original cap.
  const message = parseFrame(data, binary, AREA_RECEIPT_LIMITS);
  const operation = typeof op === 'function' ? op(message) : op;
  if (!AREA_OPS.has(operation) || !message.result) parseFrame(data, binary);
  if (!validateMessage('to_runtime', message, { op: operation }).ok) throw Error('invalid wire message');
  return message;
}
export const WIRE_LIMITS = Object.freeze({ bytes: 65_536, depth: 32, string: 16_384, nodes: 8192 });
const AREA_OPS = new Set(['mc.clear_area', 'mc.fill_area', 'mc.blueprint', 'mc.collect']);
export const AREA_RECEIPT_LIMITS = Object.freeze({ ...WIRE_LIMITS, bytes: 1_048_576, nodes: 32_768 });
const utf8 = new TextDecoder('utf-8', { fatal: true });
export function parseFrame(data, binary = false, limits = WIRE_LIMITS) {
  if (binary || data.length > limits.bytes) throw Error('wire frame limit');
  const text = utf8.decode(data);
  let depth = 0, quoted = false, escaped = false;
  for (const c of text) {
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '[' || c === '{') {
      if (++depth > limits.depth) throw Error('wire depth limit');
    } else if (c === ']' || c === '}') depth--;
  }
  const value = JSON.parse(text);
  const stack = [value];
  let nodes = 0;
  while (stack.length) {
    const v = stack.pop();
    if (++nodes > limits.nodes) throw Error('wire node limit');
    if (typeof v === 'string' && v.length > limits.string) throw Error('wire string limit');
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) {
      if (k.length > limits.string) throw Error('wire key limit');
      stack.push(x);
    }
  }
  return value;
}

// One pass, longest first: replacement text must not be processed as a token.
export function redactor(tokens) {
  const pattern = new RegExp([...new Set(tokens)].sort((a, b) => b.length - a.length)
    .map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  const scrub = v => {
    if (typeof v === 'string') {
      const replaced = v.replace(pattern, '[REDACTED]');
      // Replacement next to retained text can itself reconstruct a bearer.
      return tokens.some(token => replaced.includes(token)) ? '' : replaced;
    }
    if (Array.isArray(v)) return v.map(scrub);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [scrub(k), scrub(x)]));
    // JSON primitives can reflect digit-only or literal-looking credentials too.
    const encoded = JSON.stringify(v);
    return encoded && tokens.some(token => encoded.includes(token)) ? '[REDACTED]' : v;
  };
  return value => {
    const safe = scrub(value);
    // Escaping and structural JSON bytes are a second representation boundary.
    // Never deliver a record if serialization could reintroduce a credential.
    const encoded = JSON.stringify(safe);
    if (encoded && tokens.some(token => encoded.includes(token))) throw Error('unsafe diagnostic encoding');
    return safe;
  };
}

export class IngressBudget {
  constructor(rate, burst, now = () => performance.now()) {
    this.rate = rate; this.burst = burst; this.credit = burst; this.now = now; this.at = now();
  }
  accept() {
    const at = this.now();
    this.credit = Math.min(this.burst, this.credit + Math.max(0, at - this.at) * this.rate / 1000);
    this.at = at;
    if (this.credit < 1) return false;
    this.credit--;
    return true;
  }
}
