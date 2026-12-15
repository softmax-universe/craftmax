import { conciergeFace } from './concierge-face.mjs';

// Reserve the acknowledgement before handing off, not after Paper delivers it.
// Slow must not emit a competing preamble while Face's bounded delivery is pending.
export function startConciergeFace({ decision, forwarded, ...options }) {
  if (!decision.face_reply) return;
  forwarded.concierge_reply = decision.face_reply;
  void conciergeFace(options);
}

// Narrow opt-in, never an intent parser: qualified/multi-step text stays with Slow.
// Fast must also route it as work (not ask for clarification or perform a lookup).
export function conciergeReflex(text, decision) {
  if (!decision.route_slow || decision.load_context) return undefined;
  const command = text.trim().toLowerCase().replace(/[.!]$/, '');
  if (decision.route_slow.mode === 'cancel') return command === 'stop' ? 'stop' : undefined;
  if (!['start', 'steer'].includes(decision.route_slow.mode)) return undefined;
  return ({ 'follow me': 'follow', 'come here': 'come' })[command];
}

// The native guest still owns the turn, skill validation, lease and receipts.
// Only replace the two trivial planner completions, not the action/goal machinery.
export function reflexPlanner(reflex, dispatch) {
  let first = true, delegated = false;
  return async (message, options) => {
    if (delegated || message.payload?.purpose !== 'native-minecraft-plan') return dispatch(message, options);
    if (first) {
      first = false;
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: {
        goal_title: reflex === 'follow' ? 'Follow the owner' : 'Come to the owner', reply: null,
        action: { skill: reflex === 'follow' ? 'follow_owner' : reflex, args_json: JSON.stringify(reflex === 'follow' ? { dist: 3 } : {}) },
        disposition: 'needs_help',
      } } };
    }
    let prompt;
    try { prompt = JSON.parse(message.payload.prompt); } catch { /* Custom hosts retain normal planning. */ }
    const last = prompt?.adapter_receipts_json?.at(-1);
    let receipt;
    try { receipt = typeof last === 'string' ? JSON.parse(last) : last; } catch { /* Unknown receipt needs Slow. */ }
    const outcome = receipt?.outcome ?? receipt;
    if (outcome?.source === 'adapter' && outcome.result?.status === 'done')
      return { kind: 'llm.reply', correlation_id: message.correlation_id, payload: { reply: {
        reply: reflex === 'follow' ? "I'm following you." : "I'm here.", action: null, disposition: 'done',
      } } };
    delegated = true; // Once Slow takes over, it owns every later completion.
    return dispatch(message, options); // Refusals, uncertainty and unknown grounding are not success.
  };
}
