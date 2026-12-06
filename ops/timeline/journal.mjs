// Trusted host projection, not a reducer, a wire parser, or an authorization source.
// Write returned records to a private journal alongside the version-1 wire log.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
export const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const codes = JSON.parse(readFileSync(new URL('../../spec/v0.1/codes.json', import.meta.url)));
export const causes = new Set(['unknown', 'stuck', ...Object.values(codes.status).flat()]);
export const jobs = new Set(['move-block','haul','mine','build','follow','come','wait','collect','give','guard','team','unknown']);
export const states = new Set(['running','done','stopped','needs-help','waiting','unknown']);
export const methods = new Set([...Object.keys(codes.done_code_by_op), 'hello', 'body.appeared', 'body.gone', 'mc.state', 'mc.heard', 'mc.stuck', 'mc.progress', 'mc.menu', 'villager.clicked']);
export const statuses = new Set(Object.keys(codes.status));
export const keyOf = body => `helper-${hash(body)}`;
export const stepOf = row => `step-${hash(row.session)}-${row.seq}`;
const knownCause = value => causes.has(value) ? value : 'unknown';
function reasonOf(event, before, after) {
  const failure = after.job?.failure ?? before.job?.failure;
  if (event.kind === 'mc.stuck' || failure?.kind === 'mc.stuck' || failure?.reason?.kind === 'mc.stuck') return 'stuck';
  return knownCause(failure?.reason?.code ?? failure?.code ?? event.payload?.code);
}
/** Call after a real reducer step with its actual inbound trace row and trusted
 * authenticated owner. Never derive owner/job state from wire/model prose.
 * A null result means no job/status transition. This function has no I/O.
 */
export function journalStep(row, event, before, output, { owner }) {
  const after = output.memory;
  if (!after?.job || (before.job?.id === after.job.id && before.job?.status === after.job.status)) return null;
  if (row.body !== before.body || row.body !== after.body || event.body !== row.body) throw Error('journal helper mismatch');
  if (typeof owner !== 'string' || !/^p_[A-Za-z0-9_-]{1,128}$/.test(owner)) throw Error('trusted pseudonymous owner required');
  const state = states.has(after.job.status) ? after.job.status : 'unknown';
  return { version: 1, session: row.session, seq: row.seq, body: row.body,
    owner: `owner-${hash(owner)}`, job: hash(after.job.id),
    job_kind: jobs.has(after.job.kind) ? after.job.kind : 'unknown', state,
    cause: state === 'needs-help' ? reasonOf(event, before, after) : 'unknown',
    help_emitted: state === 'needs-help' && output.actions.some(a => a.body === row.body && a.kind === 'mc.reply') };
}
const fields = ['version','session','seq','body','owner','job','job_kind','state','cause','help_emitted'];
export function validateJournal(records, rows) {
  const indexed = new Map(rows.map((row, index) => [JSON.stringify([row.session,row.seq]), { row, index }]));
  const seen = new Set();
  return records.map(record => {
    if (!record || Object.keys(record).length !== fields.length || !fields.every(k => Object.hasOwn(record,k)) ||
        record.version !== 1 || typeof record.body !== 'string' || !/^owner-[a-f0-9]{64}$/.test(record.owner) ||
        !/^[a-f0-9]{64}$/.test(record.job) || !jobs.has(record.job_kind) || !states.has(record.state) ||
        !causes.has(record.cause) || typeof record.help_emitted !== 'boolean' ||
        (record.state !== 'needs-help' && (record.help_emitted || record.cause !== 'unknown'))) throw Error('invalid help journal record');
    const key = JSON.stringify([record.session,record.seq]);
    const entry = indexed.get(key);
    if (!entry || entry.row.body !== record.body || seen.has(key) ||
        entry.row.direction === 'to_adapter') throw Error('journal trace absent, foreign, duplicate or outbound');
    seen.add(key);
    return { ...record, index: entry.index, at: entry.row.at, step: stepOf(entry.row) };
  }).sort((a,b) => a.index-b.index);
}
