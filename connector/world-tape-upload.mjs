// Explicit, one-shot transport for caller-validated CraftMax world-tape gzip bytes.
// No file, environment, recorder, mind-tape or generic artifact entry point.
export const MAX_WORLD_TAPE_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_DEADLINE_MS = 60_000;

function failure(code) {
  // Fixed diagnostics only: never attach request/response, URL, credential or cause.
  const error = new Error(code === 'world_tape_upload_uncertain'
    ? 'world tape upload not confirmed; outcome may be uncertain; do not automatically retry'
    : code);
  error.code = code;
  return error;
}

function endpoint(baseUrl, allowLoopbackHttp) {
  let url;
  try { url = new URL(baseUrl); } catch { throw failure('invalid_world_tape_endpoint'); }
  // Literal loopback only: no DNS-based HTTP exceptions (including localhost).
  const standIn = allowLoopbackHttp === true && url.protocol === 'http:'
    && ['127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !standIn) || url.username || url.password
      || url.search || url.hash || url.pathname !== '/') {
    throw failure('invalid_world_tape_endpoint');
  }
  return new URL('/v1/artifacts', url);
}

/**
 * Caller must validate/project the world tape before calling this leaf. Bytes are
 * opaque here; this is NOT a privacy validator and must never receive mind tapes.
 * config: { enabled: true, baseUrl, credential, timeoutMs?: 10000,
 *           allowLoopbackHttp?: false }. credential is an already obtained bearer;
 * no token exchange/refresh, ambient config, retry or automatic invocation exists.
 * 'accepted' means HTTP 2xx only, not verified remote storage or replay validity.
 */
export async function uploadWorldTape({ worldTapeBytes, traceId, config } = {}, { fetchImpl = globalThis.fetch } = {}) {
  if (config?.enabled !== true || typeof config.credential !== 'string' || !config.credential.trim()) {
    return { status: 'disabled' };
  }
  const { credential, baseUrl, allowLoopbackHttp } = config;
  if (credential.length > 16_384 || !/^[\x21-\x7e]+$/.test(credential)) {
    throw failure('invalid_world_tape_credential');
  }
  const url = endpoint(baseUrl, allowLoopbackHttp);
  const timeoutMs = config.timeoutMs ?? 10_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_DEADLINE_MS) {
    throw failure('invalid_world_tape_deadline');
  }
  if (typeof traceId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/.test(traceId)) {
    throw failure('invalid_world_tape_trace_id');
  }
  if (!(worldTapeBytes instanceof Uint8Array) || worldTapeBytes.byteLength === 0) {
    throw failure('invalid_world_tape_bytes');
  }
  if (worldTapeBytes.byteLength > MAX_WORLD_TAPE_UPLOAD_BYTES) throw failure('world_tape_too_large');
  // Copy the exact view before yielding; no later caller mutation changes payload.
  const body = Buffer.from(worldTapeBytes);
  url.search = new URLSearchParams({ traceId, appId: 'craftmax', name: 'world-replay.jsonl.gz' }).toString();
  const controller = new AbortController();
  let timer;
  // Own a wall deadline as well as an abort signal: injected transports must not
  // leave the caller pending indefinitely when they ignore cancellation.
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(failure('world_tape_upload_uncertain')); }, timeoutMs);
  });
  try {
    return await Promise.race([deadline, (async () => {
      const response = await fetchImpl(url, {
        method: 'PUT', redirect: 'manual', signal: controller.signal,
        headers: { authorization: `Bearer ${credential}`, 'content-type': 'application/gzip' }, body,
      });
      // Do not parse or retain vendor-controlled headers/body, even for failures.
      // Cancellation is deliberately not awaited: response bodies may never end.
      response.body?.cancel().catch(() => {});
      if (response.status < 200 || response.status >= 300) throw failure('world_tape_upload_uncertain');
      return { status: 'accepted', httpStatus: response.status };
    })()]);
  } catch {
    throw failure('world_tape_upload_uncertain');
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
