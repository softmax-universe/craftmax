#!/usr/bin/env node
// Static forensic view only. Never executes game actions or reconstructs prose.
import { openSync, readSync, fstatSync, closeSync, constants, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { validateSession, traceRecords } from '../connector/wire-log.mjs';
import { hash, keyOf, stepOf, validateJournal, causes, methods, statuses } from './timeline/journal.mjs';

export function readNDJSON(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 32*1024*1024) throw Error('bounded regular input required');
    const buffer = Buffer.alloc(Math.min(stat.size + 1, 32*1024*1024 + 1));
    let length = 0;
    while (length < buffer.length) {
      const n = readSync(fd, buffer, length, buffer.length-length, null);
      if (!n) break;
      length += n;
    }
    if (length > stat.size) throw Error('input grew during snapshot; retry on a closed recording');
    const raw = buffer.subarray(0,length).toString('utf8');
    if (raw && !raw.endsWith('\n')) throw Error('incomplete journal/log tail');
    const lines = raw.split('\n'); lines.pop();
    if (lines.length > 100000 || lines.some(line => !line.length || Buffer.byteLength(line)>1048576)) throw Error('invalid input bounds');
    return lines.map(line => JSON.parse(line));
  } finally { closeSync(fd); }
}
const esc = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const enumValue = (set, value) => set.has(value) ? value : 'unknown';
function project(row) {
  const message = row.kind === 'wire' ? row.payload.message : null;
  const result = message?.result;
  return { step: stepOf(row), time: row.at, sequence: row.seq, generation: row.generation,
    session: hash(row.session), server: hash(row.server), kind: row.kind, direction: row.direction,
    cause: row.payload.cause_seq === null ? null : `step-${hash(row.session)}-${row.payload.cause_seq}`,
    action: typeof message?.id === 'string' ? hash(message.id) : null,
    method: message?.method === undefined ? null : enumValue(methods, message.method),
    status: result ? enumValue(statuses, result.status) : null,
    code: result ? enumValue(causes, result.code) : null,
    content: row.kind === 'wire' ? (message?.error ? 'Protocol error (private details withheld)' : 'Private payload withheld') :
      `${row.kind === 'decision' ? 'Decision' : 'Recorded model input/output'} fingerprint: ${row.payload.data.sha256}` };
}
export function buildTimeline(rows, journal, { body, bodyKey } = {}) {
  validateSession(rows);
  if (!Array.isArray(journal)) throw Error('journal array required');
  const records = validateJournal(journal, rows);
  const selected = bodyKey ?? keyOf(body);
  if (!/^helper-[a-f0-9]{64}$/.test(selected)) throw Error('invalid helper key');
  const byHelper = new Map();
  for (const row of rows) {
    if (!Number.isSafeInteger(row.at) || row.at > 8640000000000000) throw Error('invalid wall time');
    if (typeof row.body !== 'string') continue;
    const key = keyOf(row.body);
    if (!byHelper.has(key)) byHelper.set(key, []);
    byHelper.get(key).push(row);
  }
  const helperRows = byHelper.get(selected) ?? [];
  if (!helperRows.length) throw Error('helper absent');
  // Fail closed when this input spans owners: there is no authenticated current
  // owner selection in a static generator. Do not reveal former owners/history.
  const owners = new Set(records.filter(r => keyOf(r.body) === selected).map(r => r.owner));
  if (owners.size > 1) throw Error('ambiguous helper ownership');
  const owner = [...owners][0] ?? null;
  const latest = new Map();
  for (const record of records) latest.set(keyOf(record.body), record);
  const triage = [...latest.entries()].filter(([,r]) => owner && r.owner === owner && r.state === 'needs-help' && r.help_emitted)
    .map(([helper,r]) => ({helper,step:r.step,time:r.at,cause:r.cause,job_kind:r.job_kind,index:r.index}))
    .sort((a,b) => a.time-b.time || a.index-b.index);
  const groups = new Map();
  for (const entry of triage) {
    const key = `${entry.cause}/${entry.job_kind}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  // Include same-owner queued helper timelines in this single file; no sidecar
  // links can disclose a path/name or fail after copying the HTML offline.
  const included = new Set([selected,...triage.map(r => r.helper)]);
  const ownerSets = new Map();
  for (const r of records) {
    const helper = keyOf(r.body);
    if (!included.has(helper)) continue;
    if (!ownerSets.has(helper)) ownerSets.set(helper,new Set());
    ownerSets.get(helper).add(r.owner);
  }
  if ([...ownerSets.values()].some(set => set.size > 1)) throw Error('ambiguous helper ownership');
  const timelines = [...included].map(helper => ({helper,rows:byHelper.get(helper).map(project)}));
  return { selected,owner,triage,groups:[...groups].map(([cause,entries]) => ({cause,entries})),timelines,
    journalAvailable: owner !== null };
}
function replay(helper) {
  return `node ops/timeline.mjs '<private-log>' --body-key ${helper} --journal '<private-journal>' --out timeline.html`;
}
export function renderTimeline(view) {
  const groups = view.groups.map(group => `<section class="cause"><h3>${esc(group.cause)} (${group.entries.length})</h3><ul>${group.entries.map(entry =>
    `<li class="triage-entry"><a href="#${entry.step}">${entry.helper}</a> · ${new Date(entry.time).toISOString()}<details><summary>Replay this static view</summary><code>${esc(replay(entry.helper))}</code><p>Substitute your private local paths. This regenerates the recorded view; it does not replay a world or send actions.</p></details></li>`).join('')}</ul></section>`).join('');
  const timelines = view.timelines.map(timeline => `<section id="${timeline.helper}"><h2>${timeline.helper}</h2><div class="scroll"><table><caption>Recorded steps in file/causal order (wall clock may regress)</caption><thead><tr><th>Step / time</th><th>Type</th><th>Observed operation / outcome</th><th>Details</th></tr></thead><tbody>${timeline.rows.map(row =>
    `<tr id="${row.step}"><td>${row.sequence}<br><time>${new Date(row.time).toISOString()}</time></td><td>${esc(row.kind)}<br>${esc(row.direction)}</td><td>${esc(row.method ?? (row.status ? `${row.status} / ${row.code}` : row.action ? 'Receipt' : 'Local context'))}</td><td><details><summary>Expand recorded context</summary><p>${esc(row.content)}</p><dl><dt>Connection generation</dt><dd>${row.generation}</dd><dt>Session fingerprint</dt><dd>${row.session}</dd><dt>Endpoint fingerprint</dt><dd>${row.server}</dd><dt>Action fingerprint</dt><dd>${row.action ?? 'none'}</dd></dl>${row.cause ? `<a href="#${row.cause}">Causal parent</a>` : 'No recorded parent'}</details></td></tr>`).join('')}</tbody></table></div></section>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>Helper timeline and triage</title><style>body{overflow-wrap:anywhere;font:16px system-ui,sans-serif;background:#101923;color:#e2ecf5;margin:0 auto;padding:2rem;max-width:1100px}a{color:#8ad6ff}h1{font-size:2rem}h2,code,dd,li{overflow-wrap:anywhere}section{margin:2rem 0}table{table-layout:fixed;min-width:720px;border-collapse:collapse;width:100%}th:nth-child(1){width:20%}th:nth-child(2){width:15%}th:nth-child(3){width:23%}tr:target{background:#263e50}th,td{text-align:left;vertical-align:top;padding:.8rem;border-bottom:1px solid #456}caption{text-align:left;padding:1rem 0;color:#bbc}.scroll{overflow-x:auto}summary{cursor:pointer}dt{font-weight:600}dd{margin:0 0 .5rem}time{white-space:nowrap;font-size:.85rem}.notice{border-left:4px solid #e6b45c;padding:1rem;background:#1e2935}</style></head><body><header><h1>Helper timeline</h1><p>Owner: ${view.owner ?? 'unknown — no trusted host journal supplied'}</p><p class="notice">Private offline forensic report. Player observations, names, chat, prompts, replies, coordinates and raw identifiers are withheld. Fingerprints are not proof of anonymity. Missing evidence is unknown, never success. No scripts, external assets or network requests.</p></header><main><section id="triage"><h2>Needs-help queue (${view.triage.length})</h2><p>${view.journalAvailable ? 'Latest recorded job transition per helper, same owner only; oldest help first. This is a snapshot, not live status. Help emitted means reducer output, not confirmed delivery.' : 'Queue unavailable: wire refusals alone cannot prove a job ended in owner help.'}</p>${groups || '<p>No recorded qualifying entries.</p>'}</section>${timelines}</main></body></html>\n`;
}
export function main(args) {
  const [log,...flags] = args;
  const options = {};
  for (let i=0;i<flags.length;i+=2) {
    if (!['--body','--body-key','--action','--journal','--out'].includes(flags[i]) || !flags[i+1] || Object.hasOwn(options,flags[i])) throw Error('invalid arguments');
    options[flags[i]]=flags[i+1];
  }
  if (!log || ['--body','--body-key','--action'].filter(k => options[k]).length !== 1) throw Error('usage: node ops/timeline.mjs LOG --body ID [--journal JOURNAL] [--out PAGE]');
  const rows = readNDJSON(log);
  let body = options['--body'];
  if (options['--action']) {
    // Existing causal lookup rejects missing/ambiguous action IDs first.
    const trace = traceRecords(rows,options['--action']);
    body = trace.find(r => r.kind === 'wire' && r.direction === 'to_adapter' && r.payload.message.id === options['--action'])?.body;
    if (typeof body !== 'string') throw Error('action has no helper');
  }
  const view = buildTimeline(rows, options['--journal'] ? readNDJSON(options['--journal']) : [],
    {body,bodyKey:options['--body-key']});
  writeFileSync(options['--out'] ?? 'timeline.html', renderTimeline(view), {flag:'wx',mode:0o600});
  // Never print paths, raw inputs or exception objects (they may contain players).
  return `Timeline written; ${view.timelines[0].rows.length} selected steps; ${view.triage.length} needs-help entries`;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(main(process.argv.slice(2))); }
  catch { console.error('Timeline failed: invalid arguments/input, ambiguous ownership, bounds, or output already exists. See ops/timeline/README.md.'); process.exitCode=1; }
}
