// Resumable Softmax Traces v2 shipping adapter over CraftMax's redacted wire-log.mjs JSONL.
// Persists atomic 0600 byte/line checkpoints after sink flush; never logs credentials or raw secrets.
import { constants } from 'node:fs';
import { lstat, open, rename, unlink } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { TracesApiError, createTracesSink } from '@softmax-universe/traces-sdk';
import { buildModelSpan, deriveOtelTraceId, deriveSpanId } from '@softmax-universe/traces-sdk/otel';
import { createServiceTokenProvider } from '@softmax-universe/identity/service';
import { validateRecord } from './wire-log.mjs';

const DEFAULT_IDENTITY_ISSUER = 'https://identity.softmax.com';
const DEFAULT_SCOPES = Object.freeze(['traces:ingest']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const MAX_KEY_FILE_BYTES = 65_536;
const MAX_CHECKPOINT_BYTES = 65_536;
const MAX_READ_CHUNK_BYTES = 2 * 1024 * 1024;
const HEADER_FINGERPRINT_BYTES = 256;
const VALID_ALGS = new Set(['RS256', 'EdDSA']);
const VALID_OTEL_TRACE_ID = /^[0-9a-f]{32}$/;
const ZERO_OTEL_TRACE_ID = /^0{32}$/;

const SERVICE_JWT_ENV_KEYS = Object.freeze([
  'TRACES_IDENTITY_ISSUER',
  'TRACES_SERVICE_CLIENT_ID',
  'TRACES_SERVICE_PRIVATE_JWK',
  'TRACES_SERVICE_PRIVATE_JWK_PATH',
  'TRACES_SERVICE_PRIVATE_KEY_PEM',
  'TRACES_SERVICE_PRIVATE_KEY_PEM_PATH',
  'TRACES_SERVICE_KEY_ID',
  'TRACES_SERVICE_KEY_ALG',
  'TRACES_SERVICE_RESOURCE',
  'TRACES_SERVICE_SCOPES',
]);

const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const BEARER_PATTERN = /\bBearer\s+\S+/gi;

function scrubSecretText(text, knownSecrets) {
  let safe = String(text ?? 'traces error');
  for (const secret of knownSecrets) {
    if (typeof secret === 'string' && secret.length >= 4) {
      safe = safe.split(secret).join('[REDACTED]');
    }
  }
  return safe.replace(BEARER_PATTERN, 'Bearer [REDACTED]').replace(JWT_PATTERN, '[REDACTED_JWT]');
}

export function sanitizeTracesError(error, knownSecrets = []) {
  if (error instanceof TracesApiError || (error && typeof error === 'object' && Number.isSafeInteger(error.status))) {
    const safeCode = typeof error.code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(error.code)
      ? error.code
      : 'http_error';
    const sanitized = new Error(`Traces API error ${error.status} (${safeCode})`);
    sanitized.name = error.name || 'TracesApiError';
    sanitized.status = error.status;
    sanitized.code = safeCode;
    if (error.retryAfterMs !== undefined) sanitized.retryAfterMs = error.retryAfterMs;
    return sanitized;
  }
  const message = scrubSecretText(error?.message ?? String(error), knownSecrets);
  const sanitized = new Error(message);
  if (error?.name) sanitized.name = String(error.name);
  if (typeof error?.code === 'string') sanitized.code = error.code;
  return sanitized;
}

async function readHeaderFingerprint(handle, size, maxBytes = HEADER_FINGERPRINT_BYTES) {
  const headerBytes = Math.min(size, maxBytes);
  if (headerBytes <= 0) return { headerBytes: 0, headerHash: null };
  const buf = Buffer.alloc(headerBytes);
  let filled = 0;
  while (filled < headerBytes) {
    const { bytesRead } = await handle.read(buf, filled, headerBytes - filled, filled);
    if (!bytesRead) break;
    filled += bytesRead;
  }
  const slice = buf.subarray(0, filled);
  return {
    headerBytes: slice.length,
    headerHash: createHash('sha256').update(slice).digest('hex'),
  };
}

function trimEnv(env, key) {
  const raw = env?.[key];
  if (typeof raw !== 'string') return '';
  return raw.trim();
}

function validateHttpEndpoint(rawUrl, label) {
  let parsed;
  try { parsed = new URL(rawUrl); } catch { throw new Error(`invalid ${label}`); }
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error(`invalid ${label}`);
  }
  if (parsed.protocol === 'http:' && !LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(`${label} requires HTTPS outside loopback`);
  }
  return parsed.href.replace(/\/+$/, '');
}

