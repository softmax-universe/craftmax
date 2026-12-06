import data from './rules.json' with {type:'json'};

const freeze = value => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};
// Policy is reviewed repository data, never model/world supplied configuration.
export const rules = freeze(data);
const patterns = rules.rules.map(r => ({...r, test:new RegExp(r.pattern,'iu')}));
const adultPatterns = rules.adultModerationRules.map(r => ({...r, test:new RegExp(r.pattern,'iu')}));
const approved = new Set([...Object.values(rules.templates), ...rules.approved,...(rules.productApproved??[])]);
const approvedPatterns = [...rules.approvedPatterns,...(rules.productPatterns??[])].map(p => new RegExp(p,'u'));
const normalized = text => text.normalize('NFKC').toLocaleLowerCase('en-US');
const stripControls = text => text.replace(/[\r\n\u2028\u2029\p{Cc}\p{Cf}]/gu,'');
const canonical = text => normalized(text).trim().replace(/\s+/gu,' ');
const reserved = new Set([...approved].map(canonical));
const reservedPatterns = [...rules.approvedPatterns,...(rules.productPatterns??[])].map(p => new RegExp(p,'iu'));
const answerCanonical = new Set(rules.answerApproved.map(canonical));

// Only authenticated host policy (or reviewed repository defaults) selects a mode.
// A server-wide adult mode must never relax the minor vocabulary.
export function policyMode(policy) {
  const mode = Object.hasOwn(policy ?? {},'mode') ? policy.mode : rules.mode;
  if (!['strict-allowlist','blocklist-moderation'].includes(mode)) return null;
  return policy?.data_class === 'minor' ? 'strict-allowlist' : mode;
}

/** Pure line gate. No truncation, model compliance, I/O, counters or mutable state.
 * The caller owns authenticated context and the persisted per-owner drop ledger.
 * Strict mode uses a closed vocabulary; adult blocklist mode is not a semantic
 * safety classifier and still requires server moderation. No banned retries.
 */
export function filterLine(text, policy, banned = [], purpose = 'template') {
  const limit = policy?.reply_chars?.[policy?.data_class];
  const mode = policyMode(policy);
  if (!['minor','adult'].includes(policy?.data_class) || !Number.isSafeInteger(limit) || limit <= 0
    || !mode
    || !['template','answer','menu-title','menu-label','villager'].includes(purpose)
    || !Array.isArray(banned) || banned.some(v => typeof v !== 'string')) {
    return {text:null, decision:'suppress', rule:'context'};
  }
  const moderate = mode === 'blocklist-moderation';
  const key = value => normalized(moderate ? stripControls(value) : value);
  const dropped = value => banned.some(old => key(old) === key(value));
  // Remove controls before diagnostics, so embedded controls cannot split a URL
  // or blocked word. Check the original size too; never truncate oversized prose.
  const original = text;
  if (moderate && typeof text === 'string') text = stripControls(text);
  function reason(value) {
    if (typeof value !== 'string' || !value.trim().length) return 'shape';
    if (dropped(value)) return 'repeat';
    if (value.length > limit) return 'length';
    const norm = moderate ? normalized(value).replace(/\s+/gu,' ') : normalized(value);
    for (const r of patterns) if (r.classes.includes(policy.data_class) && r.test.test(norm)) return r.id;
    if (moderate) {
      // Exact reviewed receipt-backed forms contain ratios, not contacts.
      // Only trusted template producers get this exception to adult heuristics.
      if (purpose === 'template' && (approved.has(value) || approvedPatterns.some(p => p.test(value)))) return null;
      for (const r of adultPatterns) if (r.test.test(norm)) return r.id;
      // Free prose does not grant model/role output the receipt-backed template
      // vocabulary. Exact completion/count forms still require trusted purpose.
      const form = canonical(value);
      if (purpose !== 'template' && !answerCanonical.has(form)
        && (reserved.has(form) || reservedPatterns.some(p => p.test(form)))) return 'game-only';
      return null;
    }
    const vocabulary = purpose === 'menu-title' ? rules.surfaces.menuTitles
      : purpose === 'menu-label' ? Object.values(rules.surfaces.menuLabels).flat()
      : purpose === 'villager' ? rules.surfaces.villager : null;
    if (vocabulary) {
      if (!vocabulary.includes(value)) return 'game-only';
    } else if (purpose === 'answer') {
      if (!rules.answerApproved.includes(value)) return 'game-only';
    } else if (!approved.has(value) && !approvedPatterns.some(p => p.test(value))) return 'game-only';
    return null;
  }
  const rule = moderate && typeof original === 'string' && original.length > limit
    ? (dropped(original) ? 'repeat' : 'length') : reason(text);
  if (!rule) return {text, decision:'allow', rule:'allowed'};
  // A replacement menu label could misrepresent the selected job. Suppress the
  // complete menu instead; no field-level rewriting or item removal.
  const fallback = purpose === 'villager' ? rules.surfaces.villagerFallback : rules.fallback;
  if (purpose.startsWith('menu-') || rule === 'repeat' || reason(fallback)) return {text:null, decision:'suppress', rule};
  return {text:fallback, decision:'replace', rule};
}