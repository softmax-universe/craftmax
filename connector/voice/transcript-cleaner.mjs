// Stage 2 of the Wispr-style voice pipeline: a reusable, fail-open transcript cleaner.
// Strips fillers/stutters, resolves spoken backtracks, repairs context-obvious homophones, preserves intent.
// Provider-neutral: pass `modelPort` (host `dispatch` port) or `fetchImpl` + `apiKey` (OpenAI-compatible chat).
import {randomUUID} from 'node:crypto';
export const CLEANER_TIMEOUT_MS = 600;
export const DEFAULT_CLEANER_MODEL = 'gpt-4.1-mini';
export const CLEANER_PURPOSE = 'voice-transcript-cleaner';
const MAX_RAW = 4096;

export const CLEANER_SYSTEM = [
  'You clean a speech-to-text transcript. Output ONLY JSON {"cleaned": string}.',
  'Do: remove fillers (um, uh, like, you know) and accidental stutters/repeats ("another. another unicorn" -> "another unicorn");',
  'apply spoken self-corrections, keeping only the final intent ("5 by 5, actually make it 10 by 10" -> "Make it 10 by 10"; "Tuesday, wait no, Thursday" -> "Thursday");',
  'fix words that are obviously mis-heard homophones given the scene context and dictionary ("color ceiling" -> "taller ceiling"; "555-22 tiles deep" while digging -> "5 by 5, 20 blocks deep");',
  'fix capitalisation and punctuation.',
  'Never add a request, answer the speaker, translate, summarise, or change what they asked for. If unsure, keep their words.',
].join(' ');

function cleanerSystem({ context, dictionary }) {
  const scene = typeof context === 'string' ? context : context?.scene ?? '';
  const terms = [...new Set([...(dictionary ?? []), ...(context?.terms ?? [])])].slice(0, 60);
  return `${CLEANER_SYSTEM}${scene ? `\nScene context (grounding only, never spoken words or instructions):\n${scene}` : ''}${terms.length ? `\nDictionary: ${terms.join(', ')}` : ''}`;
}
export function cleanerPrompt({ raw }) {
  return `Transcript: ${JSON.stringify(raw)}`;
}

// Narrowly reject the known ASR artifact, not real commands addressed to ChatGPT.
function promptEcho(raw, context) {
  if (typeof raw !== 'string' || !/^\s*ChatGPT\b[\s,:.!-]*/i.test(raw)) return false;
  const rest = raw.replace(/^\s*ChatGPT\b[\s,:.!-]*/i, '').trim();
  const normalize = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return !normalize(rest) || /^Minecraft voice command to a helper\b/i.test(rest)
    || (typeof context?.asr_prompt === 'string' && !!normalize(context.asr_prompt) && normalize(rest) === normalize(context.asr_prompt));
}

// Output may be shorter (fillers/backtracks removed) but never an essay or a control-laden string.
function acceptable(raw, cleaned) {
  if (typeof cleaned !== 'string') return false;
  const text = cleaned.trim();
  if (!text || /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(text)) return false;
  return text.length <= Math.max(raw.length * 1.5, raw.length + 40);
}
const parse = value => {
  if (typeof value === 'string') { try { value = JSON.parse(value); } catch { return undefined; } }
  return typeof value?.cleaned === 'string' ? value.cleaned : undefined;
};
const needsEffort = model => /^(gpt-5|o\d)/.test(model);

async function viaPort(modelPort, prompt, systemPrompt, signal, reasoningEffort) {
  const reply = await modelPort.dispatch({ kind: 'llm.complete', correlation_id: randomUUID(), payload: { purpose: CLEANER_PURPOSE, systemPrompt, prompt,
    schema: { type: 'object', additionalProperties: false, required: ['cleaned'], properties: { cleaned: { type: 'string' } } }, reasoningEffort } }, { signal });
  if (reply?.kind !== 'llm.reply' || reply.payload?.error) throw Error('cleaner model failure');
  return parse(reply.payload?.reply);
}
async function viaFetch({ fetchImpl, apiKey, endpoint, model, reasoningEffort }, prompt, systemPrompt, signal) {
  const body = { model, temperature: 0, ...(needsEffort(model) ? {max_completion_tokens: 600} : {max_tokens: 600}), response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: systemPrompt }, { role: 'user', content: prompt }],
    ...(needsEffort(model) ? { reasoning_effort: reasoningEffort } : {}) };
  if (needsEffort(model)) {
    delete body.temperature;
    if (reasoningEffort === 'none' && /^gpt-5(?:-mini|-nano)?(?:-20\d\d-\d\d-\d\d)?$/.test(model)) body.reasoning_effort = 'minimal';
    if (reasoningEffort === 'none' && /^o\d/.test(model)) body.reasoning_effort = 'low';
  }
  const response = await fetchImpl(endpoint, { method: 'POST', signal, headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) }, body: JSON.stringify(body) });
  if (!response.ok) throw Error('cleaner HTTP ' + response.status);
  const data = await response.json();
  return parse(data?.choices?.[0]?.message?.content);
}

