// Fast Loop episodic narrative memory: diffs consecutive mc.state ticks and adapter/chat events
// into a bounded, coalesced timeline. Advisory recall only: it never grants Minecraft authority.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export const TIMELINE_LIMIT = 100;
export const TIMELINE_COGLET = 'memory/timeline';
export const TIMELINE_TITLE = 'Recent Timeline';
// One bounded advisory file per owner/body, beside World-Memory under the state root.
export function createEpisodicTimeline({ target, owner, directory, env, sidecar, isClosing }) {
  const key = createHash('sha256').update(JSON.stringify({ owner, body: target })).digest('hex');
  const publish = snapshot => {
    if (isClosing()) return;
    sidecar.emit('memory.timeline', { body: target, ...snapshot });
    sidecar.emit('coglet.status', { name: TIMELINE_COGLET, health: 'running', class: 'memory',
      calls: snapshot.entries.length, data_revision: snapshot.revision });
  };
  const timeline = new EpisodicTimeline({ file: join(directory, 'episodic-timeline', `${key}.json`), onChange: publish,
    limit: Number(env.CRAFTMAX_TIMELINE_LIMIT ?? TIMELINE_LIMIT) });
  publish(timeline.snapshot());
  return timeline;
}
export const TIMELINE_INSTRUCTION = 'Observed recent events (oldest first), distilled by the Fast Loop from ticks, ' +
  'block changes, gaze, my actions and chat. When the owner asks what happened recently or what they were just doing, ' +
  'answer in natural first person using only these entries. Never invent events; if nothing relevant is listed, say I have not noticed anything.';
// Receipts are only trusted when an adapter says so; anything else is not narrated as an outcome.
const receiptStatus = receipt => {
  const result = receipt?.source === 'adapter' ? receipt.result : receipt?.error ? { status: 'failed' } : undefined;
  return typeof result?.status === 'string' ? result.status : 'unknown';
};
const ICONS = { move: '🚶', dig: '⛏', place: '🧱', gaze: '👁', action: '🤖', chat: '💬', presence: '👤' };
const COALESCE_MS = { move: 20_000, dig: 15_000, place: 15_000, gaze: 30_000, action: 30_000, chat: 0, presence: 0 };
const MIN_STEP = 2, DWELL_MS = 2000, ACTION_SETTLE_MS = 2000, TEXT_MAX = 140, TARGETS_MAX = 4;
const AIR = new Set(['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air']);
const cell = p => p && ['x', 'y', 'z'].every(k => Number.isFinite(p[k])) ? { x: Math.round(p.x), y: Math.round(p.y), z: Math.round(p.z) } : null;
const at = p => `(${p.x}, ${p.y}, ${p.z})`;
const name = block => String(block ?? 'block').replace(/^minecraft:/, '').replace(/_/g, ' ');
const clip = (text, max = TEXT_MAX) => {
  const plain = String(text ?? '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim();
  return plain.length > max ? plain.slice(0, max - 1) + '…' : plain;
};
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const list = items => items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items.at(-1);
const compass = (from, to) => {
  const dx = to.x - from.x, dz = to.z - from.z;
  return Math.abs(dx) >= Math.abs(dz) ? (dx >= 0 ? 'east' : 'west') : (dz >= 0 ? 'south' : 'north');
};
const tally = counts => list(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([block, n]) => `${n} ${block}`));
const describe = {
  'mc.goto': (a, ok) => ok ? (Number.isFinite(a.x) ? `walked to ${at(cell(a) ?? a)}` : 'came over to you') : 'walk',
  'mc.follow': (_a, ok) => ok ? 'started following you' : 'follow you',
  'mc.dig': (a, ok, n) => ok ? `dug ${plural(n, 'block')}${a.expectedBlock ? ` of ${name(a.expectedBlock)}` : ''}` : 'dig',
  'mc.place': (a, ok, n) => ok ? `placed ${plural(n, name(a.block) + ' block')}` : 'place a block',
  'mc.give': (_a, ok) => ok ? 'handed you items' : 'hand you items',
  'mc.stop': () => 'stopped what I was doing',
};
const verbal = { done: 'done', started: 'started' };

