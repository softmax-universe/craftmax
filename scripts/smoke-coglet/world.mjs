// Deterministic in-memory Fabric stand-in for the CI smoke: a block map behind a real
// Connector WebSocket endpoint, so NativeProduct, Sidecar and Flightdeck run unmodified.
import { endpoint, bodyId } from '../../connector/test/endpoint.mjs';

export const OWNER = 'p_19c2b04d';
export const BODY = bodyId(1);
const OPS = ['mc.goto', 'mc.follow', 'mc.dig', 'mc.place', 'mc.query', 'mc.stop', 'mc.reply', 'mc.fill_area', 'mc.clear_area', 'mc.blueprint'];
const key = (x, y, z) => `${x},${y},${z}`;
const near = (_a, b) => ({ x: b.x + 2, y: b.y + 1, z: b.z });

export class FakeWorld {
  constructor() { this.blocks = new Map(); this.owner = { x: 100, y: 64, z: 100 }; this.helper = { x: 90, y: 66, z: 90 };
    this.replies = []; this.ops = []; this.ground = 63; }
  blockAt(x, y, z) { return this.blocks.get(key(x, y, z)) ?? (y <= this.ground ? 'minecraft:stone' : 'minecraft:air'); }
  set(x, y, z, to) { const from = this.blockAt(x, y, z); this.blocks.set(key(x, y, z), to); return { pos: { x, y, z }, from, to }; }
  count(block) { return [...this.blocks.values()].filter(b => b === block).length; }
  movePlayer(pos) { this.owner = { ...pos }; if (this.following) this.helper = near(this.helper, this.owner); this.pushState?.(); }
  distance() { return Math.hypot(this.helper.x - this.owner.x, this.helper.y - this.owner.y, this.helper.z - this.owner.z); }
  state() {
    const cell = p => ({ x: Math.round(p.x), y: Math.round(p.y), z: Math.round(p.z) });
    return { pos: cell(this.helper), task: null, hp: 20, inventory: [], near: [], scan: [], entities: [],
      owner: { online: true, away_work: 'off', player: OWNER, pos: cell(this.owner), stop_epoch: 'e1',
        snapshot: { version: 1, captured_at: 1797069000000, pos: this.owner, yaw: 0, pitch: 0, look: { x: 0, y: 0, z: 1 },
          looking_at: { x: Math.round(this.owner.x), y: this.ground, z: Math.round(this.owner.z) + 3, block: 'minecraft:grass_block', face: 'up', distance: 3 },
          entity: null, under_feet: null } } };
  }
  fill({ x, y, z, x2, y2, z2, block, hollow }) {
    const changed = [], skipped = [];
    const [ax, bx] = [Math.min(x, x2), Math.max(x, x2)], [ay, by] = [Math.min(y, y2), Math.max(y, y2)], [az, bz] = [Math.min(z, z2), Math.max(z, z2)];
    for (let i = ax; i <= bx; i++) for (let j = ay; j <= by; j++) for (let k = az; k <= bz; k++) {
      if (hollow && i > ax && i < bx && j > ay && j < by && k > az && k < bz) continue;
      changed.push(this.set(i, j, k, block));
    }
    return { changed, skipped, completed: changed.length };
  }
  respond(frame) {
    const { method, params } = frame, args = params.args ?? {};
    this.ops.push({ op: method, args });
    const done = (code, evidence) => ({ status: 'done', code, note: '', evidence });
    switch (method) {
      case 'mc.reply': this.replies.push(args.text); return done('shown', { shown: args.text, moderation: 'passed' });
      case 'mc.goto': this.helper = near(this.helper, this.owner); this.pushState?.(); return done('arrived', { pos: this.helper });
      case 'mc.follow': this.helper = near(this.helper, this.owner); this.following = true; this.pushState?.();
        return done('deadline_reached', { pos: this.helper });
      case 'mc.fill_area': { const r = this.fill(args); this.pushState?.(); return done('area_filled', { ...r, held: null }); }
      case 'mc.place': { const c = this.set(args.x, args.y, args.z, args.block); return done('placed', { changed: [c], held: null }); }
      case 'mc.query': {
        if (args.what === 'ground') return done('queried', { what: 'ground', ground: { pos: { x: this.owner.x, y: this.ground, z: this.owner.z }, block: 'minecraft:grass_block' } });
        const blocks = [...this.blocks].slice(0, 256).map(([k, block]) => { const [x, y, z] = k.split(',').map(Number); return { pos: { x, y, z }, block }; });
        return done('queried', { what: 'nearest_blocks', blocks });
      }
      case 'mc.stop': this.following = false; return done('stopped', { cancelled: null });
      default: return { status: 'failed', code: 'unsupported', note: method, evidence: {} };
    }
  }
}

export async function startFakeAdapter(t, world) {
  const adapter = await endpoint(t, { id: 'paper', bodies: [BODY], ops: OPS });
  let sockets = new Set(), seq = 100;
  adapter.announce = (ws, body) => {
    sockets.add(ws);
    ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'body.appeared', params: { seq: ++ws.seq, at: Date.now(), body, data: {
      kind: 'allay', name: '[AI] Pip', owner: { player: OWNER, data_class: 'adult', online: true, away_work: 'off' }, pos: world.helper,
      capabilities: { moves: 'fly', inventory_stacks: 36, ops: OPS, handoff: false, data_class: true, creative: true } } } }));
  };
  world.pushState = () => { for (const ws of sockets) if (ws.readyState === 1)
    ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'mc.state', params: { seq: ++ws.seq, at: Date.now(), body: BODY, data: world.state() } })); };
  adapter.respond = async (ws, frame) => {
    if (frame.method === 'hello') return;
    const result = await world.respond(frame);
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: frame.id, result }));
    setTimeout(() => world.pushState(), 20);
  };
  const timer = setInterval(() => world.pushState(), 3000); timer.unref();
  t.after(() => clearInterval(timer));
  return adapter;
}
