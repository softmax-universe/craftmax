import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import { completeModel, modelLimits, ModelTimeoutError } from './stream.js';
import { sessionUsageLogger } from './usage.js';
import { imageInputs } from './images.js';

export const DEFAULT_RECORDINGS = new URL('../../evals/recordings/', import.meta.url);

// Reject non-JSON values instead of silently losing data in hashes or wire logs.
export function canonicalJSON(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${Array.from(value, canonicalJSON).join(',')}]`;
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJSON(value[key])}`).join(',')}}`;
  }
  throw new TypeError('Expected a JSON value');
}

const EFFORTS = Object.freeze(['none', 'medium', 'high']);
// Closed purpose policy, not prompt/prose classification. Unknown purposes leave
// provider defaults alone. Applied by live hosts only; legacy replay stays exact.
export function reasoningEffortForPurpose(purpose) {
  if (['owner-how-to', 'owner-status', 'owner-reply', 'villager-line', 'village-conversation'].includes(purpose)) return 'none';
  if (['move-block-replan', 'instruction-grounding', 'program-owner-grounding', 'basement-owner-grounding', 'owner-team', 'storage-instruction'].includes(purpose)) return 'medium';
  if (['arc-program', 'program-synthesis', 'program-repair', 'skill-synthesis'].includes(purpose)) return 'high';
  return undefined;
}

function requestFields({ purpose, prompt, schema, reasoningEffort, images }) {
  if (reasoningEffort !== undefined && !EFFORTS.includes(reasoningEffort)) throw new TypeError('Invalid reasoningEffort');
  return { purpose, prompt, schema, ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
    ...(images === undefined ? {} : { images: imageInputs(images) }) };
}

export function recordingKey(request) {
  return createHash('sha256').update(canonicalJSON(requestFields(request))).digest('hex');
}

function recordingPath(directory, key) {
  return directory instanceof URL ? new URL(`${key}.json`, directory) : resolve(directory, `${key}.json`);
}

export class MissingRecordingError extends Error {
  constructor(key, prompt) {
    super(`Missing model recording ${key}\nPrompt:\n${prompt}`);
    this.code = 'MISSING_RECORDING';
  }
}

export function recordedBackend({ directory = DEFAULT_RECORDINGS } = {}) {
  return {
    async complete(request) {
      const key = recordingKey(request);
      let text;
      try {
        text = await readFile(recordingPath(directory, key), 'utf8');
      } catch (error) {
        if (error.code === 'ENOENT') throw new MissingRecordingError(key, request.prompt);
        throw error;
      }
      const recording = JSON.parse(text);
      if (recording.version !== 1 || canonicalJSON(recording.request) !== canonicalJSON(request)) {
        throw new Error(`Invalid model recording ${key}`);
      }
      return recording.reply;
    },
  };
}

export function scriptedBackend(complete) {
  if (typeof complete !== 'function') throw new TypeError('scripted backend requires a function');
  return { complete };
}

/** Adapter contract: complete({purpose,prompt,schema,reasoningEffort?}) -> Promise<JSON value>.
 * No provider, credentials, or model is selected here. The host supplies the adapter.
 */
export function liveBackend(adapter) {
  if (typeof adapter?.complete !== 'function' && typeof adapter?.stream !== 'function') throw new TypeError('live backend requires adapter.complete or adapter.stream');
  return adapter;
}

/** Host-side I/O only. A mind emits an action synchronously; its host awaits this
 * function and enqueues the returned event in a later step, never in that step.
 * Missing recordings are fatal, not an ordinary model failure that tests can ignore.
 */
export function createModelPort({ backend = recordedBackend(), record = false, directory = DEFAULT_RECORDINGS, mode = 'recorded', routeReasoning = mode === 'live', usageLogger, inactivityTimeoutMs, maxWallMs, clock } = {}) {
  if (record && mode !== 'live') throw new TypeError('record requires the live backend');
  if (typeof routeReasoning !== 'boolean') throw new TypeError('routeReasoning must be a boolean');
  if (typeof backend?.complete !== 'function' && typeof backend?.stream !== 'function') throw new TypeError('backend.complete or backend.stream must be a function');
  const limits = modelLimits({ inactivityTimeoutMs, maxWallMs, clock });
  const meter = usageLogger ?? (mode === 'live' ? sessionUsageLogger() : undefined);
  // No coercion, default insertion, remote refs, or removal of additional fields.
  const ajv = new Ajv2020({ strict: true, allErrors: true, validateFormats: true, addUsedSchema: false });
  const validators = new Map();
  function validatorFor(snapshot) {
    // Snapshot content is authoritative: the same caller object may be mutated,
    // and different objects (or key orders) may describe the same schema.
    const key = canonicalJSON(snapshot);
    let validate = validators.get(key);
    if (!validate) {
      validate = ajv.compile(snapshot); // Bad/unsupported schemas are caller errors.
      if (validate.$async) throw new TypeError('Async JSON Schemas are not supported');
      validators.set(key, validate);
    }
    return validate;
  }
  return {
    usageTotals: () => meter?.snapshot() ?? null,
    async dispatch(action, { signal } = {}) {
      if (action?.kind !== 'llm.complete' || typeof action.correlation_id !== 'string' || !action.correlation_id) {
        throw new TypeError('Expected llm.complete with a nonempty correlation_id');
      }
      const { purpose, prompt, schema, images } = action.payload ?? {};
      if (typeof purpose !== 'string' || !purpose || typeof prompt !== 'string' || schema === undefined) {
        throw new TypeError('Expected purpose, prompt and JSON Schema in payload');
      }
      // Snapshot before yielding: caller mutation must not change validation or keys.
      // Live hosts infer defaults unless disabled; replay may opt in to match. Hints
      // are keyed/recorded, so different budgets can never alias recordings.
      const reasoningEffort = action.payload.reasoningEffort === undefined && routeReasoning
        ? reasoningEffortForPurpose(purpose) : action.payload.reasoningEffort;
      const correlation_id = action.correlation_id;
      const request = JSON.parse(canonicalJSON(requestFields({ purpose, prompt, schema, reasoningEffort, images })));
      const validate = validatorFor(request.schema);
      const replyEvent = payload => ({ kind: 'llm.reply', correlation_id, payload });
      let reply;
      try {
        reply = mode === 'live' || typeof backend.stream === 'function'
          ? await completeModel(backend, structuredClone(request), { ...limits, signal, usageLogger:meter })
          : await backend.complete(structuredClone(request));
        reply = JSON.parse(canonicalJSON(reply));
      } catch (error) {
        if (error instanceof MissingRecordingError) throw error;
        if (error instanceof ModelTimeoutError) return replyEvent({ error: { code: error.code, message: error.message } });
        // Provider errors may contain credentials; do not put their text in the wire log.
        return replyEvent({ error: { code: 'MODEL_FAILURE', message: 'Model backend failed to produce JSON' } });
      }
      if (!validate(reply)) {
        return replyEvent({ error: { code: 'SCHEMA_VIOLATION', message: 'Model reply failed JSON Schema validation', details: structuredClone(validate.errors) } });
      }
      if (record) {
        await mkdir(directory, { recursive: true });
        await writeFile(recordingPath(directory, recordingKey(request)), `${canonicalJSON({ version: 1, request, reply })}\n`);
      }
      return replyEvent({ reply });
    },
  };
}

/** Configuration is supplied by the host, never by mind events or the repository.
 * CRAFTMAX_MODEL_BACKEND=live CRAFTMAX_MODEL_ADAPTER=/absolute/adapter.mjs
 * selects an external ESM module exporting default { complete(request) }.
 */
export async function modelPortFromConfig({ env = process.env, config = {}, scripted, adapter } = {}) {
  const mode = config.backend ?? env.CRAFTMAX_MODEL_BACKEND ?? 'recorded';
  const directory = config.recordings ?? env.CRAFTMAX_MODEL_RECORDINGS ?? DEFAULT_RECORDINGS;
  const flag = config.record ?? env.CRAFTMAX_MODEL_RECORD ?? false;
  if (![true, false, '1', '0'].includes(flag)) throw new TypeError('record must be a boolean or 1/0');
  const record = flag === true || flag === '1';
  let backend;
  if (mode === 'recorded') backend = recordedBackend({ directory });
  else if (mode === 'scripted') backend = scriptedBackend(scripted);
  else if (mode === 'live') {
    const modulePath = config.adapter ?? env.CRAFTMAX_MODEL_ADAPTER;
    if (!adapter && modulePath) {
      // Host-only local module path: do not import network URLs.
      adapter = (await import(pathToFileURL(resolve(modulePath)).href)).default;
    }
    backend = liveBackend(adapter);
  } else throw new TypeError(`Unknown model backend: ${mode}`);
  return createModelPort({ backend, record, directory, mode, routeReasoning: config.routeReasoning, usageLogger:config.usageLogger,
    inactivityTimeoutMs: config.inactivityTimeoutMs, maxWallMs: config.maxWallMs, clock: config.clock });
}