async function readPrivateTextFile(filePath, maxBytes = MAX_KEY_FILE_BYTES) {
  const handle = await open(filePath, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > maxBytes || (stat.mode & 0o077) !== 0) {
      throw new Error('private 0600 regular file required');
    }
    const buf = Buffer.alloc(maxBytes + 1);
    let total = 0;
    while (total < buf.length) {
      const { bytesRead } = await handle.read(buf, total, buf.length - total, total);
      if (!bytesRead) break;
      total += bytesRead;
    }
    if (total > maxBytes) throw new Error('private file exceeds size limit');
    return buf.subarray(0, total).toString('utf8');
  } finally {
    await handle.close();
  }
}

function parseJwkKey(rawText, fallbackKid, explicitAlg) {
  let jwk;
  try { jwk = JSON.parse(rawText); } catch { throw new Error('invalid traces service JWK'); }
  if (!jwk || typeof jwk !== 'object' || Array.isArray(jwk)) {
    throw new Error('invalid traces service JWK');
  }
  const kid = fallbackKid || (typeof jwk.kid === 'string' ? jwk.kid.trim() : '');
  if (!kid) throw new Error('traces service JWK requires kid or TRACES_SERVICE_KEY_ID');
  const inferredAlg = explicitAlg
    || (typeof jwk.alg === 'string' ? jwk.alg.trim() : '')
    || (jwk.kty === 'OKP' ? 'EdDSA' : 'RS256');
  if (!VALID_ALGS.has(inferredAlg)) throw new Error('unsupported traces service signing algorithm');
  return { kid, alg: inferredAlg, privateJwk: jwk };
}

function parsePemKey(rawText, kid, explicitAlg) {
  const pem = rawText.replace(/\\r\\n|\\n/g, '\n').trim();
  if (!pem.startsWith('-----BEGIN ') || !pem.includes('PRIVATE KEY-----')) {
    throw new Error('invalid traces service private key PEM');
  }
  if (!kid) throw new Error('TRACES_SERVICE_KEY_ID is required with PEM key');
  const alg = explicitAlg || 'RS256';
  if (!VALID_ALGS.has(alg)) throw new Error('unsupported traces service signing algorithm');
  return { kid, alg, privateKeyPem: pem };
}

/**
 * Resolve traces shipping auth from environment variables.
 * - Fails closed on partial or conflicting service-JWT configuration.
 * - Falls back to static TRACES_INGEST_TOKEN when no service-JWT vars are present.
 * - Returns `{ enabled: false, authMode: 'none' }` when TRACES_BASE_URL or creds are unset.
 */
