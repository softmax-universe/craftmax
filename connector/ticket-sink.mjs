// Vendor-neutral capability-gap tickets. No automatic retries of uncertain POSTs.
import { open, readFile, mkdir, rmdir, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const fields = ['dedupe_key', 'gap_kind', 'target_repo', 'player_request', 'missing_ops', 'advertised_ops', 'body_kind', 'summary', 'created_at'];
const repoPattern = /^[A-Za-z0-9][A-Za-z0-9_-]*\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const hash = key => createHash('sha256').update(key).digest('hex');
const boundedKey = key => key.length <= 512 ? key : `craftmax:gap:sha256-${hash(key)}`;
const queues = new Map();
function serial(key, work) {
  const next = (queues.get(key) ?? Promise.resolve()).catch(() => {}).then(work);
  queues.set(key, next);
  return next.finally(() => { if (queues.get(key) === next) queues.delete(key); });
}
export function validateTicket(ticket) {
  if (!object(ticket) || Object.keys(ticket).length !== fields.length || fields.some(k => !Object.hasOwn(ticket, k))) throw Error('invalid ticket fields');
  for (const [key, max] of [['dedupe_key', 512], ['target_repo', 200], ['player_request', 16000], ['body_kind', 64], ['summary', 256]]) {
    if (!text(ticket[key], max)) throw Error(`invalid ticket ${key}`);
  }
  if (!repoPattern.test(ticket.target_repo)) throw Error('invalid ticket target_repo');
  if (!['missing_capability', 'synthesis_failed'].includes(ticket.gap_kind)) throw Error('invalid ticket gap_kind');
  for (const key of ['missing_ops', 'advertised_ops']) {
    const ops = ticket[key];
    if (!Array.isArray(ops) || ops.length > 1024 || Array.from(ops).some(op => !text(op, 128) || !/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(op)) || new Set(ops).size !== ops.length) throw Error(`invalid ticket ${key}`);
  }
  if (typeof ticket.created_at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(ticket.created_at) || !Number.isFinite(Date.parse(ticket.created_at)) || new Date(ticket.created_at).toISOString() !== ticket.created_at.replace(/Z$/, ticket.created_at.includes('.') ? 'Z' : '.000Z')) throw Error('invalid ticket created_at');
  return structuredClone(ticket);
}
function endpoint(value) {
  const url = new URL(value);
  if (url.username || url.password || url.hash || !['http:', 'https:'].includes(url.protocol) || (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) throw Error('ticket endpoint requires HTTPS (or loopback HTTP) without URL credentials');
  return url.href;
}
function receipt(value) {
  if (!object(value) || !text(value.ticket_id, 512) || !(value.url === null || text(value.url, 4096)) || !['created', 'duplicate'].includes(value.status)) throw Error('invalid ticket receipt');
  if (value.url !== null) {
    const u = new URL(value.url);
    if (!['https:', 'http:', 'file:'].includes(u.protocol) || u.username || u.password) throw Error('invalid ticket receipt URL');
  }
  return { ticket_id: value.ticket_id, url: value.url, status: value.status };
}
function credential(envVar) {
  if (!envVar) return {};
  const value = process.env[envVar];
  if (!value || /[\r\n]/.test(value)) throw Error('ticket credential unavailable');
  return { Authorization: `Bearer ${value}` };
}
async function jsonRequest(url, options, timeoutMs, fetchImpl = globalThis.fetch) {
  let response;
  try {
    response = await fetchImpl(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) { await response.body?.cancel(); throw Error('HTTP'); }
    const chunks = []; let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 2_097_152) throw Error('response too large');
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    // Neither vendor error bodies nor credential-bearing URLs reach logs/errors.
    throw Error(`ticket request failed${response ? ` (HTTP ${response.status})` : ''}; outcome may be uncertain`);
  }
}
function factoryRecordFor(ticket, record) {
  return record ?? { id: `gap-${hash(ticket.dedupe_key).slice(0, 20)}-1`, dedupe_key: ticket.dedupe_key,
    gap_kind: ticket.gap_kind, gap: { kind: ticket.gap_kind, missingOps: ticket.missing_ops, targetRepo: ticket.target_repo },
    request: ticket.player_request, worldSummary: {}, advertisedOps: ticket.advertised_ops,
    missingOps: ticket.missing_ops, status: 'submitting' };
}
async function syncJournal(filename) {
  // A visible row may follow a failed fsync. Both created and duplicate receipts
  // must confirm the journal and every potentially newly-created parent entry.
  for (let entry = filename;; entry = path.dirname(entry)) {
    const fd = await open(entry, 'r');
    try { await fd.sync(); } finally { await fd.close(); }
    if (entry === path.dirname(entry)) break;
  }
}
async function fileSubmit(filename, ticket, factoryRecord, resolvedTicketIds = []) {
  await mkdir(path.dirname(filename), { recursive: true });
  const lock = `${filename}.lock`, deadline = performance.now() + 10000;
  while (true) {
    try { await mkdir(lock); break; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (performance.now() >= deadline) throw Error('ticket file locked; inspect stale lock before retry');
      await sleep(20);
    }
  }
  try {
    let contents = '';
    try { contents = await readFile(filename, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    // Fail closed on corruption, including an interrupted trailing record.
    if (contents && !contents.endsWith('\n')) throw Error('incomplete ticket JSONL record');
    for (const line of contents.split('\n').filter(Boolean)) {
      const row = JSON.parse(line);
      if (typeof row.dedupe_key === 'string' && boundedKey(row.dedupe_key) === boundedKey(ticket.dedupe_key)
          && !resolvedTicketIds.includes(String(row.id ?? row.ticket_id))) {
        await syncJournal(filename);
        // Pre-consolidation file journals used id/missingOps/request. Preserve
        // their identity without rewriting the journal or dispatching again.
        if (row.ticket_id === undefined && ['string', 'number'].includes(typeof row.id)
            && Object.hasOwn(row, 'request') && Array.isArray(row.missingOps)
            && ['missing_capability', 'synthesis_failed'].includes(row.gap_kind)) {
          return receipt({ ticket_id: String(row.id), url: row.url ?? null, status: 'duplicate' });
        }
        return receipt({ ...row, status: 'duplicate' });
      }
    }
    const result = { ticket_id: factoryRecord?.id ?? randomUUID(), url: factoryRecord ? null : pathToFileURL(filename).href, status: 'created' };
    const fd = await open(filename, 'a', 0o600);
    try { await fd.writeFile(`${JSON.stringify(factoryRecord ?? { ...ticket, ...result })}\n`); await fd.sync(); }
    finally { await fd.close(); }
    await syncJournal(filename);
    return result;
  } finally { await rmdir(lock); }
}

/** Returns { submit(ticket): Promise<{ticket_id, url, status}> }.
 * webhook receivers must persist Idempotency-Key for cross-process/restart dedupe.
 * GitHub list/create is serialized here, not an atomic distributed transaction.
 */
export function createTicketSink(config, { fetchImpl = globalThis.fetch } = {}) {
  const legacyWebhook = config?.type === 'webhook';
  const legacyFile = config?.type === 'file';
  if (legacyWebhook || legacyFile) config = { ...config, kind: config.type };
  if (!object(config) || !['file', 'webhook', 'github'].includes(config.kind)) throw Error('invalid ticket sink kind');
  const { kind, timeoutMs = 10000 } = config;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw Error('invalid ticket timeout');
  let destination, send, preflight = () => {};
  if (kind === 'file') {
    if (!text(config.path, 4096)) throw Error('ticket file path required');
    destination = path.resolve(config.path);
    send = (ticket, record, _beforeWrite, resolvedTicketIds) => fileSubmit(destination, ticket,
      legacyFile ? factoryRecordFor(ticket, record) : undefined, resolvedTicketIds);
  } else if (kind === 'webhook') {
    destination = endpoint(config.url);
    if (config.bearerEnv !== undefined && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(config.bearerEnv)) throw Error('invalid bearer env name');
    const legacyHeaders = legacyWebhook ? Object.fromEntries(new Headers(config.headers).entries()) : {};
    const requestHeaders = (ticket, record) => {
      const headers = new Headers(legacyHeaders);
      if (!legacyWebhook || !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
      for (const [key, value] of Object.entries(credential(config.bearerEnv))) headers.set(key, value);
      headers.set('Idempotency-Key', legacyWebhook ? record?.dedupe_key ?? ticket.dedupe_key : hash(ticket.dedupe_key));
      return headers;
    };
    preflight = (ticket, record) => { requestHeaders(ticket, record); };
    send = async (ticket, factoryRecord, _beforeWrite, resolvedTicketIds) => {
      // A resolved capability can disappear again. Give that new lifecycle its
      // own receiver idempotency identity, stable across restarts and retries.
      // Initial deliveries retain the exact pre-consolidation wire identity.
      const lifecycleKey = resolvedTicketIds.length ? `craftmax:gap:cycle-${hash(JSON.stringify([ticket.dedupe_key, [...resolvedTicketIds].sort()]))}` : null;
      if (lifecycleKey) ticket = { ...ticket, dedupe_key: lifecycleKey };
      // Old Factory receivers consume the durable record and return {id, url?}.
      // Keep that exchange inside this sink, not a second transport in policy.
      const record = { ...factoryRecordFor(ticket, factoryRecord), ...(lifecycleKey ? { dedupe_key: lifecycleKey } : {}) };
      const headers = requestHeaders(ticket, record);
      const result = await jsonRequest(destination, { method: 'POST', headers: Object.fromEntries(headers.entries()),
        body: JSON.stringify(legacyWebhook ? record : ticket) }, timeoutMs, fetchImpl);
      if (!legacyWebhook) return receipt(result);
      const hasId = ['string', 'number'].includes(typeof result?.id) && String(result.id).length > 0;
      if (!hasId && !result?.url) throw Error('invalid legacy Factory ticket receipt');
      return receipt({ ticket_id: hasId ? String(result.id) : record.id, url: result.url ?? null, status: 'created' });
    };
  } else {
    if (!repoPattern.test(config.repo ?? '')) throw Error('ticket GitHub repo required');
    if (config.tokenEnv !== undefined && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(config.tokenEnv)) throw Error('invalid GitHub token env name');
    if (config.labels !== undefined && (!Array.isArray(config.labels) || config.labels.length > 100 || config.labels.some(v => !text(v, 50)))) throw Error('invalid GitHub labels');
    const api = endpoint(config.apiUrl ?? 'https://api.github.com').replace(/\/$/, '');
    destination = `${api}/repos/${config.repo}/issues`;
    send = async (ticket, _factoryRecord, beforeWrite, resolvedTicketIds) => {
      if (ticket.target_repo !== config.repo) throw Error('ticket target_repo differs from sink repo');
      const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json', ...credential(config.tokenEnv ?? 'GITHUB_TOKEN') };
      const marker = `<!-- craftmax-ticket:${hash(ticket.dedupe_key)} -->`;
      // List all states, not eventually indexed search. Do not stop at PRs or
      // open-only results; closed tickets retain deduplication authority.
      for (let page = 1; ; page++) {
        if (page > 1000) throw Error('ticket dedupe pagination limit reached');
        const issues = await jsonRequest(`${destination}?state=all&per_page=100&page=${page}`, { headers }, timeoutMs, fetchImpl);
        if (!Array.isArray(issues)) throw Error('invalid GitHub issue list');
        const found = issues.find(i => !i.pull_request && !resolvedTicketIds.includes(String(i.number))
          && typeof i.body === 'string' && i.body.split(/\r?\n/).includes(marker));
        if (found) return receipt({ ticket_id: String(found.number), url: found.html_url, status: 'duplicate' });
        if (issues.length < 100) break;
      }
      // JSON string quoting keeps user text from injecting our standalone marker.
      const body = `${marker}\n\nCapability-gap ticket:\n\n${JSON.stringify(ticket, null, 2)}`;
      await beforeWrite();
      const issue = await jsonRequest(destination, { method: 'POST', headers, body: JSON.stringify({ title: ticket.summary, body, labels: config.labels ?? [] }) }, timeoutMs, fetchImpl);
      if (!Number.isSafeInteger(issue.number) || issue.number < 1) throw Error('invalid GitHub issue receipt');
      return receipt({ ticket_id: String(issue.number), url: issue.html_url, status: 'created' });
    };
  }
  const completed = new Map();
  function validateInput(input) {
    const ticket = validateTicket(input);
    if (kind === 'github' && ticket.target_repo !== config.repo) throw Error('ticket target_repo differs from sink repo');
    return ticket;
  }
  return { supportsWriteFence: true, targetRepo: kind === 'github' ? config.repo : null, validate(input, factoryRecord) {
    const ticket = validateInput(input);
    if (kind === 'github') new Headers(credential(config.tokenEnv ?? 'GITHUB_TOKEN'));
    preflight(ticket, factoryRecord);
    return ticket;
  }, submit(input, factoryRecord, { beforeWrite = async () => {}, resolvedTicketIds = [] } = {}) {
    const ticket = validateInput(input);
    return serial(`${kind}:${destination}`, async () => {
      const prior = completed.get(ticket.dedupe_key);
      if (prior && !resolvedTicketIds.includes(prior.ticket_id)) return { ...prior, status: 'duplicate' };
      if (kind !== 'github') await beforeWrite();
      const result = await send(ticket, factoryRecord, beforeWrite, resolvedTicketIds);
      completed.set(ticket.dedupe_key, result);
      return { ...result };
    });
  } };
}
export function dedupeKey(gap, request) {
  const ops = [...new Set(gap.missingOps ?? [])].sort();
  const semantic = request && typeof request === 'object' ? { skill: request.skill, params: request.params ?? {}, requiredOps: [...new Set(request.requiredOps ?? [])].sort() } : request;
  const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])])) : value;
  const text = typeof request === 'string' ? request : request?.text ?? JSON.stringify(canonical(semantic));
  if (ops.length) return `craftmax:gap:${ops.join('-')}`;
  // Preserve signed coordinates and other semantic punctuation. Only fold
  // cosmetic prose case, whitespace and terminal sentence punctuation.
  const normalized = String(text).normalize('NFKC').toLowerCase().trim().replace(/[.!]+$/, '').replace(/\s+/g, ' ');
  const slug = normalized.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
  return `craftmax:gap:${slug || 'request'}-${createHash('sha256').update(normalized).digest('hex')}`;
}
async function load(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return { tickets: [] }; throw e; }
}
async function save(file, state) {
  const h = await open(`${file}.tmp`, 'w', 0o600);
  try { await h.writeFile(JSON.stringify(state)); await h.sync(); } finally { await h.close(); }
  await rename(`${file}.tmp`, file);
  const d = await open(path.dirname(file), 'r');
  try { await d.sync(); } finally { await d.close(); }
}
async function locked(file, fn) {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  // Never steal an unknown delivery owner's lock after a crash.
  const h = await open(`${file}.lock`, 'wx', 0o600);
  try { return await fn(await load(file)); }
  finally { await h.close(); await unlink(`${file}.lock`); }
}
/** Persist the pre-POST fence separately from the vendor-neutral delivery receipt.
 * A submitting entry is never retried automatically, even with a new request ID.
 */
