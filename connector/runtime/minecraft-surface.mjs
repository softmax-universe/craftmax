// Product actuator, not a second WorkRouter. Only a trusted host may construct
// this object; requests must come from minecraft-native::assign, never a socket
// carrying arbitrary JSON. The native Store owns durable assignment/completion.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { validateParams } from '../../driver/src/schema.mjs';

const helperCatalogURL = new URL('../../coglets/minecraft-helper/helper.catalog.v1.json', import.meta.url);
export const HELPER_PIN = readFileSync(new URL('../../coglets/minecraft-helper/helper.catalog.v1.sha256', import.meta.url), 'utf8').trim();
function helperCatalogBytes() {
  const bytes = readFileSync(helperCatalogURL);
  if (createHash('sha256').update(bytes).digest('hex') !== HELPER_PIN) throw Error('Helper catalog digest mismatch');
  return bytes;
}
const catalogURL = new URL('./minecraft.catalog.v1.json', import.meta.url);
export const MINECRAFT_PIN = readFileSync(new URL('./minecraft.catalog.v1.sha256', import.meta.url), 'utf8').trim();
export function catalogBytes() {
  const bytes = readFileSync(catalogURL);
  if (createHash('sha256').update(bytes).digest('hex') !== MINECRAFT_PIN) throw Error('Minecraft catalog digest mismatch');
  return bytes;
}
const kinds = new Set(['minecraft.helper.act', 'minecraft.helper.query', 'minecraft.villager.move',
  'minecraft.villager.look', 'minecraft.villager.say', 'minecraft.villager.say_local']);
const tuple = ['request', 'owner', 'executor', 'turn', 'call', 'epoch', 'deadline'];
const clone = value => structuredClone(value);
const position = p => p && ['x', 'y', 'z'].every(k => Number.isFinite(p[k]));