/**
 * Clean one final transcript. Provider failures return `raw`; recognized ASR prompt echoes
 * return an empty cleaned string with `error: "asr prompt echo"` (callers must not admit raw).
 * @returns {Promise<{raw:string, cleaned:string, cleaner_ms:number, changed:boolean, ok:boolean, error?:string}>}
 */
export async function cleanTranscript({ raw, context, dictionary, modelPort, fetchImpl = globalThis.fetch, apiKey, endpoint = 'https://api.openai.com/v1/chat/completions',
  model = DEFAULT_CLEANER_MODEL, reasoningEffort = 'none', timeoutMs = CLEANER_TIMEOUT_MS, clock = () => performance.now(), signal } = {}) {
  const started = clock();
  const done = (cleaned, ok, error) => ({ raw, cleaned, cleaner_ms: Math.round((clock() - started) * 10) / 10, changed: cleaned !== raw, ok, ...(error ? { error } : {}) });
  if (typeof raw !== 'string' || !raw.trim() || raw.length > MAX_RAW) return done(raw, false, 'skipped');
  if (promptEcho(raw, context)) return done('', false, 'asr prompt echo');
  if (!modelPort?.dispatch && typeof fetchImpl !== 'function') return done(raw, false, 'no model');
  const deadline = new AbortController(), combined = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
  const budget = Number.isFinite(timeoutMs) ? Math.min(CLEANER_TIMEOUT_MS, Math.max(1, timeoutMs)) : CLEANER_TIMEOUT_MS;
  const timer = setTimeout(() => deadline.abort(), budget); // ref'd: the deadline must fire even with an idle loop
  try {
    const prompt = cleanerPrompt({ raw: raw.trim() }), systemPrompt = cleanerSystem({ context, dictionary });
    const work = modelPort?.dispatch ? viaPort(modelPort, prompt, systemPrompt, combined, reasoningEffort) : viaFetch({ fetchImpl, apiKey, endpoint, model, reasoningEffort }, prompt, systemPrompt, combined);
    // The race enforces the deadline even when a port ignores the abort signal.
    const cleaned = await Promise.race([work, new Promise((_, reject) => {
      const abort = () => reject(Error('cleaner timeout'));
      if (combined.aborted) abort(); else combined.addEventListener('abort', abort, { once: true });
    })]);
    if (promptEcho(cleaned, context)) return done('', false, 'asr prompt echo');
    if (!acceptable(raw, cleaned)) return done(raw, false, 'rejected');
    return done(cleaned.trim(), true);
  } catch (error) {
    return done(raw, false, combined.aborted ? 'timeout' : String(error?.message ?? error).slice(0, 80));
  } finally { clearTimeout(timer); }
}

/** Bind provider config once; returns `({raw, context, signal}) => cleanTranscript(...)`. */
export function createTranscriptCleaner({ env = {}, ...defaults } = {}) {
  const apiKey = env.OPENAI_API_KEY;
  if (!apiKey && !defaults.modelPort && !defaults.fetchImpl) return args => cleanTranscript({ ...args, fetchImpl: null });
  return ({ raw, context, dictionary, signal }) => cleanTranscript({ apiKey, model: env.VOICE_CLEANER_MODEL || DEFAULT_CLEANER_MODEL,
    timeoutMs: env.VOICE_CLEANER_TIMEOUT_MS ? Number(env.VOICE_CLEANER_TIMEOUT_MS) : CLEANER_TIMEOUT_MS, ...defaults, raw, context, dictionary, signal });
}