export async function fileFactoryTicket({ gap, request, worldSummary = {}, advertisedOps = [], sink, stateFile, fetchImpl = globalThis.fetch, bodyKind = 'unknown' }) {
  if (!['missing_capability', 'synthesis_failed'].includes(gap?.kind ?? gap?.gap_kind)) throw new Error('invalid Factory gap kind');
  if (!stateFile) throw new Error('persistent Factory stateFile required');
  const delivery = typeof sink?.submit === 'function' ? sink : createTicketSink({ ...sink, kind: sink?.kind ?? sink?.type }, { fetchImpl });
  return locked(stateFile, async state => {
    const dedupe_key = dedupeKey(gap, request);
    const existing = state.tickets.find(t => t.dedupe_key === dedupe_key && t.status !== 'resolved');
    if (existing) {
      if (existing.status === 'submitting') throw new Error('Factory delivery outcome unknown; reconcile pending ticket before retry');
      const prior = existing.receipt ?? { ticket_id: ['string', 'number'].includes(typeof existing.id) ? String(existing.id) : existing.id, url: existing.url ?? null };
      return { ...existing, duplicate: true, receipt: receipt({ ...prior, status: 'duplicate' }) };
    }
    let ticket;
    try { ticket = validateTicket({ dedupe_key: boundedKey(dedupe_key), gap_kind: gap.kind ?? gap.gap_kind,
      target_repo: delivery.targetRepo ?? gap.targetRepo ?? 'softmax-universe/craftmax',
      player_request: typeof request === 'string' ? request : request?.text ?? JSON.stringify(request),
      missing_ops: [...new Set(gap.missingOps ?? [])], advertised_ops: [...new Set(advertisedOps)],
      body_kind: bodyKind, summary: `[CraftMax gap] ${dedupe_key}`.slice(0, 256), created_at: new Date().toISOString() }); }
    catch (error) { error.ticketNotSent = true; throw error; } // Local admission sent nothing.
    const record = { id: `gap-${hash(dedupe_key).slice(0, 20)}-${state.tickets.length + 1}`, dedupe_key,
      gap_kind: ticket.gap_kind, gap, request, worldSummary, advertisedOps: ticket.advertised_ops,
      missingOps: ticket.missing_ops, status: 'submitting' };
    try { delivery.validate?.(ticket, record); }
    catch (error) { error.ticketNotSent = true; throw error; }
    let fenced = false;
    const beforeWrite = async () => {
      state.tickets.push(record); await save(stateFile, state); fenced = true;
    };
    let result;
    try {
      // Canonical GitHub delivery performs its read-only dedupe lookup first.
      // Unknown custom sinks retain the conservative pre-submit fence.
      if (!delivery.supportsWriteFence) await beforeWrite();
      const resolvedTicketIds = state.tickets.filter(t => t.status === 'resolved' && t.dedupe_key === dedupe_key).map(t => String(t.id));
      result = receipt(await delivery.submit(ticket, record, { beforeWrite, resolvedTicketIds }));
    } catch (error) {
      if (!fenced) error.ticketNotSent = true;
      throw error;
    }
    if (!fenced) state.tickets.push(record); // A read-only duplicate lookup.
    record.id = result.ticket_id;
    if (result.url && !result.url.startsWith('file:')) record.url = result.url;
    record.receipt = result;
    record.status = 'pending'; await save(stateFile, state);
    return { ...record, duplicate: result.status === 'duplicate' };
  });
}
export async function refreshFactoryTickets({ stateFile, advertisedOps, notify }) {
  return locked(stateFile, async state => {
    const available = new Set(advertisedOps), resolved = [];
    for (const ticket of state.tickets) {
      if (ticket.status === 'pending' && ticket.gap_kind === 'missing_capability' && ticket.missingOps.length && ticket.missingOps.every(op => available.has(op))) {
        ticket.status = 'resolved'; ticket.notified = false; await save(stateFile, state);
      }
      if (ticket.status === 'resolved' && !ticket.notified) {
        await notify(ticket); ticket.notified = true; await save(stateFile, state); resolved.push(ticket);
      }
    }
    return resolved;
  });
}
