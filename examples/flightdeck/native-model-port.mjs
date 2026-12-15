/** Explicit host-side live provider composition. No fake/recorded fallback and
 * no credentials in native prompts, argv or guest state. Custom hosts may supply
 * their existing modelPort instead. Uses the existing bounded SSE + usage port. */
export async function nativeModelPortFromConfig({ env = process.env, fetchImpl = fetch, usageLogger } = {}) {
  const [{ createModelPort }, { streamingModelBackend }] = await Promise.all([
    import('../../minds/model-port/port.js'), import('../../connector/model-stream.mjs'),
  ]);
  // Custom adapters remain host-owned: inject modelPort rather than importing an
  // arbitrary module into the statically reviewed product closure.
  if (env.CRAFTMAX_MODEL_ADAPTER) throw Error('Inject a host-configured modelPort for custom adapters');
  const model = env.LLM_MODEL ?? env.OPENAI_MODEL;
  if (!env.OPENAI_API_KEY || !model) throw Error('Native product requires OPENAI_API_KEY and LLM_MODEL (or an explicit live model adapter)');
  const base = (env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '');
  const provider = streamingModelBackend({ url: `${base}/chat/completions`, model,
    headers: { authorization: `Bearer ${env.OPENAI_API_KEY}` }, fetchImpl,
    provider: new URL(base).hostname === 'openrouter.ai' ? 'openrouter' : new URL(base).hostname === 'api.openai.com' ? 'openai' : 'openai-compatible',
    // The backend scopes this to Fast/Face requests, never Slow/Factory.
    ultraFast: env.CRAFTMAX_ULTRA_FAST === '1',
    inactivityTimeoutMs: 30_000, maxWallMs: 120_000 });
  // Strict provider schemas require every property. Null represents omission
  // on that wire, while the guest and model-port also accept absent text fields.
  const backend = { ...provider, stream(request, options) {
    return provider.stream({ ...request,
      reasoningEffort: request.purpose === 'native-minecraft-plan'
        ? (env.CRAFTMAX_NATIVE_REASONING_EFFORT ?? request.reasoningEffort ?? 'low') : request.reasoningEffort, schema: {
      ...request.schema, ...(['native-fast-concierge', 'native-factory-skill'].includes(request.purpose) ? {} : {required: Object.keys(request.schema.properties)}),
    } }, options);
  } };
  const port = createModelPort({ mode: 'live', backend, usageLogger, inactivityTimeoutMs: 30_000, maxWallMs: 120_000, maxRetries: 2 });
  return Object.assign(port, {
    // Actual authenticated completion, not a public models list or socket check.
    async probe() {
      try {
        const response = await fetchImpl(`${base}/chat/completions`, { method: 'POST', redirect: 'error',
          headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, 'content-type': 'application/json' },
          signal: AbortSignal.timeout(2000), body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Hi' }],
            [/^(openai\/)?(gpt-[56]|o[134])/.test(model) ? 'max_completion_tokens' : 'max_tokens']: 1 }) });
        const status = response.status;
        await response.body?.cancel();
        return [401, 403].includes(status) ? 'credential_rejected' : response.ok ? 'authenticated' : 'unavailable';
      } catch { return 'unavailable'; }
    },
  });
}
// Host-side projection of coglet #783 BrowserHealthReport. Advisory, not admission.
import { performance } from 'node:perf_hooks';
export const AUTHENTICATED_PROBE_TTL_MS = 5000;
export function authenticatedProbeCache({ clock = () => performance.now() } = {}) {
  let sample, pending;
  return {
    invalidate() { sample = undefined; pending = undefined; },
    async observe(key, probe) {
      const now = clock();
      if (sample?.key === key && now >= sample.at && now - sample.at < AUTHENTICATED_PROBE_TTL_MS) return sample.result;
      if (pending?.key === key) return pending.promise;
      const entry = { key };
      entry.promise = Promise.resolve().then(probe).catch(() => 'unavailable').then(result => {
        const typed = ['authenticated', 'credential_rejected', 'unavailable'].includes(result) ? result : 'unavailable';
        if (pending === entry) { sample = { key, at: clock(), result: typed }; pending = undefined; }
        return typed;
      });
      pending = entry;
      return entry.promise;
    },
  };
}
export function dependencyHealth(dependencies, inference_route, inference_status = 'unchecked') {
  return { status: Object.values(dependencies).every(value => value === 'ready') && inference_status === 'authenticated' ? 'ready' : 'degraded',
    dependencies, inference_route, inference_status };
}