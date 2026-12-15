// Fast Loop episodic narrative memory: diffs consecutive mc.state ticks and adapter/chat events
// into a bounded, coalesced timeline. Advisory recall only: it never grants Minecraft authority.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { TemporalTimeline } from './vendor/coglet/temporal-compression.mjs';

export const TIMELINE_LIMIT = 20;
export const TIMELINE_COGLET = 'memory/timeline';
export const TIMELINE_TITLE = 'Recent Timeline';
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
// Build/clear actions are aggregated per op (across args, materials and interleaved passive owner
// ticks) so a burst of N calls reads as one line with the total blocks and materials.
const AGGREGATE_OPS = new Set(['mc.fill_area', 'mc.clear_area', 'mc.blueprint', 'mc.place', 'mc.dig']);
const MATERIALS_MAX = 8;
const addMaterial = (materials, block, n) => {
  const key = clip(name(block), 80), slot = key in materials || Object.keys(materials).length < MATERIALS_MAX ? key : 'other blocks';
  materials[slot] = (materials[slot] ?? 0) + n;
};
const mergeMaterials = (into, from) => { for (const [k, v] of Object.entries(from ?? {})) addMaterial(into, k, v); };
const materialText = (materials, max = 4) => {
  const items = Object.entries(materials ?? {}).sort((a, b) => b[1] - a[1]);
  const shown = items.slice(0, max).map(([block, n]) => `${n} ${n > 1 && /\b(log|stem|slab|stair)$/.test(block) ? block + 's' : block}`);
  if (items.length > max) shown.push(`${items.slice(max).reduce((a, [, n]) => a + n, 0)} other blocks`);
  return list(shown);
};
// Block count and material tally come only from adapter receipts; absent evidence counts 0 blocks.
function outcomeOf(op, args, receipt, ok) {
  const evidence = receipt?.source === 'adapter' ? receipt.result?.evidence : undefined;
  const changed = Array.isArray(evidence?.changed) ? evidence.changed : [];
  const materials = {};
  const completed = Number.isFinite(evidence?.completed) && evidence.completed >= 0 ? Math.round(evidence.completed) : null;
  {
    const side = op === 'mc.dig' || op === 'mc.clear_area' ? 'from' : 'to';
    for (const c of changed) if (typeof c?.[side] === 'string' && !AIR.has(c[side])) addMaterial(materials, c[side], 1);
  }
  const blocks = completed ?? (changed.length || (ok && (op === 'mc.place' || op === 'mc.dig') ? 1 : 0));
  if (!Object.keys(materials).length && blocks) {
    const hint = op === 'mc.dig' ? args?.expectedBlock : op === 'mc.clear_area' ? undefined : args?.block;
    if (typeof hint === 'string') addMaterial(materials, hint, blocks);
  }
  return { blocks, materials };
}
const from = d => Object.keys(d.materials ?? {}).length ? ` from ${materialText(d.materials)}` : '';
const describe = {
  'mc.goto': (a, ok) => ok ? (Number.isFinite(a.x) ? `walked to ${at(cell(a) ?? a)}` : 'came over to you') : 'walk',
  'mc.follow': (_a, ok) => ok ? 'started following you' : 'follow you',
  'mc.dig': (a, ok, n, d) => ok ? `dug ${plural(d.blocks ?? n, 'block')}${Object.keys(d.materials ?? {}).length ? ` of ${list(Object.keys(d.materials).slice(0, 4))}` : a.expectedBlock ? ` of ${name(a.expectedBlock)}` : ''}` : 'dig',
  'mc.place': (a, ok, n, d) => {
    if (!ok) return 'place a block';
    const kinds = Object.keys(d.materials ?? {}), total = d.blocks ?? n;
    return kinds.length > 1 ? `placed ${materialText(d.materials)}` : `placed ${plural(total, (kinds[0] ?? name(a.block)) + ' block')}`;
  },
  'mc.fill_area': (_a, ok, _n, d) => ok
    ? (d.blocks ? `filled ${Object.keys(d.materials ?? {}).length ? materialText(d.materials) : plural(d.blocks, 'block')}` : 'finished filling with no confirmed block changes')
    : 'fill an area',
  'mc.clear_area': (_a, ok, _n, d) => ok ? (d.blocks ? `cleared ${plural(d.blocks, 'block')}` : 'finished clearing with no confirmed block changes') : 'clear an area',
  'mc.blueprint': (_a, ok, n, d) => ok
    ? (d.blocks ? `built ${n > 1 || !d.shape ? plural(n, 'structure') : `a ${d.shape}`}${from(d)}` : 'finished a blueprint with no confirmed block changes')
    : 'build a structure',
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
      if (d.failed && !d.ok) {
        const partial = AGGREGATE_OPS.has(d.op) && d.blocks > 0
          ? (d.op === 'mc.blueprint' ? `placed ${plural(d.blocks, 'block')} toward a structure` : make(d.args ?? {}, true, 1, d)) : null;
        return partial ? `I ${partial} before the work ended ${d.status}.`
          : `I tried to ${make(d.args ?? {}, false, 0, d)} but it ended ${d.status}.`;
      }
      const bursts = AGGREGATE_OPS.has(d.op) && d.op !== 'mc.blueprint' && d.ok > 1 ? ` (${d.ok} ops)` : '';
      return `I ${make(d.args ?? {}, true, d.ok, d)}${bursts}.${d.failed ? ` (${plural(d.failed, 'attempt')} did not finish)` : ''}`;
    }
    default: return '';
  }
}

