// Resumable Softmax Traces v2 shipping adapter over CraftMax's redacted wire-log.mjs JSONL.
// Persists atomic 0600 byte/line checkpoints after sink flush; never logs credentials or raw secrets.
import { constants } from 'node:fs';
import { lstat, open, rename, unlink } from 'node:fs/promises';
import { createHash, randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { createTracesSink, parseEpisodeBinding, sanitizeTracesError } from '@softmax-universe/traces-sdk';
import { buildModelSpan, deriveOtelTraceId, deriveSpanId } from '@softmax-universe/traces-sdk/otel';
import { createServiceTokenProviderFromEnv } from '@softmax-universe/identity/service';
import { validateRecord } from './wire-log.mjs';

export { sanitizeTracesError };

const DEFAULT_IDENTITY_ISSUER = 'https://identity.softmax.com';
const DEFAULT_SCOPES = Object.freeze(['traces:ingest']);
const REMOVED_TRACES_ENV_KEYS = Object.freeze([
  'TRACES_IDENTITY_ISSUER',
  'TRACES_SERVICE_PRIVATE_JWK_PATH',
  'TRACES_SERVICE_PRIVATE_KEY_PEM_PATH',
  'TRACES_SERVICE_KEY_ALG',
]);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const MAX_CHECKPOINT_BYTES = 65_536;
const MAX_READ_CHUNK_BYTES = 2 * 1024 * 1024;
const HEADER_FINGERPRINT_BYTES = 256;

function toSafeTracesError(error) {
  const safe = sanitizeTracesError(error, { operation: 'flush' });
  const err = new Error(safe.message);
  err.name = safe.status !== undefined ? 'TracesApiError' : 'TracesError';
  if (safe.code !== undefined) err.code = safe.code;
  if (safe.status !== undefined) err.status = safe.status;
  if (safe.retryable !== undefined) err.retryable = safe.retryable;
  if (safe.requestId !== undefined) err.requestId = safe.requestId;
  return err;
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

/**
 * Resolve traces shipping auth from canonical environment variables.
 * - Fails closed on partial or conflicting `TRACES_SERVICE_*` configuration.
 * - Fails closed when legacy `TRACES_INGEST_TOKEN` is set without service-JWT authentication.
 * - Returns `{ enabled: false, authMode: 'none' }` when `TRACES_BASE_URL` or service-JWT creds are unset.
 */
export function resolveTracesConfig(env = process.env, { fetch: fetchImpl } = {}) {
  for (const key of REMOVED_TRACES_ENV_KEYS) {
    if (env?.[key] !== undefined) {
      throw new Error(`${key} is unsupported; use canonical IDENTITY_ISSUER and TRACES_SERVICE_* env vars`);
    }
  }
  const baseUrlRaw = trimEnv(env, 'TRACES_BASE_URL');
  const baseUrl = baseUrlRaw ? validateHttpEndpoint(baseUrlRaw, 'TRACES_BASE_URL') : '';
  const defaultResource = baseUrl ? new URL(baseUrl).origin : undefined;

  const tokenProvider = createServiceTokenProviderFromEnv({
    prefix: 'TRACES_SERVICE',
    env,
    defaultIssuer: DEFAULT_IDENTITY_ISSUER,
    ...(defaultResource ? { defaultResource } : {}),
    defaultScopes: DEFAULT_SCOPES,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });

  if (tokenProvider) {
    if (!baseUrl) {
      throw new Error('TRACES_BASE_URL is required when traces service JWT is configured');
    }
    return {
      enabled: true,
      authMode: 'service-jwt',
      baseUrl,
      token: tokenProvider,
    };
  }

  if (trimEnv(env, 'TRACES_INGEST_TOKEN')) {
    throw new Error('TRACES_INGEST_TOKEN is unsupported; use canonical IDENTITY_ISSUER and TRACES_SERVICE_* env vars');
  }

  return { enabled: false, authMode: 'none' };
}

export function normalizeEpisodeBinding(episode) {
  const parsed = parseEpisodeBinding(episode, { strict: true });
  if (!parsed) return null;
  return Object.freeze({
    appId: parsed.appId,
    traceId: parsed.traceId,
    otelTraceId: parsed.otelTraceId ?? deriveOtelTraceId(parsed.traceId),
  });
}

const HUMAN_INPUT_METHODS = new Set(['mc.heard', 'menu.chosen', 'villager.clicked']);

/** Map one validated wire-log.mjs JSONL record into a canonical Softmax Traces v2 event. */
export function mapWireLogRecordToTraceEvent(row, { appId = 'craftmax', episode = row?.episode ?? null } = {}) {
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

function buildSinkFromConfig(config, fetchImpl, sinkOptions) {
  return createTracesSink({
    baseUrl: config.baseUrl,
    token: config.token,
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
      this.config = config ?? resolveTracesConfig(env, { fetch: fetchImpl });
      this.enabled = Boolean(this.config.enabled);
      this.#sink = this.enabled ? buildSinkFromConfig(this.config, fetchImpl, sinkOptions) : null;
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

  async shipOnce({ signal, maxChunks = Infinity } = {}) {
    if (!this.enabled) {
      return { enabled: false, shipped: 0, batches: 0, byteOffset: 0, lineCount: 0 };
    }
    if (this.#inFlight) return this.#inFlight;
    this.#inFlight = this.#drain(signal, maxChunks)
      .catch(error => {
        throw toSafeTracesError(error);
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

  async #drain(signal, maxChunks) {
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
          complete: true,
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

      let tornTail = false;
      for (let chunksRead = 0; byteOffset < stat.size && chunksRead < maxChunks; chunksRead++) {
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
          // A closed archive can end with a torn record. Keep its bytes on disk.
          tornTail = byteOffset + filled === stat.size;
          if (!tornTail) throw new Error('wire log record exceeds the read limit');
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
            let row;
            let hasRecordedEpisode;
            let rowEpisode;
            let event;
            try {
              row = JSON.parse(item.rawLine);
              hasRecordedEpisode = Object.hasOwn(row, 'episode');
              rowEpisode = hasRecordedEpisode ? row.episode : this.#episodeForSession(row.session);
              event = mapWireLogRecordToTraceEvent(row, {
                appId: this.appId,
                episode: rowEpisode,
              });
            } catch (error) {
              // The sink already holds the earlier rows: commit them before reporting this one.
              // A failed flush stays in #pendingCommit, so the next call retries it first.
              await flushAcceptedPrefix().catch(() => {});
              throw error;
            }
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
            // Only the legacy per-session assignment belongs in a cursor.
            batchEpisode = hasRecordedEpisode ? null : rowEpisode;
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

      return { enabled: true, complete: byteOffset === stat.size || tornTail, shipped, batches, byteOffset, lineCount };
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