export function narrate(entry) {
  const d = entry.data ?? {};
  switch (entry.category) {
    case 'move': return d.distance >= MIN_STEP
      ? `You walked about ${Math.round(d.distance)} blocks${Math.hypot(d.to.x - d.from.x, d.to.z - d.from.z) >= d.distance * 0.8 ? ' ' + compass(d.from, d.to) : ' around'}, from ${at(d.from)} to ${at(d.to)}.`
      : `You moved around near ${at(d.to)}.`;
    case 'dig': case 'place': {
      const verb = entry.category === 'dig' ? 'dug' : 'placed', passive = entry.category === 'dig' ? 'removed' : 'added';
      const total = Object.values(d.blocks).reduce((a, b) => a + b, 0);
      return d.by === 'owner' ? `You ${verb} ${tally(d.blocks)} near ${at(d.near)}${total > 1 ? ` (${total} blocks)` : ''}.`
        : `${tally(d.blocks)} ${passive} near ${at(d.near)}.`;
    }
    case 'gaze': return `You looked at ${list(d.targets)}${d.at ? ` around ${at(d.at)}` : ''}.`;
    case 'presence': return d.online ? 'You came back online.' : 'You went offline.';
    case 'chat': return d.role === 'owner' ? `You told me: “${d.text}”` : `I answered: “${d.text}”`;
    case 'action': {
      const make = describe[d.op];
      if (!make) return `I ran ${d.op}.`;
      if (d.failed && !d.ok) return `I tried to ${make(d.args ?? {}, false)} but it ended ${d.status}.`;
      return `I ${make(d.args ?? {}, true, d.ok)}.${d.failed ? ` (${plural(d.failed, 'attempt')} did not finish)` : ''}`;
    }
    default: return '';
  }
}