export class EpisodicTimeline {
  constructor({ file, limit = TIMELINE_LIMIT, now = () => Date.now(), saveDelayMs = 1000, notifyDelayMs = 250, onChange, summarizer, onFacts, summaryTimeoutMs = 250, compression = {} } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw Error('Invalid timeline limit');
    Object.assign(this, { file, limit, now, saveDelayMs, notifyDelayMs, onChange });
    this.entries = []; this.seq = 0; this.revision = 0;
    this.temporal = new TemporalTimeline({ ...compression, hot_limit: limit, rollup_chunk: limit < 10 ? 1 : 10 });
    this.raw = new Map(); this.pending = new Set(); this.summarizer = summarizer; this.onFacts = onFacts;
    this.summaryTimeoutMs = summaryTimeoutMs; this.tail = null;
    this.prev = new Map(); this.gaze = new Map(); this.active = new Set(); this.settleUntil = 0;
    if (file) this.load();
  }
  load() {
    try {
      const saved = JSON.parse(readFileSync(this.file, 'utf8'));
      if (saved?.version === 2) {
        const temporal = TemporalTimeline.deserialize(saved.temporal);
        const raw = new Map(saved.raw);
        // Do not accept links without their original CraftMax records.
        for (const e of temporal.queryEvents()) if (!raw.has(Number(e.text.match(/^#(\d+) /)?.[1]))) throw Error('Missing raw event');
        this.temporal = temporal; this.raw = raw; this.seq = saved.seq;
        this.entries = saved.entries.map(e => ({ ...e, loaded: true }));
        for (const id of saved.pending ?? []) if (raw.has(id) && !temporal.queryEvents().some(e => e.text.startsWith(`#${id} `))) this.admit(raw.get(id));
        return;
      }
      if (saved?.version !== 1 || !Array.isArray(saved.entries)) return;
      for (const e of saved.entries) {
        if (Number.isSafeInteger(e?.id) && Number.isFinite(e.at) && Math.abs(e.at) <= 8.64e15 && Number.isFinite(e.until) && Math.abs(e.until) <= 8.64e15 && e.category in ICONS &&
          typeof e.text === 'string' && e.text.length <= 400 && e.data && typeof e.data === 'object' && JSON.stringify(e.data).length <= 2048)
          this.entries.push({ id: e.id, at: e.at, until: e.until, category: e.category, count: e.count ?? 1, text: clip(e.text, 400), data: e.data, loaded: true });
      }
      this.seq = this.entries.reduce((m, e) => Math.max(m, e.id), 0);
      const loaded = this.entries; this.entries = [];
      for (const entry of loaded) { this.entries.push(entry); this.raw.set(entry.id, entry); this.admit(entry); }
    } catch { /* Missing or corrupt advisory memory starts empty; the next save replaces it. */ }
  }
  // Coalescing: merge into the latest compatible entry when nothing else happened since. Gaze never
  // breaks other categories; any non-gaze event breaks a gaze run.
  target(category, time, same) {
    const window = COALESCE_MS[category];
    if (!window) return null;
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const e = this.entries[i];
      if (e.category === category) return !this.temporal.event_archive.has(`e${e.id}`) && !e.loaded && time - e.until <= window && (!same || same(e.data)) ? e : null;
      // The owner watching Pip build is passive: their gaze/walk ticks never split a build/clear burst.
      if (category === 'gaze' || (e.category !== 'gaze' && !(category === 'action' && e.category === 'move'))) return null;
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
    entry.text = clip(narrate(entry), 400);
    this.raw.set(entry.id, entry);
    if (!existing) this.admit(entry);
    else {
      const event = this.temporal.l0.find(e => Number(e.text.match(/^#(\d+) /)?.[1]) === entry.id);
      if (event) event.text = this.eventText(entry);
    }
    this.touch();
    return entry;
  }
  eventText(entry) { return `#${entry.id} ${entry.text}`; }
  admit(entry) {
    const hooks = { summarizer: this.summarizer, facts: events => {
      const rows = events.map(e => this.raw.get(Number(e.text.match(/^#(\d+) /)?.[1]))).filter(Boolean);
      try { this.onFacts?.(structuredClone(rows)); } catch { /* advisory hook */ }
      return [];
    } };
    const append = () => {
      const time = Math.max(0, Math.trunc(entry.at), this.temporal.last_ms ?? 0);
      if (!this.summarizer) return this.temporal.append(time, this.eventText(entry), { hooks });
      // Commit a complete snapshot, never persist a half-consolidated generator.
      const staged = TemporalTimeline.deserialize(this.temporal.toObject());
      return staged.appendAsync(time, this.eventText(entry), { hooks, timeoutMs: this.summaryTimeoutMs }).then(report => {
        for (const event of staged.l0) {
          const row = this.raw.get(Number(event.text.match(/^#(\d+) /)?.[1]));
          if (row) event.text = this.eventText(row);
        }
        this.temporal = staged;
        return report;
      });
    };
    if (!this.summarizer) { append(); this.syncHot(); return; }
    this.pending.add(entry.id);
    this.tail = (this.tail ?? Promise.resolve()).then(append).then(() => {
      this.pending.delete(entry.id); this.syncHot(); this.touch();
    });
  }
  importLegacy(entries) {
    this.entries = []; this.raw = new Map(); this.seq = 0;
    this.temporal = new TemporalTimeline(this.temporal.config);
    for (const entry of entries) {
      const row = { ...entry, id: ++this.seq, loaded: true };
      this.entries.push(row); this.raw.set(row.id, row);
      // Migration is offline and deterministic, never queues model work.
      this.temporal.append(Math.max(0, Math.trunc(row.at), this.temporal.last_ms ?? 0), this.eventText(row));
      this.syncHot();
    }
  }
  syncHot() {
    const ids = new Set(this.temporal.l0.map(e => Number(e.text.match(/^#(\d+) /)?.[1])));
    this.entries = this.entries.filter(e => ids.has(e.id) || this.pending.has(e.id));
  }
  async settled() { await this.tail; }
  /** Immutable summaries first; hot text only changes while a burst remains live. */
  context({ exclude } = {}) {
    const { prefix, facts } = this.temporal.render();
    const hot = this.entries.filter(e => e.id !== exclude).map(e => `- ${this.eventText(e)}\n`).join('');
    return prefix + facts + (hot ? '## Now (L0)\n' + hot : '');
  }
  drillDown(id) {
    return this.temporal.eventsFor(id).map(e => this.raw.get(Number(e.text.match(/^#(\d+) /)?.[1]))).filter(Boolean).map(e => structuredClone(e));
  }
  touch() {
    this.revision++;
    if (!this.closed && this.onChange && !this.notifying) {
      this.notifying = setTimeout(() => { this.notifying = undefined; this.onChange(this.snapshot()); }, this.notifyDelayMs);
      this.notifying.unref?.();
    }
    if (this.closed || !this.file || this.timer) return;
    this.timer = setTimeout(() => { this.timer = undefined; try { this.flush(); } catch { /* advisory persistence failure must not crash the product */ } }, this.saveDelayMs);
    this.timer.unref?.();
  }
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 });
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    writeFileSync(temporary, JSON.stringify({ version: 2, entries: this.entries, seq: this.seq, temporal: this.temporal.toObject(), raw: [...this.raw], pending: [...this.pending] }), { mode: 0o600 });
    renameSync(temporary, this.file);
  }
  close() {
    if (this.notifying) { clearTimeout(this.notifying); this.notifying = undefined; }
    if (this.timer) this.flush();
    this.closed = true;
    return this.settled().then(() => { if (this.file) this.flush(); }).catch(() => {});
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
    const args = clipArgs(d.args), shown = verbal[status] ?? status, aggregate = AGGREGATE_OPS.has(d.op);
    const { blocks, materials } = outcomeOf(d.op, args, d.receipt, ok);
    const data = { op: d.op, args, ok: ok ? 1 : 0, failed: ok ? 0 : 1, status: shown };
    if (aggregate) {
      Object.assign(data, { blocks, materials });
      if (d.op === 'mc.blueprint') data.shape = typeof d.args?.shape === 'string' ? d.args.shape.slice(0, 20) : null;
    }
    this.record('action', data, (m, n) => {
      m.ok += n.ok; m.failed += n.failed; m.args = n.args; m.status = n.status;
      if (!aggregate) return;
      m.blocks += n.blocks; mergeMaterials(m.materials, n.materials);
      if (m.shape !== n.shape) m.shape = null;
    }, previous => previous.op === d.op && previous.status === shown &&
      (aggregate || JSON.stringify(previous.args) === JSON.stringify(args)));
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
      tiers: this.hierarchy(),
      entries: this.entries.map(e => ({ id: e.id, at: e.at, until: e.until, category: e.category, icon: ICONS[e.category],
        count: e.count, text: e.text })) };
  }
  children(id) {
    const parent = this.temporal.summary(id);
    if (!parent) return [];
    return parent.children.map(childId => {
      const child = this.temporal.summary(childId);
      if (child) { const { children, ...row } = child; return { ...row, expandable: true }; }
      const event = this.temporal.event(childId);
      const row = this.raw.get(Number(event?.text.match(/^#(\d+) /)?.[1]));
      return row ? structuredClone(row) : { id: childId, text: event?.text ?? '' };
    });
  }
  hierarchy() {
    const leaf = e => ({ id: e.id, at: e.at, until: e.until, category: e.category, icon: ICONS[e.category], count: e.count, text: e.text });
    const summary = s => ({ ...s, children: s.children.map(id => {
      const child = this.temporal.summary(id);
      if (child) return summary(child);
      const event = this.temporal.event(id);
      const row = this.raw.get(Number(event?.text.match(/^#(\d+) /)?.[1]));
      return row ? leaf(row) : { id, text: event?.text ?? '' };
    }) });
    return { l0: this.entries.map(leaf), l1: this.temporal.l1.map(summary), l2: this.temporal.l2.map(summary) };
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
  for (const k of ['x2', 'y2', 'z2']) if (Number.isFinite(args[k])) out[k] = args[k];
  for (const k of ['block', 'expectedBlock']) if (typeof args[k] === 'string') out[k] = args[k].slice(0, 80);
  return out;
}
