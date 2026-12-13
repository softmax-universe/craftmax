// Fast-loop Concierge: every owner request/steer enters this tiny-prompt router FIRST.
// It answers small talk/status directly to Face, hands real work to Slow (async), and may do ONE
// read-only lookup. It never plans actions and never holds the Slow transcript, catalog or world.
export const FAST_PURPOSE = 'native-fast-concierge';
export const FAST_PROMPT_MAX_BYTES = 10000; // ~2.5k est tokens
export const FAST_MAX_TURNS = 2;
export const FAST_TIMEOUT_MS = 4000;
export const FAST_HISTORY = 6;
export const FAST_CONTEXTS = Object.freeze(['memory/world', 'memory/timeline', 'memory/minecraft', 'memory/profile', 'factory']);
const LOOKUP_BYTES = 1200;

export const FAST_SCHEMA = Object.freeze({
  type: 'object', additionalProperties: false, required: ['face_reply', 'route_slow', 'load_context', 'waiting_on_user'],
  properties: {
    waiting_on_user: { type: 'boolean', description: 'True when face_reply asks for clarification or confirmation and work must wait for the owner answer. route_slow MUST be null.' },
    face_reply: { description: 'Immediate spoken/chat reply or acknowledgement to the owner, or null.', anyOf: [{ type: 'string', minLength: 1, maxLength: 300 }, { type: 'null' }] },
    route_slow: { description: 'Hand real work (build, move, edit, any Minecraft action) to the Slow loop; null for pure chat/status or while waiting for clarification/confirmation.',
      anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, required: ['mode', 'intent', 'context_hint'], properties: {
        mode: { type: 'string', enum: ['start', 'steer', 'cancel'] },
        intent: { type: 'string', minLength: 1, maxLength: 240 },
        context_hint: { anyOf: [{ type: 'string', maxLength: 240 }, { type: 'null' }] } } }] },
    load_context: { description: 'ONE optional read-only lookup when a single small fact is needed to answer directly.',
      anyOf: [{ type: 'null' }, { type: 'object', additionalProperties: false, required: ['coglet', 'query'], properties: {
        coglet: { type: 'string', enum: [...FAST_CONTEXTS] }, query: { type: 'string', minLength: 1, maxLength: 120 } } }] },
  },
});

const INSTRUCTION = 'You are the owner\'s Fast concierge for their helpers. The addressed body scopes the request. Route the owner message in at most 2 steps. ' +
  'face_reply: answer chat/status questions yourself from the context below. Work acknowledgements MUST be short, natural and pithy: 2-6 words maximum (never more than 6 words). ' +
  'NEVER repeat the owner\'s phrasing or dimensions verbatim; do not parrot the request. Examples: "On it!", "Building your house.", "Got it — adding furniture.", "Adding a rooftop unicorn." Preserve full task details in route_slow.intent, not the acknowledgement. ' +
  'route_slow: set for an actionable request to build/move/dig/place/change/stop something (mode start for new work, steer to adjust current work, cancel to stop). ' +
  'A new task replaces earlier conflicting goals (especially follow). Use start for a replacement, not steer. Use steer only for an adjustment that retains the current task. Never include superseded follow in the new intent or context_hint. ' +
  'If the request is ambiguous or garbled, ask one short clarifying question in face_reply, set waiting_on_user=true and route_slow=null. ' +
  'Never wake Slow to clarify the same request. Wait for the owner answer, then route the resolved intent using recent_exchanges. ' +
  'Otherwise set waiting_on_user=false. Do both when actionable work is requested: acknowledge AND route. Never invent facts; if a status answer needs data not shown, use load_context once ' +
  '(memory/world builds, memory/timeline events, memory/minecraft facts, memory/profile requests, factory tickets). ' +
  'For Factory/request outcome questions, use recent_factory and recent_requests, not the current movement/build goal. Never speak ticket IDs or hashes. Reply with JSON only.';

const clip = (value, max) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  // Bound serialized bytes too (emoji and escaped control characters cost more).
  if (Buffer.byteLength(JSON.stringify(text)) <= max) return text;
  let end = Math.min(text.length, max);
  while (end && Buffer.byteLength(JSON.stringify(text.slice(0, end) + '…')) > max) end--;
  return text.slice(0, end) + '…';
};
const bytes = text => Buffer.byteLength(text);
// Explicit allowlist: IDs and arbitrary records never reach Fast, even on lookup.
export const summarizeRequests = items => items.slice(-3).map(item => ({
  title: clip(String(item.title ?? item.text ?? 'Untitled request').replace(/\b(?:[a-f0-9]{16,}|cap-[a-f0-9]{16,})\b/gi, '[identifier]'), 200),
  status: clip(item.status ?? item.state ?? 'unknown', 60),
  outcome_summary: clip(String(item.outcome_summary ?? item.failure ?? item.resolution ?? item.description ?? '').replace(/\b(?:[a-f0-9]{16,}|cap-[a-f0-9]{16,})\b/gi, '[identifier]'), 240),
}));

