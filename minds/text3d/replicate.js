// Narrow hosted-provider adapter (CB-8): submit, poll with deadline, download GLB.
// Host-owned I/O only; never imported by the reducer. The token is held in a
// closure, sent only as an Authorization header and never logged or returned.
const API = 'https://api.replicate.com/v1';
const UA = 'craftmax-text3d/1.0 (+https://github.com/softmax-universe/craftmax)';
const JSON_CAP = 1 << 20;
// Replicate output hosts only: a prediction output can never redirect the fetcher.
const delivery = u => { try { const x = new URL(u); return x.protocol === 'https:' && !x.username && !x.password && !x.port && (x.hostname === 'replicate.delivery' || x.hostname.endsWith('.replicate.delivery')); } catch { return false; } };
export const ProviderError = (code, message) => Object.assign(new Error(message ?? code), { code });

async function readCapped(res, cap) {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > cap) {
    await res.body?.cancel().catch(() => {});
    throw ProviderError('size_cap', 'response exceeds byte cap');
  }
  const chunks = []; let n = 0;
  for await (const chunk of res.body ?? []) {
    n += chunk.length;
    if (n > cap) throw ProviderError('size_cap', 'response exceeds byte cap');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** @param {{token:string, fetch?:typeof fetch, sleep?:(ms:number)=>Promise<void>, now?:()=>number, pollMs?:number}} o */
export function createReplicateProvider({ token, fetch: f = globalThis.fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), now = Date.now, pollMs = 2000 } = {}) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(token)) throw ProviderError('no_token', 'REPLICATE_API_TOKEN required');
  const headers = { authorization: `Bearer ${token}`, 'user-agent': UA, 'content-type': 'application/json' };
  async function call(method, url, body, signal) {
    let res;
    try { res = await f(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal }); }
    catch (e) { throw ProviderError(signal?.aborted ? 'deadline' : 'network', 'provider request failed'); }
    const raw = await readCapped(res, JSON_CAP);
    if (!res.ok) throw ProviderError(res.status === 402 || res.status === 429 ? 'quota' : 'http_' + res.status, `provider status ${res.status}`);
    try { return JSON.parse(raw.toString('utf8')); } catch { throw ProviderError('bad_response', 'provider returned non-JSON'); }
  }
  const view = p => ({ id: p.id, status: p.status, output: p.output ?? null, error: typeof p.error === 'string' ? p.error.slice(0, 200) : null, predict_time: Number.isFinite(p.metrics?.predict_time) ? p.metrics.predict_time : null });
  return {
    name: 'replicate',
    /** Pinned model version + JSON input. Only the request body leaves the host. */
    async submit({ version, input }, deadlineAt) {
      if (!/^[0-9a-f]{64}$/.test(version) || !input || typeof input !== 'object') throw ProviderError('bad_args');
      if (!Number.isFinite(deadlineAt) || deadlineAt <= now()) throw ProviderError('deadline');
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), Math.min(15000, deadlineAt - now()));
      let p;
      try { p = await call('POST', `${API}/predictions`, { version, input }, ctl.signal); }
      finally { clearTimeout(timer); }
      if (typeof p.id !== 'string' || !/^[a-z0-9]{8,40}$/.test(p.id)) throw ProviderError('bad_response', 'missing prediction id');
      return view(p);
    },
    /** Polls until a terminal status or `deadlineAt` (epoch ms); cancels on timeout. */
    async poll(id, deadlineAt) {
      if (!/^[a-z0-9]{8,40}$/.test(id)) throw ProviderError('bad_args');
      if (!Number.isFinite(deadlineAt)) throw ProviderError('bad_args', 'finite deadline required');
      try {
        for (;;) {
          const left = deadlineAt - now();
          if (left <= 0) throw ProviderError('deadline', 'prediction deadline exceeded');
          const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), Math.min(left, 15000));
          let p; try { p = view(await call('GET', `${API}/predictions/${id}`, undefined, ctl.signal)); } finally { clearTimeout(timer); }
          if (['succeeded', 'failed', 'canceled'].includes(p.status)) return p;
          await sleep(Math.min(pollMs, Math.max(0, deadlineAt - now())));
        }
      } catch (error) {
        // Any failed observation can leave billed work running, not only expiry.
        // Cancellation has its own short deadline and cannot mask the cause.
        const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 1000);
        try { await call('POST', `${API}/predictions/${id}/cancel`, undefined, ctl.signal).catch(() => {}); }
        finally { clearTimeout(timer); }
        throw error;
      }
    },
    /** Authorization is deliberately not sent to the delivery host. */
    async download(url, { maxBytes, deadlineAt }) {
      if (!Number.isFinite(deadlineAt)) throw ProviderError('bad_args', 'finite deadline required');
      if (deadlineAt <= now()) throw ProviderError('deadline');
      if (!delivery(url) || !Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw ProviderError('bad_url', 'output host not allowed');
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), Math.max(1, deadlineAt - now()));
      try {
        let res;
        try { res = await f(url, { headers: { 'user-agent': UA }, redirect: 'error', signal: ctl.signal }); }
        catch { throw ProviderError(ctl.signal.aborted ? 'deadline' : 'network', 'download failed'); }
        if (!res.ok) throw ProviderError('http_' + res.status);
        return await readCapped(res, maxBytes);
      } finally { clearTimeout(timer); }
    },
  };
}