export function resolveTracesConfig(env = process.env) {
  const baseUrlRaw = trimEnv(env, 'TRACES_BASE_URL');
  const hasAnyServiceVar = SERVICE_JWT_ENV_KEYS.some(key => trimEnv(env, key).length > 0);

  if (hasAnyServiceVar) {
    if (!baseUrlRaw) throw new Error('TRACES_BASE_URL is required when traces service JWT is configured');
    const baseUrl = validateHttpEndpoint(baseUrlRaw, 'TRACES_BASE_URL');
    const clientId = trimEnv(env, 'TRACES_SERVICE_CLIENT_ID');
    if (!clientId || /[\s\u0000-\u001f\u007f]/.test(clientId)) {
      throw new Error('TRACES_SERVICE_CLIENT_ID is required for traces service JWT auth');
    }
    const jwkInline = trimEnv(env, 'TRACES_SERVICE_PRIVATE_JWK');
    const jwkPath = trimEnv(env, 'TRACES_SERVICE_PRIVATE_JWK_PATH');
    const pemInline = trimEnv(env, 'TRACES_SERVICE_PRIVATE_KEY_PEM');
    const pemPath = trimEnv(env, 'TRACES_SERVICE_PRIVATE_KEY_PEM_PATH');
    const keySources = [
      jwkInline ? 'jwk' : null,
      jwkPath ? 'jwk_path' : null,
      pemInline ? 'pem' : null,
      pemPath ? 'pem_path' : null,
    ].filter(Boolean);
    if (keySources.length !== 1) {
      throw new Error('configure exactly one traces service signing key source');
    }

    const explicitKid = trimEnv(env, 'TRACES_SERVICE_KEY_ID');
    const explicitAlg = trimEnv(env, 'TRACES_SERVICE_KEY_ALG');
    if (explicitAlg && !VALID_ALGS.has(explicitAlg)) {
      throw new Error('TRACES_SERVICE_KEY_ALG must be RS256 or EdDSA');
    }
    const issuerRaw = trimEnv(env, 'TRACES_IDENTITY_ISSUER') || trimEnv(env, 'IDENTITY_ISSUER') || DEFAULT_IDENTITY_ISSUER;
    const issuer = validateHttpEndpoint(issuerRaw, 'TRACES_IDENTITY_ISSUER');
    const resourceRaw = trimEnv(env, 'TRACES_SERVICE_RESOURCE') || new URL(baseUrl).origin;
    const resource = validateHttpEndpoint(resourceRaw, 'TRACES_SERVICE_RESOURCE');
    const scopesRaw = trimEnv(env, 'TRACES_SERVICE_SCOPES');
    const scopes = scopesRaw ? scopesRaw.split(/[\s,]+/).filter(Boolean) : [...DEFAULT_SCOPES];
    if (!scopes.length) throw new Error('TRACES_SERVICE_SCOPES must not be empty');

    let loadSigningKey;
    if (keySources[0] === 'jwk') {
      const parsed = parseJwkKey(jwkInline, explicitKid, explicitAlg);
      loadSigningKey = () => parsed;
    } else if (keySources[0] === 'jwk_path') {
      loadSigningKey = async () => parseJwkKey(await readPrivateTextFile(jwkPath), explicitKid, explicitAlg);
    } else if (keySources[0] === 'pem') {
      const parsed = parsePemKey(pemInline, explicitKid, explicitAlg);
      loadSigningKey = () => parsed;
    } else {
      if (!explicitKid) throw new Error('TRACES_SERVICE_KEY_ID is required with TRACES_SERVICE_PRIVATE_KEY_PEM_PATH');
      loadSigningKey = async () => parsePemKey(await readPrivateTextFile(pemPath), explicitKid, explicitAlg);
    }

    return {
      enabled: true,
      authMode: 'service-jwt',
      baseUrl,
      issuer,
      clientId,
      resource,
      scopes,
      loadSigningKey,
    };
  }

  const staticToken = trimEnv(env, 'TRACES_INGEST_TOKEN');
  if (!baseUrlRaw || !staticToken) {
    return { enabled: false, authMode: 'none' };
  }
  const baseUrl = validateHttpEndpoint(baseUrlRaw, 'TRACES_BASE_URL');
  if (/[\s\u0000-\u001f\u007f]/.test(staticToken)) {
    throw new Error('invalid TRACES_INGEST_TOKEN');
  }
  return {
    enabled: true,
    authMode: 'static-token',
    baseUrl,
    token: staticToken,
  };
}

