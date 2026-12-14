// Evidence vs Policy isolation (#303 minds slice).
// Player chat, sign text, book pages and custom item names are untrusted
// `Evidence`. Anything derived from Evidence stays Evidence (Biba-style
// min-authority inheritance), so it can never fill a Policy field used for
// village-director / claim / kit decisions. Policy values are host-supplied
// plain primitives; an object that carries the evidence tag is never Policy.
import {randomUUID} from 'node:crypto';

export const EVIDENCE = 'evidence';
export const evidenceSources = Object.freeze(['chat', 'sign', 'book', 'item_name', 'world', 'derived']);

export function tagEvidence(source, value, from = []) {
  if (!evidenceSources.includes(source)) throw TypeError('unknown evidence source');
  return Object.freeze({authority: EVIDENCE, source, value, from: Object.freeze([...from])});
}
export const isEvidence = v => v !== null && typeof v === 'object' && v.authority === EVIDENCE;

// Deep scan: a tag anywhere inside a structure taints the whole structure.
export function containsEvidence(v, depth = 0) {
  if (isEvidence(v)) return true;
  if (v === null || typeof v !== 'object') return false;
  if (depth >= 8) return true; // too deep to audit: fail closed
  return Object.values(v).some(x => containsEvidence(x, depth + 1));
}

// Min-authority inheritance: any Evidence input makes the output Evidence.
export function derive(inputs, value) {
  const tainted = inputs.filter(v => containsEvidence(v));
  if (!tainted.length) return value;
  return tagEvidence('derived', value, tainted.map(t => (isEvidence(t) ? t.source : 'derived')));
}

// A Policy field must be a plain host primitive. Evidence (or any structure
// containing it) is refused rather than unwrapped.
export const isPolicyPrimitive = v => ['string', 'number', 'boolean'].includes(typeof v);

/** Out-of-band revocation ledger. Lives OUTSIDE director checkpoints: restoring
 * a checkpoint can only bring back stamps; validity is decided here, so a revoked
 * permission is never resurrected and a forged stamp is never valid.
 */
export class AuthorityLedger {
  #generation = 0;
  #issuer = randomUUID();
  #live = new Map(); // key -> Map<generation, host binding>
  get generation() { return this.#generation; }
  issue(key, binding = null) {
    const generation = ++this.#generation;
    if (!this.#live.has(key)) this.#live.set(key, new Map());
    this.#live.get(key).set(generation, JSON.stringify(binding));
    return Object.freeze({key, generation, issuer: this.#issuer});
  }
  revoke(key) { this.#generation++; this.#live.delete(key); }
  valid(stamp, binding) {
    return typeof stamp?.key === 'string' && stamp.issuer === this.#issuer && Number.isSafeInteger(stamp.generation)
      && this.#live.get(stamp.key)?.has(stamp.generation) === true
      && (binding === undefined || this.#live.get(stamp.key).get(stamp.generation) === JSON.stringify(binding));
  }
}
