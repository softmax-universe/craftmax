// Private inherited IPC, NOT the coglet runtime wire. No listening socket.
import { Connector } from '../index.mjs';
import { redactor } from '../security.mjs';
import { readFileSync, openSync, writeSync, fsyncSync, closeSync, constants, fstatSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { TextAuthority, ownerTextRoot } from '../../driver/src/text-authority.mjs';

// Descriptor contains the exact Python-validated custody snapshot, not a path.
const config = JSON.parse(readFileSync(Number(process.argv[2]), 'utf8'));
const incarnation = randomUUID();
const fd = openSync(process.argv[3], constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
const st = fstatSync(fd);
if (!st.isFile() || st.uid !== process.getuid() || (st.mode & 0o777) !== 0o600) throw Error('private audit required');
let stopped = false;
let armed = false;
let lease = 0;
let authorityEpoch = null;
let grantExpiry = null;
let token = null;
const seen = new Set();
const routeTokens = new WeakMap();
function routeToken(route) {
  if (!routeTokens.has(route)) routeTokens.set(route, randomUUID());
  return routeTokens.get(route);
}
function routes() {
  return [...connector.routes].map(([body, r]) => ({body, ...r, routeToken: routeToken(r)}));
}
const clock = () => Number(process.hrtime.bigint() / 1000n);
function safeJSON(record) {
  const scrub = redactor(config.servers.map(s => s.token));
  return JSON.stringify(scrub(record));
}
function audit(record) {
  // Host-only custody file. fsync before send/result release; never used for replay.
  const raw = Buffer.from(safeJSON({ incarnation, ...record }) + '\n');
  let offset = 0;
  while (offset < raw.length) offset += writeSync(fd, raw, offset, raw.length - offset);
  fsyncSync(fd);
}
function emit(message) {
  const raw = Buffer.from(JSON.stringify({ incarnation, ...message }));
  if (raw.length > 1_048_576 || process.stdout.writableLength > 1_048_576) return stop(1);
  const header = Buffer.alloc(4); header.writeUInt32BE(raw.length);
  process.stdout.write(Buffer.concat([header, raw]));
}
// One driver authority per authenticated transport generation. Sequence numbers
// and owner observations are server-local; never merge them across connections.
const textAuthorities = new Map();
function currentTextSession(server, generation) {
  const s = connector.servers.get(server);
  return connector.running && s?.ready && !s.disabled && !s.draining &&
    s.generation === generation && s.ws ? s : null;
}
function textContext(body, binding) {
  if (!binding) return null;
  const { server, generation } = binding;
  const route = connector.routes.get(body);
  const s = currentTextSession(server, generation);
  const entry = textAuthorities.get(server);
  if (!s || route?.server !== server || route.generation !== generation ||
      entry?.session !== s || entry.generation !== generation || entry.transport !== s.ws) return null;
  return entry.authority.context(body);
}
function observeText(entry) {
  if (entry.direction !== 'to_runtime' || !entry.message?.method) return;
  // Connector calls its logger only after schema/sequence/route admission, and
  // only on the current authenticated socket. IPC/config never reach this seam.
  const s = currentTextSession(entry.server, entry.generation);
  if (!s) return;
  let state = textAuthorities.get(entry.server);
  if (!state || state.session !== s || state.generation !== entry.generation || state.transport !== s.ws) {
    const transport = s.ws, generation = s.generation;
    const live = () => currentTextSession(s.id, generation) === s && s.ws === transport;
    state = { session: s, generation, transport, authority: new TextAuthority({
      inbox: [], violations: [],
      get hello() { return live() ? s.hello : null; },
      get closed() { return !live(); }
    }) };
    textAuthorities.set(s.id, state);
  }
  state.authority.observe(entry.message);
}
const connector = new Connector({ servers: config.servers, minIntervalMs: config.minIntervalMs ?? 100,
  textSafety: { root: ownerTextRoot(), context: textContext },
  log: entry => {
    audit({ type: 'wire', token, ...entry });
    observeText(entry);
    // Logging may block. Fence the last handoff after fsync, before socket send.
    if (entry.direction === 'to_adapter' && (clock() >= lease || clock() >= grantExpiry)) {
      connector.stop(); throw Error('dispatch lease expired');
    }
  } });
function stop(code = 0) {
  if (stopped) return;
  stopped = true;
  connector.stop();
  closeSync(fd);
  process.exit(code);
}
connector.on('notification', ({ server, message }) => {
  emit({ type: 'event', epoch: authorityEpoch, server, message });
  emit({ type: 'routes', routes: routes() });
});
connector.on('status', () => {
  emit({ type: 'routes', routes: routes() });
});
let buffer = Buffer.alloc(0);
async function command(m) {
  if (m.type === 'lease') {
    if (armed && clock() >= lease) throw Error('expired lease cannot be renewed');
    if (!Number.isSafeInteger(m.until) || m.until <= clock() || m.until > clock() + 500_000) throw Error('bad lease');
    if (!Number.isSafeInteger(m.epoch) || m.epoch < 1 || (authorityEpoch !== null && m.epoch !== authorityEpoch)) throw Error('epoch changed inside incarnation');
    if (!Number.isSafeInteger(m.grant_expiry) || m.grant_expiry <= clock() || m.until > m.grant_expiry
        || (grantExpiry !== null && m.grant_expiry !== grantExpiry)) throw Error('grant expiry changed/invalid');
    authorityEpoch = m.epoch;
    grantExpiry = m.grant_expiry;
    lease = m.until;
    if (!armed) { armed = true; connector.start(); }
    return;
  }
  if (m.type !== 'act' || !armed || clock() >= lease || m.incarnation !== incarnation) throw Error('unbound command');
  const binding = config.bindings.find(b => b.coglet === m.coglet);
  if (m.grant_expiry !== grantExpiry || clock() >= grantExpiry || m.grant_epoch !== authorityEpoch || !binding || binding.body !== m.body || !binding.operations.includes(m.op)) throw Error('authority mismatch');
  if (typeof m.token !== 'string' || seen.has(m.token) || seen.size >= 65536) throw Error('duplicate/full IPC custody');
  seen.add(m.token);
  const route = connector.routes.get(m.body);
  const remaining = Math.floor((m.deadline - clock()) / 1_000_000);
  if (!route || route.server !== m.server || route.generation !== m.generation || routeToken(route) !== m.routeToken || remaining < 1) {
    emit({ type: 'result', token: m.token, value: { source: 'local', result: {status: 'cancelled', code: 'stale_binding'} } });
    return;
  }
  // No asynchronous gap between route/deadline fence and actual Connector.act.
  audit({ type: 'dispatch', command: m });
  if (clock() >= m.deadline || clock() >= grantExpiry || clock() >= lease) throw Error('custody expired before dispatch');
  token = m.token;
  let pending;
  try { pending = connector.act(m.op, m.body, m.args, {deadline_s: Math.min(60, remaining)}); }
  finally { token = null; }
  const textAuthority = textAuthorities.get(route.server)?.authority;
  let value;
  try { value = await pending; }
  finally {
    // Local refusal and uncertain delivery are terminal for this click too.
    if (m.op === 'villager.say') textAuthority?.consumeClick(m.body, m.args?.click);
  }
  audit({ type: 'result', token: m.token, value });
  emit({ type: 'result', token: m.token, value });
}
process.stdin.on('data', data => {
  buffer = Buffer.concat([buffer, data]);
  try {
    while (buffer.length >= 4) {
      const n = buffer.readUInt32BE();
      if (!n || n > 1_048_576) throw Error('IPC frame limit');
      if (buffer.length < n + 4) break;
      const m = JSON.parse(buffer.subarray(4, n + 4)); buffer = buffer.subarray(n + 4);
      command(m).catch(() => stop(1));
    }
    if (buffer.length > 1_048_580) throw Error('IPC buffer limit');
  } catch { stop(1); }
});
process.stdin.on('end', () => stop(buffer.length ? 1 : 0));
process.stdin.on('error', () => stop(1));
process.stdout.on('error', () => stop(1));
const armDeadline = clock() + 5_000_000;
setInterval(() => { if (armed ? clock() >= lease : clock() >= armDeadline) stop(1); }, 50).unref();
emit({type: 'ready'});
