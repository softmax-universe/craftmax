// Host I/O only: deadlines never enter reducer state or recording keys.
import {accountCall, parseUsage} from './usage.js';
import { ModelProviderError, modelErrorDetails } from './errors.js';
export const systemClock = Object.freeze({
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: timer => clearTimeout(timer),
});

export class ModelTimeoutError extends Error {
  constructor(code) {
    super(code === 'model_inactivity_timeout' ? 'Model stream made no token progress' : 'Model call exceeded wall limit');
    this.code = code;
  }
}

export function modelLimits({ inactivityTimeoutMs = 30_000, maxWallMs = 600_000, clock = systemClock } = {}) {
  for (const [name, value, cap] of [['inactivityTimeoutMs', inactivityTimeoutMs, 120_000], ['maxWallMs', maxWallMs, 3_600_000]]) {
    if (!Number.isSafeInteger(value) || value < 1 || value > cap) throw new TypeError(`Invalid ${name}`);
  }
  if (!['now', 'setTimeout', 'clearTimeout'].every(key => typeof clock?.[key] === 'function')) throw new TypeError('Invalid clock');
  return { inactivityTimeoutMs, maxWallMs, clock };
}

/** stream(request,{signal}) -> async iterable of {type,text}.
 * Token types: output_text, reasoning, tool_call_arguments (one JSON tool).
 * Other chunks (usage, keepalive, role) are not progress. Only full JSON escapes.
 */
export async function completeModel(backend, request, options = {}) {
  const retries = options.maxRetries ?? 0;
  if (!Number.isSafeInteger(retries) || retries < 0 || retries > 3) throw new TypeError('Invalid maxRetries');
  const { clock, maxWallMs } = modelLimits(options);
  const start = clock.now();
  for (let attempt = 0; ; attempt++) {
    if (clock.now() - start >= maxWallMs) throw new ModelTimeoutError('model_max_wall_timeout');
    try {
      return await completeAttempt(backend, request, { ...options, maxWallMs: Math.max(1, Math.floor(maxWallMs - (clock.now() - start))) });
    } catch (error) {
      if (options.signal?.aborted || !modelErrorDetails(error).retryable || attempt >= retries) throw error;
      const delay = 250 * (attempt + 1);
      if (clock.now() - start + delay >= maxWallMs) throw error;
      await new Promise((resolve, reject) => {
        const abort = () => { clock.clearTimeout(timer); reject(new Error('Model call cancelled')); };
        const timer = clock.setTimeout(() => { options.signal?.removeEventListener('abort', abort); resolve(); }, delay);
        options.signal?.addEventListener('abort', abort, { once: true });
        if (options.signal?.aborted) abort();
      });
    }
  }
}

async function completeAttempt(backend, request, options) {
  const purpose = request.purpose ?? '';
  const coglet = options.coglet ?? request.coglet ?? (/fast/.test(purpose) ? 'fast' : /factory/.test(purpose) ? 'factory'
    : /face/.test(purpose) ? 'face' : /voice|cleaner/.test(purpose) ? 'voice/cleaner'
    : purpose.startsWith('memory/') ? purpose : 'slow');
  return accountCall({component:'model-port', ...backend.usageMetadata, coglet, role:coglet.split('/')[0]},
    onUsage => completeWithLimits(backend, request, {...options, onUsage: usage => {
      onUsage(usage);
      const tokens = parseUsage(usage);
      options.onMetrics?.({prompt_tokens:tokens.prompt_tokens, cached_tokens:tokens.cached_tokens});
    }}),
    {logger:options.usageLogger, onUsage:options.onUsage});
}

async function completeWithLimits(backend, request, options = {}) {
  const { inactivityTimeoutMs, maxWallMs, clock } = modelLimits(options);
  const controller = new AbortController();
  const parent = options.signal;
  let wallTimer, idleTimer, iterator, failure;
  let rejectFailure;
  const failed = new Promise((_, reject) => { rejectFailure = reject; });
  // Install before any backend call, including synchronous errors/reentrancy.
  failed.catch(() => {});
  const fail = error => {
    if (failure) return;
    failure = error;
    rejectFailure(error);
    controller.abort(error);
  };
  const cancel = () => fail(new Error('Model call cancelled'));
  const start = clock.now();
  let lastActivity = start;
  const streaming = typeof backend.stream === 'function';
  const check = () => {
    if (failure) throw failure;
    if (clock.now() - start >= maxWallMs) fail(new ModelTimeoutError('model_max_wall_timeout'));
    else if (streaming && clock.now() - lastActivity >= inactivityTimeoutMs) fail(new ModelTimeoutError('model_inactivity_timeout'));
    if (failure) throw failure;
  };
  const refresh = () => {
    lastActivity = clock.now();
    clock.clearTimeout(idleTimer);
    idleTimer = clock.setTimeout(() => fail(new ModelTimeoutError('model_inactivity_timeout')), inactivityTimeoutMs);
  };
  const wait = async operation => {
    check();
    const result = await Promise.race([Promise.resolve().then(() => { check(); return operation(); }), failed]);
    check();
    return result;
  };
  try {
    if (parent?.aborted) cancel();
    else parent?.addEventListener('abort', cancel, { once: true });
    check();
    wallTimer = clock.setTimeout(() => fail(new ModelTimeoutError('model_max_wall_timeout')), maxWallMs);
    if (!streaming) return await wait(() => backend.complete(request, { signal: controller.signal, onUsage:options.onUsage }));
    refresh();
    await wait(async () => {
      const stream = await backend.stream(request, { signal: controller.signal, onUsage:options.onUsage });
      const acquired = stream[Symbol.asyncIterator]();
      // Acquisition can resolve after the deadline race has already returned.
      if (controller.signal.aborted) {
        try { Promise.resolve(acquired.return?.()).catch(() => {}); } catch { /* cleanup */ }
        return;
      }
      iterator = acquired;
    });
    let output = '', argumentsText = '', size = 0, first = true;
    while (true) {
      const chunk = await wait(() => iterator.next());
      if (chunk.done) break;
      const { type, text } = chunk.value ?? {};
      if (type === 'usage') options.onUsage?.(chunk.value);
      if (!['output_text', 'reasoning', 'tool_call_arguments'].includes(type) || typeof text !== 'string' || !text.length) continue;
      if(first){first=false;options.onMetrics?.({llm_ttft_ms:clock.now()-start});}
      refresh();
      size += text.length;
      if (size > 4_194_304) throw new Error('Model stream exceeds size limit');
      if (type === 'output_text') output += text;
      if (type === 'tool_call_arguments') argumentsText += text;
    }
    // Ambiguous dual outputs must not quietly select a different response.
    if (output && argumentsText) throw new Error('Ambiguous model output');
    if (!(output || argumentsText).trim()) throw new ModelProviderError('MODEL_EMPTY', 'Model returned an empty completion', { retryable: true });
    return JSON.parse(output || argumentsText);
  } finally {
    clock.clearTimeout(wallTimer);
    clock.clearTimeout(idleTimer);
    parent?.removeEventListener('abort', cancel);
    controller.abort();
    // An uncooperative iterator must not keep dispatch pending past its deadline.
    try { Promise.resolve(iterator?.return?.()).catch(() => {}); } catch { /* best-effort cleanup */ }
  }
}