export class MinecraftSurface {
  #binding; #seen = new Set(); #subscribers = new Map(); #client; #now; #current; #locate; #speak; #helperCommands;
  constructor({ binding, client, now, current, locate, speak, helperCommands = false }) {
    catalogBytes();
    if (helperCommands) helperCatalogBytes();
    if (typeof helperCommands !== 'boolean' || (helperCommands && binding?.type !== 'helper')) throw Error('invalid helper profile');
    this.#helperCommands = helperCommands;
    if (!binding || !['helper', 'villager'].includes(binding.type) || !binding.body?.startsWith('h_') ||
        !binding.owner || !binding.executor || !binding.target || typeof client?.act !== 'function' ||
        typeof now !== 'function' || typeof current !== 'function' || typeof locate !== 'function') throw Error('trusted body binding required');
    this.#binding = clone(binding); this.#client = client; this.#now = now;
    this.#current = current; this.#locate = locate; this.#speak = speak;
  }
  // Trusted provisioning only. Position is obtained afresh from the host, not
  // from a subscriber's work payload. No backlog or replay after unsubscribe.
  subscribe(id, { location, receive }) {
    if (!id || this.#subscribers.has(id) || this.#subscribers.size >= 64 ||
        typeof location !== 'function' || typeof receive !== 'function') throw Error('invalid subscription');
    const subscription = { location, receive };
    this.#subscribers.set(id, subscription);
    return () => { if (this.#subscribers.get(id) === subscription) this.#subscribers.delete(id); };
  }
  #fanout(request, result, at) {
    // Private villager.say replies must NEVER leak to sibling Coglets or voice.
    if (request.kind !== 'minecraft.villager.say_local' || result?.status !== 'done' || result.code !== 'shown' ||
        !['passed', 'rewritten'].includes(result.evidence?.moderation) || typeof result.evidence?.shown !== 'string' ||
        !result.evidence.shown.length || result.evidence.shown.length > 1000 || !position(at?.pos) || !at.world) return;
    const event = { op: 'villager.said', request: request.request, speaker: request.body,
      world: at.world, position: clone(at.pos), text: result.evidence.shown, moderation: result.evidence.moderation };
    for (const [id, sub] of this.#subscribers) {
      if (id === this.#binding.executor) continue;
      try {
        const listener = sub.location();
        if (!this.#current() || !position(listener?.pos) || listener.world !== at.world ||
            ['x', 'y', 'z'].reduce((sum, k) => sum + (listener.pos[k] - at.pos[k]) ** 2, 0) > 144) continue;
        // Each recipient receives an independent snapshot. Async failures cannot
        // turn confirmed adapter effects into retries or block another listener.
        Promise.resolve(sub.receive(clone(event))).catch(() => {});
      } catch { /* A failed subscriber has no effect on other recipients. */ }
    }
  }
  async executeAssigned(assigned) {
    const r = clone(assigned), b = this.#binding;
    if (!this.#current() || r.catalog !== (this.#helperCommands ? HELPER_PIN : MINECRAFT_PIN) || !kinds.has(r.kind) ||
        r.owner !== b.owner || r.executor !== b.executor || r.body !== b.body || r.target !== b.target ||
        (r.kind.startsWith('minecraft.villager.') ? b.type !== 'villager' : b.type !== 'helper') ||
        !Number.isSafeInteger(r.deadline) || this.#now() >= r.deadline) throw Error('assignment authority mismatch');
    if (!/^[0-9a-f]{32}$/.test(r.request) || this.#seen.has(r.request) || this.#seen.size >= 65536) throw Error('duplicate/full assignment custody');
    let op, args;
    if (r.kind === 'minecraft.helper.act') {
      ({ op, args } = r.payload ?? {});
      const allowed = this.#helperCommands ? ['mc.goto', 'mc.stop', 'mc.dig', 'mc.follow', 'mc.place'] : ['mc.goto', 'mc.stop', 'mc.dig'];
      if (!allowed.includes(op)) throw Error('unsupported helper intent');
    } else {
      op = r.kind === 'minecraft.helper.query' ? 'mc.query' : r.kind.slice('minecraft.'.length);
      args = r.payload;
    }
    const seconds = Math.min(60, Math.floor((r.deadline - this.#now()) / 1_000_000));
    if (seconds < 1 || !validateParams(op, { body: b.body, deadline_s: seconds, args }).ok ||
        (op === 'villager.say' && args.villager !== b.body)) throw Error('invalid actuator payload');
    this.#seen.add(r.request); // Never retry a possibly-entered actuator, even on a rejected completion.
    const report = Object.fromEntries(tuple.map(k => [k, r[k]]));
    let outcome;
    try {
      if (!this.#current() || this.#now() >= r.deadline) throw Error('expired');
      outcome = ['villager.say', 'villager.say_local'].includes(op)
        ? await this.#speak?.({ op, body: b.body, args: clone(args), request: clone(r), deadline_s: seconds })
        : await this.#client.act(op, b.body, clone(args), { deadline_s: seconds,
          admit: () => this.#current() && this.#now() < r.deadline });
    } catch { outcome = null; }
    // Only an actual adapter receipt closes physical success. Local transport
    // dispositions are unknown effects, never successful or automatically retried.
    const result = outcome?.source === 'adapter' ? outcome.result : null;
    report.status = result?.status === 'done' ? 'succeeded' : 'failed';
    report.summary = result?.status === 'done' ? `Minecraft ${result.code}` : 'Minecraft work did not confirm success';
    if (this.#helperCommands && result?.status === 'done') {
      // A bounded confirmed query result reaches the helper/Face, not just an
      // optimistic label. Never reflect local transport failures as evidence.
      const summary = JSON.stringify({ op, code: result.code, evidence: result.evidence ?? null });
      report.summary = Buffer.byteLength(summary) <= 2048 ? summary : JSON.stringify({ op, code: result.code, evidence_truncated: true });
    }
    if (report.status === 'failed') report.error = { code: 'unavailable', message: 'Actuator refused or effect unknown', retryable: false };
    if (this.#current()) this.#fanout(r, result, this.#locate(b.body));
    return { report, outcome };
  }
}
