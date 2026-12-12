// Local capability requests are not orchestrator jobs or proof of builder admission.
import {createHash, randomUUID} from 'node:crypto';
import {constants, openSync, closeSync, readFileSync, writeFileSync, fsyncSync,
  fstatSync, mkdirSync, linkSync, unlinkSync, opendirSync} from 'node:fs';
import {join, dirname, resolve} from 'node:path';

const MAX_BYTES = 8192;
const MAX_SCAN = 2000;
const reasons = new Set(['not_advertised', 'unsupported', 'missing_primitive']);
const directory = root => join(root, 'data/factory/capability-tickets');
function identity({owner, body, op}) {
  for (const [name, value] of Object.entries({owner, body})) {
    if (typeof value !== 'string' || !value || value.length > 200 || /[\s\x00-\x1f\x7f]/u.test(value)) {
      throw new TypeError(`Invalid ticket ${name}`);
    }
  }
  if (typeof op !== 'string' || !/^mc\.[a-z][a-z0-9_]{0,79}$/.test(op)) {
    throw new TypeError('Invalid missing primitive op');
  }
  const id = 'cap-' + createHash('sha256').update(JSON.stringify([owner, body, op])).digest('hex');
  return {id, owner, body, op};
}
function readTicket(path, expectedId) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('Invalid capability ticket file');
    const t = JSON.parse(readFileSync(fd, 'utf8'));
    if (t.schema_version !== 1 || t.kind !== 'missing_primitive' || t.source !== 'capability_ticket' ||
        t.status !== 'requested' || identity(t).id !== expectedId || t.id !== expectedId ||
        !reasons.has(t.missing_primitive?.code) || t.missing_primitive.op !== t.op ||
        typeof t.created_at !== 'string' || !Number.isFinite(Date.parse(t.created_at))) {
      throw new Error('Invalid capability ticket record');
    }
    // Explicit allowlist: never relay arbitrary on-disk text into the Deck/Face.
    return project(t, t.created_at, t.missing_primitive.code);
  } finally { closeSync(fd); }
}
function project(key, createdAt, code) {
  return {schema_version: 1, ...identity(key), source: 'capability_ticket', kind: 'missing_primitive',
    status: 'requested', title: `Add capability ${key.op}`,
    description: `Missing primitive ${key.op}; capability request recorded locally. No builder admitted.`,
    missing_primitive: {op: key.op, code}, created_at: createdAt};
}
function syncDirectory(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_DIRECTORY);
  try { fsyncSync(fd); } finally { closeSync(fd); }
}
function ensureDirectory(dir) {
  const first = mkdirSync(dir, {recursive: true, mode: 0o700});
  if (!first) return;
  // Fsync the newly created ancestry too, not just the eventual ticket link.
  const parent = dirname(resolve(first));
  for (let current = resolve(dir); ; current = dirname(current)) {
    syncDirectory(current);
    if (current === parent) break;
  }
}

/**
 * record({owner,body,op,code?}) synchronously publishes a durable, immutable ticket.
 * Returns {ticket,created,face_text}; throws on failed persistence (no success text).
 * Only identifiers and a reason enum are persisted, never chat, args or transcripts.
 * Optional escalate receives a privacy-safe request after first publication. It is
 * fire-and-forget, not builder admission, and cannot delay/reject a local receipt.
 */
export function createCapabilityTicketStore(root, {escalate} = {}) {
  const dir = directory(root);
  return {
    record(input) {
      const key = identity(input);
      const code = input.code ?? 'not_advertised';
      if (!reasons.has(code)) throw new TypeError('Invalid missing primitive code');
      ensureDirectory(dir);
      const path = join(dir, key.id + '.json');
      let ticket, created = false;
      try { ticket = readTicket(path, key.id); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (!ticket) {
        const temp = join(dir, '.' + randomUUID() + '.tmp');
        let fd;
        try {
          fd = openSync(temp, 'wx', 0o600);
          writeFileSync(fd, JSON.stringify(project(key, new Date().toISOString(), code)) + '\n');
          fsyncSync(fd);
          closeSync(fd); fd = undefined;
          // Atomic no-replace publication: competing processes never overwrite a winner.
          try { linkSync(temp, path); created = true; }
          catch (error) { if (error.code !== 'EEXIST') throw error; }
        } finally {
          if (fd !== undefined) closeSync(fd);
          try { unlinkSync(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
        ticket = readTicket(path, key.id);
      }
      syncDirectory(dir);
      if (created && typeof escalate === 'function') {
        try {
          Promise.resolve(escalate(Object.freeze({id: ticket.id, kind: ticket.kind,
            op: ticket.op, code: ticket.missing_primitive.code,
            title: ticket.title}))).catch(() => {});
        } catch { /* Escalation is optional; the durable local receipt is authoritative. */ }
      }
      return {ticket, created, face_text: `Factory request saved: ${ticket.op}.`};
    },
    list(options) { return capabilityTickets(root, options); },
  };
}

/** Read-only bounded projection; malformed/partial/symlink files are not tickets. */
export function capabilityTickets(root, {limit = 200} = {}) {
  if (!Number.isInteger(limit) || limit < 0 || limit > 200) throw new RangeError('Ticket limit must be 0..200');
  if (limit === 0) return [];
  let dir;
  try { dir = opendirSync(directory(root)); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const tickets = [];
  try {
    for (let n = 0; n < MAX_SCAN; n++) {
      const entry = dir.readSync();
      if (!entry) break;
      if (!entry.isFile() || !/^cap-[a-f0-9]{64}\.json$/.test(entry.name)) continue;
      try { tickets.push(readTicket(join(directory(root), entry.name), entry.name.slice(0, -5))); }
      catch { /* Corrupt/incomplete entries cannot become successful requests. */ }
    }
  } finally { dir.closeSync(); }
  return tickets.sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id)).slice(0, limit);
}
