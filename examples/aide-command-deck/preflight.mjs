// Read-only launch checks. Never request a workspace inference lease.
import { readFileSync } from 'node:fs';
import { connect, isIP } from 'node:net';
import { connect as connectTLS } from 'node:tls';

export function modelFiles(env, read = path => readFileSync(path, 'utf8')) {
  const files = {};
  for (const [role, key] of [['Speaker', 'AIDE_SPEAKER_MODEL_CONFIG'], ['Factory', 'AIDE_BUILDER_MODEL_CONFIG']]) {
    const path = env[key];
    if (!path) throw Error(`${role} requires explicit ${key}; refusing local /inference fallback`);
    let config;
    try { config = JSON.parse(read(path)); } catch { throw Error(`${role} model config is missing, unreadable or invalid JSON; refusing local /inference fallback`); }
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw Error(`${role} model config must be a JSON object`);
    files[key] = path;
  }
  return files;
}

export function adapterURL(env) {
  const value = env.ADAPTER_URL ?? `ws://127.0.0.1:${env.ADAPTER_PORT ?? 25680}`;
  let url;
  try { url = new URL(value); } catch { throw Error('Invalid ADAPTER_URL'); }
  if (!['ws:', 'wss:'].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
      (url.protocol === 'ws:' && !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname))) throw Error('Invalid ADAPTER_URL');
  return url;
}

// TCP/TLS reachability, NOT an authenticated adapter connection (which would
// replace a live Connector). Adapter identity/authentication remain Connector's job.
export function probePaper(url, { timeoutMs = 500, dial = ({ tls, ...options }) => tls
  ? connectTLS({ ...options, servername: isIP(options.host) ? undefined : options.host }) : connect(options),
  setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  return new Promise((resolve, reject) => {
    let socket, timer, settled = false;
    const finish = ok => {
      if (settled) return;
      settled = true; clearTimer(timer); socket?.destroy();
      if (ok) resolve();
      else reject(Error(`Paper WebSocket endpoint unreachable (${timeoutMs} ms check); start Paper and check ADAPTER_URL/ADAPTER_PORT`));
    };
    try {
      const tls = url.protocol === 'wss:';
      socket = dial({ host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || (tls ? 443 : 80)), tls });
      socket.once(tls ? 'secureConnect' : 'connect', () => finish(true));
      socket.on('error', () => finish(false));
      socket.once('close', () => finish(false));
      timer = setTimer(() => finish(false), timeoutMs);
    } catch { finish(false); }
  });
}

// No audio or paid generation: this checks Realtime model access, not available
// balance or microphone quality. Never project a provider body, key or URL.
export async function probeVoice(env, { fetch = globalThis.fetch, timeoutMs = 1500,
  setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  if (!env.OPENAI_API_KEY) return null;
  const abort = new AbortController();
  let timer;
  try {
    const expired = new Promise((_, reject) => {
      timer = setTimer(() => { abort.abort(); reject(Error('timeout')); }, timeoutMs);
    });
    const response = await Promise.race([fetch('https://api.openai.com/v1/models/gpt-realtime', {
      headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}` }, redirect: 'error', signal: abort.signal,
    }), expired]);
    // The response body is intentionally not reflected, including errors.
    if (response.ok) { void response.body?.cancel().catch(() => {}); return null; }
    if (response.status === 401) { void response.body?.cancel().catch(() => {}); return 'Voice unavailable: OpenAI authentication failed (401)'; }
    if (response.status === 429) {
      // Only inspect the bounded provider error code/type, never its message.
      const readCode = async () => {
        const reader = response.body?.getReader();
        if (!reader) return '';
        const chunks = []; let size = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) return Buffer.concat(chunks).toString('utf8');
            size += value.length;
            if (size > 8192) return '';
            chunks.push(Buffer.from(value));
          }
        } finally { void reader.cancel().catch(() => {}); }
      };
      const payload = await Promise.race([readCode(), expired]);
      let error;
      try { if (payload.length <= 8192) error = JSON.parse(payload).error; } catch {}
      return [error?.code, error?.type].some(code => ['insufficient_quota', 'insufficient_credits', 'billing_hard_limit_reached'].includes(code))
        ? 'Voice unavailable: OpenAI credits exhausted'
        : 'Voice unavailable: OpenAI rate limited (429)';
    }
    void response.body?.cancel().catch(() => {});
    return 'Voice unavailable: OpenAI access check failed';
  } catch { return 'Voice unavailable: OpenAI access check could not complete'; }
  finally { clearTimer(timer); abort.abort(); }
}

export async function preflight(env, { read, paper = probePaper, voice = probeVoice } = {}) {
  modelFiles(env, read);
  await paper(adapterURL(env));
  return { voiceDiagnostic: await voice(env) };
}