export function normalizeEpisodeBinding(episode) {
  if (episode === undefined || episode === null) return null;
  if (typeof episode !== 'object' || Array.isArray(episode)) throw new Error('invalid episode binding');
  const { appId, traceId, otelTraceId } = episode;
  if (typeof appId !== 'string' || !appId || appId.length > 128 || /[\s\u0000-\u001f\u007f]/.test(appId)) {
    throw new Error('invalid episode appId');
  }
  if (typeof traceId !== 'string' || !traceId || traceId.length > 256 || /[\s\u0000-\u001f\u007f]/.test(traceId)) {
    throw new Error('invalid episode traceId');
  }
  let resolvedOtel;
  if (otelTraceId !== undefined && otelTraceId !== null) {
    if (typeof otelTraceId !== 'string' || !VALID_OTEL_TRACE_ID.test(otelTraceId) || ZERO_OTEL_TRACE_ID.test(otelTraceId)) {
      throw new Error('invalid episode otelTraceId');
    }
    resolvedOtel = otelTraceId;
  } else {
    resolvedOtel = deriveOtelTraceId(traceId);
  }
  return Object.freeze({ appId, traceId, otelTraceId: resolvedOtel });
}

const HUMAN_INPUT_METHODS = new Set(['mc.heard', 'menu.chosen', 'villager.clicked']);

/** Map one validated wire-log.mjs JSONL record into a canonical Softmax Traces v2 event. */
export function mapWireLogRecordToTraceEvent(row, { appId = 'craftmax', episode = null } = {}) {
  if (!validateRecord(row).ok) throw new Error('invalid wire log record');
  const binding = normalizeEpisodeBinding(episode);
  const resolvedAppId = binding?.appId ?? appId;
  const traceId = binding?.traceId ?? `craftmax-${row.session}`;
  const otelTraceId = binding?.otelTraceId ?? deriveOtelTraceId(traceId);
  const eventId = `wire-${row.session}-${row.seq}`;
  const spanId = deriveSpanId(traceId, eventId);

  const causeSeq = row.payload?.cause_seq;
  const hasParent = Number.isSafeInteger(causeSeq) && causeSeq >= 1;
  const parentEventId = hasParent ? `wire-${row.session}-${causeSeq}` : undefined;
  const parentSpanId = parentEventId ? deriveSpanId(traceId, parentEventId) : undefined;

  let source = 'game';
  let actorKind = 'system';
  let body;
  let actionId;

  if (row.kind === 'wire') {
    const msg = row.payload.message;
    if (typeof msg.id === 'string' && msg.id.length > 0) actionId = msg.id;

    if (row.direction === 'to_adapter') {
      if (msg.method === 'hello') {
        actorKind = 'system';
        body = {
          type: 'world_event',
          eventType: 'wire.hello',
          data: {
            server: row.server,
            generation: row.generation,
            version: msg.params?.version ?? null,
          },
        };
      } else {
        actorKind = 'cogent';
        body = {
          type: 'tool_call',
          toolCallId: String(msg.id ?? row.correlation_id),
          toolName: String(msg.method ?? 'wire.call'),
          arguments: msg.params ?? {},
        };
      }
    } else if (typeof msg.method === 'string') {
      if (HUMAN_INPUT_METHODS.has(msg.method)) {
        actorKind = 'human';
        body = {
          type: 'human_input',
          action: msg.method,
          input: msg.params ?? {},
        };
      } else {
        actorKind = 'system';
        body = {
          type: 'world_event',
          eventType: msg.method,
          data: msg.params ?? {},
        };
      }
    } else {
      actorKind = 'system';
      const success = !msg.error && msg.result?.status === 'done';
      const errorCode = msg.error
        ? String(msg.error.data?.code ?? msg.error.message ?? 'protocol_error')
        : (!success && typeof msg.result?.code === 'string' ? msg.result.code : undefined);
      body = {
        type: 'tool_result',
        toolCallId: String(msg.id ?? row.correlation_id),
        toolName: 'adapter.receipt',
        output: msg.result ?? msg.error ?? {},
        success,
        ...(errorCode ? { error: errorCode } : {}),
      };
    }
  } else if (row.kind === 'decision') {
    source = 'runtime';
    actorKind = 'cogent';
    body = {
      type: 'thought',
      reasoning: JSON.stringify({
        correlation_id: row.correlation_id,
        sha256: row.payload?.data?.sha256 ?? null,
      }),
    };
  } else {
    source = 'runtime';
    actorKind = 'cogent';
    body = buildModelSpan({
      provider: 'craftmax',
      requestModel: 'host-model',
      callId: `${row.session}:${row.seq}`,
      operationName: 'craftmax.model_call',
      reportingService: 'craftmax-connector',
    });
  }

  const event = {
    schemaVersion: 2,
    eventId,
    traceId,
    sessionId: row.session,
    source,
    actorKind,
    actorId: row.body ?? row.server,
    appId: resolvedAppId,
    worldLabel: row.server,
    otelTraceId,
    spanId,
    generation: row.generation,
    seq: row.seq,
    tsMs: row.at,
    body,
  };
  if (parentEventId !== undefined) event.parentEventId = parentEventId;
  if (parentSpanId !== undefined) event.parentSpanId = parentSpanId;
  if (actionId !== undefined) event.actionId = actionId;
  return event;
}

