// Immutable, operator-selected evidence snapshots. No collection or action authority.
import { openSync, readFileSync, readSync, fstatSync, statSync, closeSync, writeSync, fsyncSync, constants } from 'node:fs';
import { createHash, timingSafeEqual, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { validateSession } from '../../connector/wire-log.mjs';
import { validProjectedResult } from './projected-result.mjs';
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const key = r => JSON.stringify([r.session, r.server, r.generation, r.payload.message.id]);
const plainKey = r => JSON.stringify([r.session, r.server, r.generation, r.id]);

function freezeTree(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeTree(child);
    Object.freeze(value);
  }
  return value;
}
export function readNDJSON(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > 256 * 1024 * 1024) throw Error('invalid evidence file');
    const text = readFileSync(fd, 'utf8');
    if (text && !text.endsWith('\n')) throw Error('incomplete evidence tail');
    const rows = text.split('\n').filter(Boolean).map(JSON.parse);
    if (rows.length > 1000000) throw Error('too many evidence rows');
    return rows;
  } finally { closeSync(fd); }
}
export function readCredential(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > 4096 || (st.mode & 0o077)) throw Error('private credential file required');
    return readFileSync(fd, 'utf8').trim();
  } finally { closeSync(fd); }
}
export class ReportSnapshot {
  #byBody = new Map(); #actions = new Map(); #lines = new Map(); #bodyActions = new Map();
  constructor(wire, journal = []) {
    // Copy before validating so caller mutations cannot alter a running snapshot.
    wire = structuredClone(wire); journal = structuredClone(journal);
    validateSession(wire);
    freezeTree(wire);
    const times = new Map();
    for (const row of wire) {
      if (row.at < (times.get(row.session) ?? 0)) throw Error('nonmonotonic snapshot time');
      times.set(row.session, row.at);
      if (row.body !== null) {
        const group = this.#byBody.get(row.body) ?? []; group.push(row); this.#byBody.set(row.body, group);
      }
      if (row.kind === 'wire' && row.direction === 'to_adapter' && row.payload.message.method !== 'hello') {
        const k = key(row);
        if (this.#actions.has(k)) throw Error('duplicate scoped action');
        this.#actions.set(k, { request: row, receipts: [] });
      }
    }
    // Resolve against the complete issuance index, not only earlier scan rows:
    // a contradictory pre-dispatch receipt must never disappear from uniqueness.
    for (const row of wire) {
      if (row.kind === 'wire' && row.direction === 'to_runtime' && Object.hasOwn(row.payload.message, 'id') &&
          (Object.hasOwn(row.payload.message, 'result') || Object.hasOwn(row.payload.message, 'error'))) {
        const action = this.#actions.get(key(row));
        if (action) {
          if (row.seq <= action.request.seq) throw Error('receipt before dispatch');
          if (row.body !== null && row.body !== action.request.body) throw Error('receipt helper mismatch');
          action.receipts.push(row);
          // Root receipts legitimately have no envelope helper. Index them by
          // their scoped issuance without changing the original source record.
          if (row.body === null) {
            const group = this.#byBody.get(action.request.body) ?? [];
            group.push(row); this.#byBody.set(action.request.body, group);
          }
        }
      }
    }
    const order = new Map(wire.map((row, index) => [row, index]));
    for (const group of this.#byBody.values()) group.sort((a, b) => a.at - b.at || order.get(a) - order.get(b));
    for (const line of journal) {
      if (line.kind !== 'owner-confirmed' || typeof line.text !== 'string' || line.text.length > 1000 ||
          !Number.isSafeInteger(line.at)) throw Error('invalid owner journal line');
      const k = plainKey(line), action = this.#actions.get(k);
      if (!action || line.body !== action.request.body || this.#lines.has(k) || action.receipts.length !== 1) throw Error('unbound or ambiguous owner journal line');
      const receipt = action.receipts[0], result = receipt.payload.message.result;
      if (receipt.payload.credential_redacted || !validProjectedResult(action.request.payload.message.method, result) ||
          result?.code !== 'shown' || result?.status !== 'done' ||
          result.evidence?.[`sha256_${hash('shown')}`]?.sha256 !== hash(line.text) || line.at < action.request.at) throw Error('owner journal does not match received shown line');
      this.#lines.set(k, Object.freeze(line));
    }
    for (const action of this.#actions.values()) {
      const group = this.#bodyActions.get(action.request.body) ?? [];
      group.push(action); this.#bodyActions.set(action.request.body, group);
    }
    for (const group of this.#bodyActions.values()) group.sort((a, b) => a.request.at - b.request.at);
  }
  lookup({ body, from, to }) {
    if (typeof body !== 'string' || !body.length || body.length > 256 ||
        !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to <= from || to - from > 3600000) throw Error('invalid helper/time window (max one hour)');
    const records = (this.#byBody.get(body) ?? []).filter(r => r.at >= from && r.at < to);
    const inWindow = at => at >= from && at < to;
    const actions = (this.#bodyActions.get(body) ?? []).filter(({ request, receipts }) =>
      inWindow(request.at) || receipts.some(r => inWindow(r.at)) || inWindow(this.#lines.get(key(request))?.at)).map(({ request, receipts }) => {
      const k = key(request);
      const result = receipts.length === 1 ? receipts[0].payload.message.result ?? null : null;
      const error = receipts.length === 1 ? receipts[0].payload.message.error ?? null : null;
      const line = this.#lines.get(k), shown = line?.text ?? null;
      return { session: request.session, server: request.server, generation: request.generation, seq: request.seq,
        at: request.at, id: request.payload.message.id, op: request.payload.message.method,
        args: request.payload.message.params.args, result, error, receipts: [...receipts], receipt: receipts.length === 1 ? receipts[0] : null,
        receipt_state: receipts.length === 1 ? receipts[0].payload.credential_redacted ? 'redacted' : Object.hasOwn(receipts[0].payload.message, 'error') ? 'error' :
          validProjectedResult(request.payload.message.method, result) ? 'received' : 'invalid' : receipts.length ? 'ambiguous' : 'missing',
        dispatched_in_window: inWindow(request.at), shown_at: line?.at ?? null,
        shown, line_state: result?.code === 'shown' ? shown === null ? 'unavailable' : 'owner-confirmed' : 'not-shown' };
    });
    return { version: 1, body, from, to, window: '[from,to)', records, actions,
      complete: actions.every(a => a.receipt_state === 'received' && a.line_state !== 'unavailable'),
      scope: 'configured immutable evidence snapshot; absence is not proof of no activity outside it' };
  }
}
// Bulk string replacement avoids one JS callback per quote in large JSON logs.
const escape = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export function readablePage(report) {
  return '<!doctype html><html lang="en"><meta charset="utf-8"><title>Helper report</title><h1>Helper report</h1><p>' + escape(report.body) + '</p><p>' + escape(report.scope) + '</p><p>Complete: ' + report.complete + '</p><table><tr><th>Dispatch time / session / action</th><th>Operation and received result</th><th>Owner line / observation time</th></tr>' + report.actions.map(a => '<tr><td>' + escape(`${a.at} (${a.dispatched_in_window ? 'in window' : 'before window'}) / ${a.session} / ${a.id}`) + '</td><td>' + escape(`${a.op}: ${JSON.stringify(a.result ?? a.error)} (${a.receipt_state})`) + '</td><td>' + escape(a.shown ?? a.line_state) + (a.shown_at === null ? '' : ' / ' + escape(a.shown_at)) + '</td></tr>').join('') + '</table><details><summary>Ordered source events and decisions</summary><pre>' + escape(JSON.stringify(report.records)) + '</pre></details></html>';
}
export class LookupAudit {
  #fd; #failed = false;
  constructor(path, { protectPaths = [] } = {}) {
    this.#fd = openSync(path, constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
    try {
      const st = fstatSync(this.#fd), tail = Buffer.alloc(1);
      if (!st.isFile() || (st.mode & 0o077) || st.nlink !== 1) throw Error('private single-link regular audit file required');
      for (const input of protectPaths) {
        const source = statSync(input);
        if (source.dev === st.dev && source.ino === st.ino) throw Error('audit aliases input evidence');
      }
      if (st.size && (readSync(this.#fd, tail, 0, 1, st.size - 1) !== 1 || tail[0] !== 10)) throw Error('incomplete audit tail');
    } catch (error) { this.close(); throw error; }
  }
  write(row) {
    if (this.#failed || this.#fd === undefined) throw Error('audit unavailable');
    const bytes = Buffer.from(JSON.stringify({ version: 1, at: Date.now(), ...row }) + '\n');
    try {
      for (let off = 0; off < bytes.length;) {
        const n = writeSync(this.#fd, bytes, off, bytes.length - off);
        if (!n) throw Error('audit write failed'); off += n;
      }
      fsyncSync(this.#fd);
    } catch { this.#failed = true; throw Error('audit unavailable'); }
  }
  close() { if (this.#fd !== undefined) { closeSync(this.#fd); this.#fd = undefined; } }
}
export async function serveReports({ snapshot, credential, audit, port = 0 }) {
  if (typeof credential !== 'string' || Buffer.byteLength(credential) < 32 || /\s/.test(credential)) throw Error('strong report credential required');
  const expected = createHash('sha256').update(`Bearer ${credential}`).digest();
  const server = createServer(async (req, res) => {
    const request_id = randomUUID(); let outcome = 'refused', response, status = 401, contentType = 'application/json';
    try {
      const given = createHash('sha256').update(req.headers.authorization ?? '').digest();
      if (timingSafeEqual(expected, given)) {
        status = 400; outcome = 'invalid';
        if (req.method !== 'POST' || req.url !== '/lookup') throw Error('invalid request');
        let bytes = 0; const parts = [];
        for await (const part of req) { bytes += part.length; if (bytes > 4096) throw Error('request too large'); parts.push(part); }
        const query = JSON.parse(Buffer.concat(parts).toString('utf8'));
        if (!query || Object.keys(query).some(k => !['body', 'from', 'to'].includes(k))) throw Error('invalid query');
        const report = snapshot.lookup(query);
        if (req.headers.accept === 'text/html') { response = readablePage(report); contentType = 'text/html; charset=utf-8'; }
        else response = JSON.stringify(report);
        status = 200; outcome = 'returned';
        // No raw queries, credentials, player text, URL, or IP in access evidence.
        audit.write({ request_id, outcome, query_sha256: hash(query), actions: report.actions.length });
      } else audit.write({ request_id, outcome });
    } catch {
      if (outcome === 'invalid') {
        try { audit.write({ request_id, outcome }); } catch { status = 503; }
      } else status = 503;
      response = undefined;
    }
    res.writeHead(status, { 'Content-Type': contentType, 'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'", 'X-Content-Type-Options': 'nosniff', 'Connection': 'close' });
    res.end(response ?? JSON.stringify({ error: status === 401 ? 'unauthorized' : status === 503 ? 'audit unavailable' : 'invalid request' }));
  });
  server.requestTimeout = 5000; server.headersTimeout = 5000;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return server;
}
