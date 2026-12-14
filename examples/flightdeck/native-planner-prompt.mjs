// Host-only context projection. Trimming memory never grants action authority.
import { readFileSync } from 'node:fs';
import { capState } from '../../driver/src/adapter-limits.mjs';
const standingCatalog = JSON.parse(readFileSync(new URL('../../coglets/minecraft-product/catalog.json', import.meta.url)));
// mc.state omits appearance metadata; merge only the current owned body observation.
export function groundBodyObservation(message, body) {
  if (message?.params?.data && (body?.kind || body?.moves)) {
    message.params.data = { ...message.params.data, ...(body.kind && {kind: body.kind}),
      ...(body.moves && {capabilities: { ...message.params.data.capabilities, moves: body.moves }}) };
  }
  return JSON.stringify(message);
}
export const goalOutcome = status => ({ answered: 'done', cancelled: 'aborted', failed: 'failed', refused: 'failed', uncertain: 'paused', bounded: 'paused', needs_help: 'paused' })[status];
// Only bounded host-authored diagnostics cross into Flightdeck telemetry.
export function plannerFailureDetails(error, retryable) {
  return { code: 'MODEL_PLAN_FAILURE', message: 'Planner did not return a usable decision', retryable,
    ...(Number.isInteger(error?.http_status) && error.http_status >= 400 && error.http_status <= 599
      ? { http_status: error.http_status } : {}) };
}
export const PLANNER_PROMPT_BYTES = 64_000;
const STATIC = ['instruction', 'architecture_guidance', 'catalog', 'output', 'finish'];
const bytes = value => Buffer.byteLength(value, 'utf8');
const pick = (value, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(value, key)).map(key => [key, value[key]]));
export const compactSkills = skills => skills.map(({ id, description, requires }) => ({ id, description, requires }));

/** Stable standing policy/catalog prefix; newest evidence wins under pressure.
 * Schema travels in response_format, not duplicated as prose. Essential current
 * request/observation/target grounding is never silently truncated: fail closed
 * if it alone exceeds the budget. Legacy non-JSON custom hosts remain supported.
 */