export async function readCheckpoint(checkpointPath) {
  let handle;
  try {
    handle = await open(checkpointPath, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_CHECKPOINT_BYTES || (stat.mode & 0o077) !== 0) {
      throw new Error('unsafe traces checkpoint file');
    }
    const text = await handle.readFile('utf8');
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.version !== 1) {
      throw new Error('invalid traces checkpoint format');
    }
    if (!Number.isSafeInteger(parsed.byteOffset) || parsed.byteOffset < 0
        || !Number.isSafeInteger(parsed.lineCount) || parsed.lineCount < 0) {
      throw new Error('invalid traces checkpoint offsets');
    }
    return {
      version: 1,
      inode: typeof parsed.inode === 'number' ? parsed.inode : undefined,
      dev: typeof parsed.dev === 'number' ? parsed.dev : undefined,
      byteOffset: parsed.byteOffset,
      lineCount: parsed.lineCount,
      headerBytes: Number.isSafeInteger(parsed.headerBytes) && parsed.headerBytes >= 0 ? parsed.headerBytes : 0,
      headerHash: typeof parsed.headerHash === 'string' ? parsed.headerHash : null,
      lastSession: typeof parsed.lastSession === 'string' ? parsed.lastSession : null,
      lastSeq: Number.isSafeInteger(parsed.lastSeq) ? parsed.lastSeq : 0,
      episode: parsed.episode ? normalizeEpisodeBinding(parsed.episode) : null,
    };
  } finally {
    await handle.close();
  }
}

export async function writeCheckpoint(checkpointPath, cursor) {
  const target = resolve(checkpointPath);
  const parent = dirname(target);
  try {
    const existing = await lstat(target);
    if (existing.isSymbolicLink()) throw new Error('refusing symlink checkpoint target');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }

  const tmp = `${target}.${randomBytes(12).toString('hex')}.tmp`;
  const payload = JSON.stringify({
    version: 1,
    inode: cursor.inode,
    dev: cursor.dev,
    byteOffset: cursor.byteOffset,
    lineCount: cursor.lineCount,
    headerBytes: cursor.headerBytes ?? 0,
    headerHash: cursor.headerHash ?? null,
    lastSession: cursor.lastSession ?? null,
    lastSeq: cursor.lastSeq ?? 0,
    episode: cursor.episode ?? null,
    updatedAtMs: Date.now(),
  }) + '\n';

  let file;
  try {
    file = await open(tmp, 'wx', 0o600);
    await file.writeFile(payload, 'utf8');
    await file.sync();
    await file.close();
    file = null;
    await rename(tmp, target);
    const dirHandle = await open(parent, 'r');
    try { await dirHandle.sync(); } finally { await dirHandle.close(); }
  } finally {
    await file?.close().catch(() => {});
    await unlink(tmp).catch(() => {});
  }
}