/** Strictly bounded prompt: doing + user + <=6 exchanges + schema note. Never includes timeline/catalog/world dumps. */
export function buildFastPrompt({ doing = {}, user = {}, history = [], roster = [], addressed_body, text = '', lookup, factory = [], requests = [] } = {}) {
  const build = (historyLimit, textMax) => JSON.stringify({
    instruction: INSTRUCTION,
    pip_doing: { goal: clip(doing.goal ?? 'idle', 240), progress: clip(doing.progress ?? '', 80), phase: clip(doing.phase ?? '', 80),
      active_op: clip(doing.active_op ?? 'none', 120), mood: clip(doing.mood ?? 'idle', 40) },
    addressed_body: clip(addressed_body, 80),
    roster: roster.slice(0, 8).map(body => ({ name: clip(body.name, 48), body: clip(body.body, 80),
      assignment: body.assignment, goal: clip(body.goal, 64) })),
    owner_doing: { gaze: clip(user.gaze ?? 'unknown', 300), movement: clip(user.movement ?? 'unknown', 160), position: clip(user.position ?? '', 60) },
    recent_factory: summarizeRequests(factory),
    recent_requests: summarizeRequests(requests),
    recent_exchanges: (historyLimit ? history.slice(-historyLimit) : []).map(h => ({ role: h.role === 'self' || h.role === 'pip' ? 'pip' : 'owner', text: clip(h.text, 220) })),
    ...(lookup === undefined ? {} : { lookup_result: clip(lookup, LOOKUP_BYTES) }),
    owner_message: clip(text, textMax),
  });
  let prompt = build(FAST_HISTORY, 1024);
  // Hard cap: shed oldest history first, then clip the message itself.
  for (let limit = FAST_HISTORY - 1; bytes(prompt) > FAST_PROMPT_MAX_BYTES && limit >= 0; limit--) prompt = build(limit, 1024);
  for (let max = 512; bytes(prompt) > FAST_PROMPT_MAX_BYTES && max >= 16; max = Math.floor(max / 2)) prompt = build(0, max);
  return prompt;
}

/**
 * Run the concierge. `dispatch(message, {signal})` is the host model port; `lookup({coglet, query})` is a read-only
 * resolver returning text. Hard-capped at FAST_MAX_TURNS model calls. Returns the final decision and metrics, or
 * throws so the caller can fall back to routing everything to Slow.
 */
export async function runConcierge({ dispatch, lookup, context, text, correlation_id, clock = () => performance.now(), timeoutMs = FAST_TIMEOUT_MS, reasoningEffort }) {
  const started = clock();
  let turns = 0, lookupResult, prompt, promptBytes = 0, decision;
  const signal = AbortSignal.timeout(timeoutMs);
  while (turns < FAST_MAX_TURNS) {
    turns++;
    prompt = buildFastPrompt({ ...context, text, lookup: lookupResult });
    promptBytes = Math.max(promptBytes, bytes(prompt));
    const reply = await bounded(dispatch({ kind: 'llm.complete', correlation_id,
      payload: { purpose: FAST_PURPOSE, prompt, schema: FAST_SCHEMA, reasoningEffort: reasoningEffort ?? 'low' } }, { signal }), signal);
    if (reply?.kind !== 'llm.reply' || reply.payload?.error || !reply.payload?.reply || typeof reply.payload.reply !== 'object')
      throw Error('fast concierge model failure');
    if (!['face_reply', 'route_slow', 'load_context', 'waiting_on_user'].some(key => key in reply.payload.reply)) throw Error('invalid concierge decision');
    decision = normalize(reply.payload.reply);
    // The one allowed read-only hop: only when Fast has nothing else to do yet and a second turn remains.
    if (decision.load_context && !decision.face_reply && !decision.route_slow && turns < FAST_MAX_TURNS) {
      try { lookupResult = String(await bounded(lookup(decision.load_context), signal) ?? 'nothing found'); } catch { lookupResult = 'lookup failed'; }
      continue;
    }
    break;
  }
  decision.load_context = null; // never a third hop
  // Neither a reply nor a handoff: safest default is to let Slow handle the request.
  if (!decision.face_reply && !decision.route_slow)
    decision.route_slow = { mode: 'start', intent: clip(text, 240), context_hint: null };
  return { decision, turns, prompt_bytes: promptBytes, size_est: Math.ceil(promptBytes / 4), ms: Math.round((clock() - started) * 10) / 10 };
}

function bounded(promise, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(Error('fast concierge deadline exceeded'));
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function normalize(raw) {
  const face_reply = typeof raw.face_reply === 'string' && raw.face_reply.trim() ? raw.face_reply.trim().slice(0, 300)
    : raw.waiting_on_user === true ? 'Could you clarify what you want me to do?' : null;
  const slow = raw.route_slow && typeof raw.route_slow === 'object' ? raw.route_slow : null;
  const route_slow = raw.waiting_on_user !== true && slow && ['start', 'steer', 'cancel'].includes(slow.mode) && typeof slow.intent === 'string' && slow.intent.trim()
    ? { mode: slow.mode, intent: slow.intent.trim().slice(0, 240), context_hint: typeof slow.context_hint === 'string' ? slow.context_hint.slice(0, 240) : null } : null;
  const ctx = raw.load_context && FAST_CONTEXTS.includes(raw.load_context.coglet) && typeof raw.load_context.query === 'string'
    ? { coglet: raw.load_context.coglet, query: raw.load_context.query.slice(0, 120) } : null;
  return { face_reply, route_slow, load_context: ctx };
}