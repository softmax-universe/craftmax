// L9-style grounding check: grounded | ambiguous | missing. Only `grounded`
// may act or speak; ambiguous/missing never guess and never mutate the world.
import {containsEvidence, isPolicyPrimitive} from './evidence.js';
import {dialogue} from './dialogue.js';

export const GROUNDING = Object.freeze({grounded: 'grounded', ambiguous: 'ambiguous', missing: 'missing'});
const out = (status, reason, extra = {}) => ({status, reason, ...extra});

// Resolve one Policy field. Evidence never counts as a supplied Policy value.
function field(value) {
  if (value === undefined || value === null || value === '') return out(GROUNDING.missing, 'absent');
  if (containsEvidence(value)) return out(GROUNDING.missing, 'evidence_not_policy');
  if (Array.isArray(value)) return value.length === 1 && isPolicyPrimitive(value[0]) ? {value: value[0]}
    : out(value.length ? GROUNDING.ambiguous : GROUNDING.missing, 'candidates');
  if (!isPolicyPrimitive(value)) return out(GROUNDING.ambiguous, 'not_primitive');
  return {value};
}

/** Ground a director move intent {villager, landmark} against the host roster. */
export function groundMove(intent, {villagers, landmarks}) {
  if (containsEvidence(intent)) return out(GROUNDING.missing, 'evidence_not_policy');
  const v = field(intent?.villager);
  if (v.status) return v;
  const l = field(intent?.landmark);
  if (l.status) return l;
  const matches = villagers.filter(x => x.id === v.value || x.name === v.value);
  if (matches.length > 1) return out(GROUNDING.ambiguous, 'villager_matches_many');
  if (!matches.length) return out(GROUNDING.missing, 'unknown_villager');
  if (!Object.hasOwn(landmarks, l.value)) return out(GROUNDING.missing, 'unknown_landmark');
  return out(GROUNDING.grounded, 'ok', {villager: matches[0], landmark: l.value});
}

/** Ground a model-chosen dialogue line ID. */
export function groundLine(key) {
  if (key === undefined || key === null || key === '') return out(GROUNDING.missing, 'absent');
  if (typeof key !== 'string' || !Object.hasOwn(dialogue, key)) return out(GROUNDING.ambiguous, 'off_menu');
  return out(GROUNDING.grounded, 'ok', {key});
}