function buildSinkFromConfig(config, fetchImpl, sinkOptions, knownSecrets) {
  let tokenProvider;
  if (config.authMode === 'service-jwt') {
    const provider = createServiceTokenProvider({
      issuer: config.issuer,
      clientId: config.clientId,
      resource: config.resource,
      scopes: config.scopes,
      loadSigningKey: config.loadSigningKey,
      ...(fetchImpl ? { fetch: fetchImpl } : {}),
    });
    tokenProvider = async ({ forceRefresh }) => {
      const token = await provider({ forceRefresh });
      knownSecrets.add(token);
      return token;
    };
  } else {
    knownSecrets.add(config.token);
    tokenProvider = config.token;
  }
  return createTracesSink({
    baseUrl: config.baseUrl,
    token: tokenProvider,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
    ...sinkOptions,
  });
}

export class WireLogTracesShipper {
  #sink;
  #cursor = null;
  #cursorLoaded = false;
  #pendingCommit = null;
  #inFlight = null;
  #timer = null;
  #running = false;
  #episode = null;
  #episodeExplicit = false;
  #sessionEpisodes = new Map();
  #knownSecrets = new Set();

  constructor({
    wireLogPath,
    checkpointPath,
    env = process.env,
    config,
    sink,
    fetch: fetchImpl,
    sinkOptions = {},
    appId = 'craftmax',
    episode = null,
    batchSize = 100,
    pollMs = 1000,
    onError = () => {},
  }) {
    if (typeof wireLogPath !== 'string' || !wireLogPath.length) {
      throw new Error('wireLogPath is required');
    }
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 250) {
      throw new Error('invalid batchSize');
    }
    if (!Number.isSafeInteger(pollMs) || pollMs < 10) {
      throw new Error('invalid pollMs');
    }
    this.wireLogPath = resolve(wireLogPath);
    this.checkpointPath = resolve(checkpointPath ?? `${this.wireLogPath}.traces.cursor.json`);
    this.appId = appId;
    this.batchSize = batchSize;
    this.pollMs = pollMs;
    this.onError = onError;
    this.#episode = normalizeEpisodeBinding(episode);
    this.#episodeExplicit = episode !== null && episode !== undefined;