export function plannerMessages(prompt, schema, recalledSkills = [], routing = [], shownReply) {
  const wireSchema = schema?.properties ? { ...schema, required: Object.keys(schema.properties) } : schema;
  const schemaBytes = bytes(JSON.stringify(wireSchema));
  const customPrompt = document => {
    if (routing.length) {
      const enriched = document && typeof document === 'object' && !Array.isArray(document)
        ? JSON.stringify({ ...document, fast_concierge: routing })
        : prompt + '\n\nFast concierge routing notes (advisory): ' + JSON.stringify(routing);
      if (bytes(enriched) + schemaBytes < PLANNER_PROMPT_BYTES) prompt = enriched;
    }
    if (bytes(prompt) + schemaBytes >= PLANNER_PROMPT_BYTES) throw Error('planner prompt budget exceeded');
    return { prompt, userPrompt: prompt };
  };
  let document;
  try { document = JSON.parse(prompt); } catch {
    return customPrompt();
  }
  if (!document || Array.isArray(document) || typeof document !== 'object' || typeof document.instruction !== 'string' || !document.catalog) {
    return customPrompt(document);
  }
  if (routing.length) document.fast_concierge = routing.slice();
  const available = document.catalog;
  document.catalog = standingCatalog;
  document.available_catalog = { ...available, skills: (available.skills ?? []).map(skill => {
    const standing = standingCatalog.skills.find(s => s.id === skill.id);
    return standing ? { id: skill.id, ...(skill.factory_guidance && { factory_guidance: skill.factory_guidance }) } : skill;
  }) };
  const system = { catalog_scope: 'The standing catalog describes skills only. Select only entries in the current user available_catalog; learned recipes and Factory guidance there are turn-specific. Host capability and schema checks remain authoritative.' };
  for (const key of STATIC) if (document[key] !== undefined) { system[key] = document[key]; delete document[key]; }
  // Native memory_context repeats host recall. Keep its non-overlapping fields.
  if (document.memory_context && typeof document.memory_context === 'object') {
    if (document.recent_timeline) delete document.memory_context.timeline;
    if (document.world_memory) delete document.memory_context.world;
    delete document.memory_context.skills;
  }
  delete document.decisionSchema;
  delete document.decision_schema;
  if (recalledSkills.length) document.skill_memory = compactSkills(recalledSkills);
  else if (Array.isArray(document.skill_memory)) document.skill_memory = compactSkills(document.skill_memory);
  const systemPrompt = JSON.stringify(system);
  const fits = () => bytes(systemPrompt) + bytes(JSON.stringify(document)) + schemaBytes < PLANNER_PROMPT_BYTES;
  // Discard all advisory routing before touching observed receipts or memory.
  while (!fits() && Array.isArray(document.fast_concierge) && document.fast_concierge.length > 1) document.fast_concierge.shift();
  if (!fits()) delete document.fast_concierge;
  // Receipts, timeline and registry recall are chronological (oldest first).
  const oldest = [
    [document.adapter_receipts_json, 'shift'],
    [document.recent_timeline?.entries, 'shift'],
    [document.recent_requests, 'shift'],
    [document.world_memory?.builds, 'shift'],
    [document.world_memory?.landmarks, 'shift', 0],
    [document.recent_world_surprises, 'shift'],
  ];
  for (const [entries, remove, keep = 1] of oldest) {
    while (!fits() && Array.isArray(entries) && entries.length > keep) entries[remove]();
  }
  // Optional advisory blobs may be large, but current goal, observation and last
  // receipt identity remain intact. Never slice JSON into invalid evidence.
  for (const key of ['fast_concierge', 'memory_context', 'skill_memory', 'recent_user_requests']) {
    if (fits()) break;
    delete document[key];
  }
  // Plans are advisory, not receipts. Keep the brief and grounding, but discard
  // expanded decoration/site details (including nested prior finishing briefs).
  for (const key of ['build_plan', 'finishing_plan']) {
    if (fits()) break;
    const plan = document[key];
    if (plan && typeof plan === 'object' && !Array.isArray(plan)) {
      document[key] = { ...pick(plan, ['kind', 'advisory', 'request', 'summary',
        'anchor', 'dimensions', 'grounding', 'constraints', 'coordinate_frame']), truncated: true };
    }
  }
  // Dense state samples and the latest query receipt can otherwise consume the
  // budget together. Reuse the wire projection: retain mandatory pose/owner and
  // grounding fields, trim only optional samples, and mark truncated explicitly.
  // The committed observation and receipt themselves are never changed.
  // Try a smaller optional state sample before losing the latest receipt.
  // Standing policy can grow; a fixed 8 KiB projection need not leave room for it.
  for (const limit of [8192, 4096]) {
    if (!fits() && typeof document.observation_wire_json === 'string' && bytes(document.observation_wire_json) > limit) {
      try {
        const observation = JSON.parse(document.observation_wire_json);
        document.observation_wire_json = JSON.stringify(capState(observation, limit));
      } catch { /* Unknown/mandatory-only state remains intact and fails below. */ }
    }
  }
  // A single latest receipt may contain a huge query/area sample. Project JSON,
  // never slice its encoded text; retain outcome truth and label lost detail.
  if (!fits() && Array.isArray(document.adapter_receipts_json)) {
    const index = document.adapter_receipts_json.length - 1;
    try {
      const receipt = JSON.parse(document.adapter_receipts_json[index]);
      const result = receipt?.outcome?.result ?? receipt?.result ?? receipt;
      if (receipt && result && typeof receipt === 'object' && !Array.isArray(receipt) && typeof result === 'object' && !Array.isArray(result)) {
        const compact = { ...pick(receipt, ['op', 'action_id', 'args_json', 'source', 'status', 'code', 'summary', 'prompt_summary']), truncated: true };
        const projected = { ...pick(result, ['status', 'code', 'summary']), truncated: true };
        if (result.evidence && typeof result.evidence === 'object') {
          projected.evidence = { truncated: true };
          for (const key of ['completed', 'changed', 'skipped', 'placed', 'cleared']) {
            const value = result.evidence[key];
            if (typeof value === 'number' || typeof value === 'boolean') projected.evidence[key] = value;
            else if (Array.isArray(value)) projected.evidence[`${key}_samples`] = value.length;
          }
        }
        if (receipt.outcome) compact.outcome = { ...pick(receipt.outcome, ['source', 'status', 'code', 'summary']), truncated: true, result: projected };
        else if (receipt.result) compact.result = projected;
        else Object.assign(compact, projected);
        document.adapter_receipts_json[index] = JSON.stringify(compact);
      }
    } catch { /* Unknown receipt format remains intact and fails closed below. */ }
  }
  if (!fits()) throw Error('planner essential context exceeds prompt budget');
  // Face can confirm delivery after the guest emits its prompt. This
  // optional context must fit without displacing existing grounding.
  const withReply = shownReply && { ...document, concierge_acked: true, concierge_reply: shownReply };
  if (withReply && bytes(systemPrompt) + bytes(JSON.stringify(withReply)) + schemaBytes < PLANNER_PROMPT_BYTES)
    document = withReply;
  const userPrompt = JSON.stringify(document);
  // Retain legacy prompt for custom ports/telemetry; provider sends only split fields.
  return { prompt: JSON.stringify({ ...system, ...document }), systemPrompt, userPrompt };
}