export class EpisodicTimeline {
  constructor({ file, limit = TIMELINE_LIMIT, now = () => Date.now(), saveDelayMs = 1000, notifyDelayMs = 250, onChange } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw Error('Invalid timeline limit');
    Object.assign(this, { file, limit, now, saveDelayMs, notifyDelayMs, onChange });
    this.entries = []; this.seq = 0; this.revision = 0;
    this.prev = new Map(); this.gaze = new Map(); this.active = new Set(); this.settleUntil = 0;
    if (file) this.load();
  }
  load() {
    try {
      const saved = JSON.parse(readFileSync(this.file, 'utf8'));
      if (saved?.version !== 1 || !Array.isArray(saved.entries)) return;
      for (const e of saved.entries.slice(-this.limit)) {
        if (Number.isSafeInteger(e?.id) && Number.isFinite(e.at) && Math.abs(e.at) <= 8.64e15 && Number.isFinite(e.until) && Math.abs(e.until) <= 8.64e15 && e.category in ICONS &&
          typeof e.text === 'string' && e.text.length <= 400 && e.data && typeof e.data === 'object' && JSON.stringify(e.data).length <= 2048)
          this.entries.push({ id: e.id, at: e.at, until: e.until, category: e.category, count: e.count ?? 1, text: clip(e.text, 400), data: e.data, loaded: true });
      }
      this.seq = this.entries.reduce((m, e) => Math.max(m, e.id), 0);
    } catch { /* Missing or corrupt advisory memory starts empty; the next save replaces it. */ }
  }
  // Coalescing: merge into the latest compatible entry when nothing else happened since. Gaze never
  // breaks other categories; any non-gaze event breaks a gaze run.
  target(category, time, same) {
    const window = COALESCE_MS[category];
    if (!window) return null;
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const e = this.entries[i];
      if (e.category === category) return !e.loaded && time - e.until <= window && (!same || same(e.data)) ? e : null;
      if (category === 'gaze' || e.category !== 'gaze') return null;
    }
    return null;
  }
  record(category, data, merge, same) {
    const time = this.now(), existing = this.target(category, time, same);
    let entry = existing;
    if (existing) { merge(existing.data, data); existing.until = time; existing.count++; }
    else {
      entry = { id: ++this.seq, at: time, until: time, category, count: 1, text: '', data };
      this.entries.push(entry);
      if (this.entries.length > this.limit) this.entries.splice(0, this.entries.length - this.limit);
    }
    entry.text = narrate(entry);
    this.touch();
    return entry;
  }
  touch() {
    this.revision++;
    if (this.onChange && !this.notifying) {
      this.notifying = setTimeout(() => { this.notifying = undefined; this.onChange(this.snapshot()); }, this.notifyDelayMs);
      this.notifying.unref?.();
    }
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => { this.timer = undefined; try { this.flush(); } catch { /* advisory persistence failure must not crash the product */ } }, this.saveDelayMs);
    this.timer.unref?.();
  }
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    writeFileSync(temporary, JSON.stringify({ version: 1, entries: this.entries }), { mode: 0o600 });
    renameSync(temporary, this.file);
  }
  close() {
    if (this.notifying) { clearTimeout(this.notifying); this.notifying = undefined; }
    if (this.timer) this.flush();
  }

  /** One mc.state `data` object per body tick. Cheap diff; emits only meaningful deltas. */
  observeState(body, data) {
    if (!data || typeof data !== 'object') return;
    const time = this.now(), before = this.prev.get(body), helper = cell(data.pos), owner = data.owner ?? {};
    const ownerPos = cell(owner.pos);
    const blocks = Array.isArray(data.scan) ? data.scan : data.near;
    const near = Array.isArray(blocks) && data.truncated !== true
      ? new Map(blocks.flatMap(b => cell(b?.pos) && typeof b.block === 'string' ? [[at(cell(b.pos)), { pos: cell(b.pos), block: b.block }]] : []))
      : null;
    if (before) {
      if (typeof owner.online === 'boolean' && typeof before.online === 'boolean' && owner.online !== before.online)
        this.record('presence', { online: owner.online }, () => {});
      this.diffMove(before.ownerPos, ownerPos);
      this.diffBlocks(before, { helper, near }, ownerPos, time);
    }
    this.diffGaze(body, owner.snapshot?.looking_at ?? owner.looking_at, time);
    this.prev.set(body, { ownerPos: ownerPos && (!before?.ownerPos || Math.hypot(ownerPos.x - before.ownerPos.x, ownerPos.z - before.ownerPos.z) + Math.abs(ownerPos.y - before.ownerPos.y) * 0.5 >= MIN_STEP) ? ownerPos : before?.ownerPos, helper, near, online: owner.online ?? before?.online });
  }
  diffMove(from, to) {
    if (!from || !to) return;
    const step = Math.hypot(to.x - from.x, to.z - from.z) + Math.abs(to.y - from.y) * 0.5;
    if (step < MIN_STEP) return;
    this.record('move', { from, to, distance: step, steps: 1 }, (d, n) => {
      d.to = n.to; d.distance += n.distance; d.steps++;
    });
  }
  diffBlocks(before, now, ownerPos, time) {
    // Block frames are helper-relative: only same-position, untruncated frames are comparable, and
    // helper-driven edits are narrated from their receipts instead.
    if (!before.near || !now.near || !before.helper || !now.helper || at(before.helper) !== at(now.helper) ||
      this.active.size || time < this.settleUntil) return;
    const removed = {}, added = {}, spots = { dig: [], place: [] };
    // Visibility/caps change even with a stationary helper. Absence is never air;
    // narrate only changed cells explicitly present in both observations.
    for (const [key, b] of before.near) {
      const next = now.near.get(key);
      if (next?.block === b.block) continue;
      if (!next) continue;
      if (!AIR.has(b.block)) { removed[name(b.block)] = (removed[name(b.block)] ?? 0) + 1; spots.dig.push(b.pos); }
      if (!AIR.has(next.block)) { added[name(next.block)] = (added[name(next.block)] ?? 0) + 1; spots.place.push(next.pos); }
    }
    // A nearby owner is not proof of authorship (physics/other players also edit blocks).
    const by = () => 'unknown';
    for (const [category, blocks] of [['dig', removed], ['place', added]]) {
      const where = spots[category][0];
      if (!where) continue;
      this.record(category, { blocks, near: where, by: by(where) }, (d, n) => {
        for (const [k, v] of Object.entries(n.blocks)) d.blocks[k] = (d.blocks[k] ?? 0) + v;
        d.near = n.near; if (n.by !== d.by) d.by = 'unknown';
      });
    }
  }
  diffGaze(body, target, time) {
    const pos = cell(target), key = pos && typeof target.block === 'string' ? `${at(pos)}:${target.block}` : null;
    let pending = this.gaze.get(body);
    if (pending && pending.key !== key && !pending.recorded && time - pending.since >= DWELL_MS)
      this.recordGaze(pending.target);
    if (!key) { this.gaze.delete(body); return; }
    if (pending?.key !== key) { this.gaze.set(body, pending = { key, target, since: time, recorded: false }); return; }
    if (pending.recorded || time - pending.since < DWELL_MS) return;
    pending.recorded = true;
    this.recordGaze(target);
  }
  recordGaze(target) {
    const pos = cell(target), block = name(target.block);
    this.record('gaze', { targets: [block], at: pos }, (d, n) => {
      d.at = n.at;
      if (d.targets.at(-1) === block) return;
      d.targets.push(block); if (d.targets.length > TARGETS_MAX) d.targets.shift();
    });
  }
  /** Helper action lifecycle from the host action feed (mc.query is read-only noise and ignored). */
  observeAction(type, d) {
    if (!d?.op || d.op === 'mc.query' || (type !== 'action.start' && type !== 'action.result')) return;
    const id = d.id ?? d.message_id;
    if (type === 'action.start') { this.active.add(id); return; }
    this.active.delete(id);
    this.settleUntil = this.now() + ACTION_SETTLE_MS;
    const status = d.status ?? receiptStatus(d.receipt);
    if (!['done', 'started', 'rejected', 'failed', 'stuck', 'cancelled', 'timed_out', 'deadline'].includes(status)) return;
    const ok = status === 'done' || status === 'started';
    this.record('action', { op: d.op, args: clipArgs(d.args), ok: ok ? 1 : 0, failed: ok ? 0 : 1, status: verbal[status] ?? status }, (m, n) => {
      m.ok += n.ok; m.failed += n.failed; m.args = n.args; m.status = n.status;
    }, previous => previous.op === d.op && previous.status === (verbal[status] ?? status) && JSON.stringify(previous.args) === JSON.stringify(clipArgs(d.args)));
  }
  /** Record only the adapter-confirmed mc.reply, never the pre-gate Face draft. */
  observeReply(receipt) {
    const result = receipt?.source === 'adapter' ? receipt.result : undefined;
    if (result?.status !== 'done' || result.code !== 'shown' || typeof result.evidence?.shown !== 'string') return;
    return this.observeChat('self', result.evidence.shown);
  }
  observeChat(role, text) {
    const clean = clip(text);
    if (!clean || !['owner', 'self'].includes(role)) return undefined;
    return this.record('chat', { role, text: clean }, () => {});
  }
  snapshot() {
    return { coglet: TIMELINE_COGLET, title: TIMELINE_TITLE, capacity: this.limit, revision: this.revision,
      entries: this.entries.map(e => ({ id: e.id, at: e.at, until: e.until, category: e.category, icon: ICONS[e.category],
        count: e.count, text: e.text })) };
  }
  /** Bounded Slow Loop recall payload. Only observed entries; never raw state. */
  recall(limit = 24, { exclude } = {}) {
    const time = this.now();
    return this.entries.filter(e => e.id !== exclude).slice(-limit).map(e => ({ ago_s: Math.max(0, Math.round((time - e.until) / 1000)),
      at: new Date(e.at).toISOString(), category: e.category, text: e.text }));
  }
}
function clipArgs(args) {
  if (!args || typeof args !== 'object') return {};
  const out = {};
  for (const k of ['x', 'y', 'z']) if (Number.isFinite(args[k])) out[k] = args[k];
  for (const k of ['block', 'expectedBlock']) if (typeof args[k] === 'string') out[k] = args[k].slice(0, 80);
  return out;
}