    if (sink) {
      this.config = config ?? { enabled: true, authMode: 'custom' };
      this.enabled = true;
      this.#sink = sink;
    } else {
      this.config = config ?? resolveTracesConfig(env);
      this.enabled = Boolean(this.config.enabled);
      this.#sink = this.enabled ? buildSinkFromConfig(this.config, fetchImpl, sinkOptions, this.#knownSecrets) : null;
    }
  }

  get episode() {
    return this.#episode;
  }

  setEpisode(episode) {
    this.#episode = normalizeEpisodeBinding(episode);
    this.#episodeExplicit = true;
  }

  bindBridge(bridge) {
    if (bridge?.episode) this.setEpisode(bridge.episode);
    const onEpisode = episode => this.setEpisode(episode);
    bridge.on('episode', onEpisode);
    return () => bridge.off('episode', onEpisode);
  }

  #episodeForSession(session) {
    if (this.#sessionEpisodes.has(session)) {
      return this.#sessionEpisodes.get(session);
    }
    const assigned = this.#episode;
    if (this.#sessionEpisodes.size >= 64) {
      const oldest = this.#sessionEpisodes.keys().next().value;
      this.#sessionEpisodes.delete(oldest);
    }
    this.#sessionEpisodes.set(session, assigned);
    return assigned;
  }

  async shipOnce({ signal } = {}) {
    if (!this.enabled) {
      return { enabled: false, shipped: 0, batches: 0, byteOffset: 0, lineCount: 0 };
    }
    if (this.#inFlight) return this.#inFlight;
    this.#inFlight = this.#drain(signal)
      .catch(error => {
        throw sanitizeTracesError(error, this.#knownSecrets);
      })
      .finally(() => {
        this.#inFlight = null;
      });
    return this.#inFlight;
  }

  async #commitBatch(count, cursor, signal) {
    this.#pendingCommit = { count, cursor };
    await this.#sink.flush({ signal });
    this.#pendingCommit = null;
    this.#cursor = cursor;
    await writeCheckpoint(this.checkpointPath, this.#cursor);
  }

  async #drain(signal) {
    if (!this.#cursorLoaded) {
      this.#cursor = await readCheckpoint(this.checkpointPath);
      this.#cursorLoaded = true;
      if (!this.#episodeExplicit && this.#cursor?.episode) {
        this.#episode = this.#cursor.episode;
      }
      if (this.#cursor?.lastSession && this.#cursor.episode) {
        this.#sessionEpisodes.set(this.#cursor.lastSession, this.#cursor.episode);
      }
    }

    let shipped = 0;
    let batches = 0;

    // If a prior flush threw, createTracesSink retained those events in memory.
    // Flush and commit them before reading disk again so retries never duplicate.
    if (this.#pendingCommit !== null) {
      const pending = this.#pendingCommit;
      await this.#sink.flush({ signal });
      this.#pendingCommit = null;
      this.#cursor = pending.cursor;
      await writeCheckpoint(this.checkpointPath, this.#cursor);
      shipped += pending.count;
      batches += 1;
    }

    let handle;
    try {
      handle = await open(this.wireLogPath, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
    } catch (error) {
      if (error?.code === 'ENOENT') {
        return {
          enabled: true,
          shipped,
          batches,
          byteOffset: this.#cursor?.byteOffset ?? 0,
          lineCount: this.#cursor?.lineCount ?? 0,
        };
      }
      throw error;
    }

    try {
      const stat = await handle.stat();
      if (!stat.isFile()) throw new Error('wire log path must be a regular file');

      let byteOffset = this.#cursor?.byteOffset ?? 0;
      let lineCount = this.#cursor?.lineCount ?? 0;
      let lastSession = this.#cursor?.lastSession ?? null;
      let lastSeq = this.#cursor?.lastSeq ?? 0;
      let headerBytes = this.#cursor?.headerBytes ?? 0;
      let headerHash = this.#cursor?.headerHash ?? null;

      const rotated = this.#cursor !== null
        && this.#cursor.inode !== undefined
        && this.#cursor.dev !== undefined
        && (stat.ino !== this.#cursor.inode || stat.dev !== this.#cursor.dev);
      let truncated = stat.size < byteOffset;

      // Also detect truncate-and-regrow on the same inode via header SHA-256 fingerprint.
      if (!rotated && !truncated && byteOffset > 0 && headerBytes > 0 && headerHash) {
        const currentHeader = await readHeaderFingerprint(handle, stat.size, headerBytes);
        if (currentHeader.headerBytes !== headerBytes || currentHeader.headerHash !== headerHash) {
          truncated = true;
        }
      }

      if (rotated || truncated) {
        byteOffset = 0;
        lineCount = 0;
        lastSession = null;
        lastSeq = 0;
        const freshHeader = await readHeaderFingerprint(handle, stat.size);
        headerBytes = freshHeader.headerBytes;
        headerHash = freshHeader.headerHash;
        this.#cursor = {
          version: 1,
          inode: stat.ino,
          dev: stat.dev,
          byteOffset: 0,
          lineCount: 0,
          headerBytes,
          headerHash,
          lastSession: null,
          lastSeq: 0,
          episode: this.#episode,
        };
        await writeCheckpoint(this.checkpointPath, this.#cursor);
      } else if (stat.size > 0 && (!headerHash || headerBytes < Math.min(stat.size, HEADER_FINGERPRINT_BYTES))) {
        const freshHeader = await readHeaderFingerprint(handle, stat.size);
        headerBytes = freshHeader.headerBytes;
        headerHash = freshHeader.headerHash;
      }

      while (byteOffset < stat.size) {
        if (signal?.aborted) throw signal.reason ?? new DOMException('Aborted', 'AbortError');
        const toRead = Math.min(MAX_READ_CHUNK_BYTES, stat.size - byteOffset);
        const buf = Buffer.alloc(toRead);
        let filled = 0;
        while (filled < toRead) {
          const { bytesRead } = await handle.read(buf, filled, toRead - filled, byteOffset + filled);
          if (!bytesRead) break;
          filled += bytesRead;
        }
        if (!filled) break;

        const slice = buf.subarray(0, filled);
        const records = [];
        let pos = 0;
        while (pos < slice.length) {
          const nl = slice.indexOf(0x0a, pos);
          if (nl === -1) break; // Incomplete trailing line; keep offset before it until newline lands.
          const lineEndOffset = byteOffset + nl + 1;
          const rawLine = slice.subarray(pos, nl).toString('utf8').trim();
          pos = nl + 1;
          records.push({ rawLine, lineEndOffset });
        }

        if (!records.length) {
          // Only a partial trailing line exists beyond byteOffset; wait for completion.
          break;
        }

        for (let idx = 0; idx < records.length; idx += this.batchSize) {
          const chunk = records.slice(idx, idx + this.batchSize);
          let batchEvents = 0;
          let batchLines = 0;
          let batchEndOffset = byteOffset;
          let batchLastSession = lastSession;
          let batchLastSeq = lastSeq;
          let batchEpisode = this.#episode;

          const flushAcceptedPrefix = async () => {
            if (batchEvents <= 0) return;
            const prefixCursor = {
              version: 1,
              inode: stat.ino,
              dev: stat.dev,
              byteOffset: batchEndOffset,
              lineCount: lineCount + batchLines,
              headerBytes,
              headerHash,
              lastSession: batchLastSession,
              lastSeq: batchLastSeq,
              episode: batchEpisode,
            };
            await this.#commitBatch(batchEvents, prefixCursor, signal);
            shipped += batchEvents;
            batches += 1;
            byteOffset = batchEndOffset;
            lineCount += batchLines;
            lastSession = batchLastSession;
            lastSeq = batchLastSeq;
            batchEvents = 0;
            batchLines = 0;
          };

          for (const item of chunk) {
            if (!item.rawLine) {
              batchLines += 1;
              batchEndOffset = item.lineEndOffset;
              continue;
            }
            const row = JSON.parse(item.rawLine);
            const rowEpisode = this.#episodeForSession(row.session);
            const event = mapWireLogRecordToTraceEvent(row, {
              appId: this.appId,
              episode: rowEpisode,
            });
            let accepted = this.#sink.record(event);
            if (!accepted && batchEvents > 0) {
              // Flush accepted prefix first so sink capacity limits never wedge retries.
              await flushAcceptedPrefix();
              accepted = this.#sink.record(event);
            }
            if (!accepted) throw new Error('traces sink refused event');
            batchEvents += 1;
            batchLines += 1;
            batchEndOffset = item.lineEndOffset;
            batchLastSession = row.session;
            batchLastSeq = row.seq;
            batchEpisode = rowEpisode;
          }

          if (batchEvents > 0) {
            await flushAcceptedPrefix();
          } else if (batchLines > 0) {
            byteOffset = batchEndOffset;
            lineCount += batchLines;
            this.#cursor = {
              version: 1,
              inode: stat.ino,
              dev: stat.dev,
              byteOffset,
              lineCount,
              headerBytes,
              headerHash,
              lastSession,
              lastSeq,
              episode: this.#episode,
            };
            await writeCheckpoint(this.checkpointPath, this.#cursor);
          }
        }
      }

      return { enabled: true, shipped, batches, byteOffset, lineCount };
    } finally {
      await handle.close();
    }
  }

  start() {
    if (!this.enabled || this.#running) return;
    this.#running = true;
    const tick = async () => {
      try {
        await this.shipOnce();
      } catch (error) {
        try { this.onError(error); } catch { /* ignore observer errors */ }
      }
      if (this.#running) {
        this.#timer = setTimeout(tick, this.pollMs);
        this.#timer.unref?.();
      }
    };
    this.#timer = setTimeout(tick, 0);
    this.#timer.unref?.();
  }

  async stop({ flush = true, signal } = {}) {
    this.#running = false;
    clearTimeout(this.#timer);
    this.#timer = null;
    if (this.#inFlight) {
      await this.#inFlight.catch(() => {});
    }
    if (flush && this.enabled) {
      await this.shipOnce({ signal });
    }
  }
}
