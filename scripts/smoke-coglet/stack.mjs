// Boots a fresh isolated Flightdeck (real Connector, Sidecar, native deck and, when built, the real
// Rust/Wasm Coglet guests) against the deterministic block-world adapter.
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
// Historical orchestration smoke, not acceptance of the daemon-only UI.
import { launch } from '../../examples/flightdeck/test-support/legacy-launch.mjs';
import { FakeWorld, startFakeAdapter, OWNER, BODY } from './world.mjs';
import { mockPlanner } from './planner.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
export const COGLET_BIN = process.env.COGLET_BIN ?? resolve(root, 'examples/coglet-companion/target/release/craftmax-coglet-companion');
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export async function until(fn, what, timeout = 30000) {
  const end = Date.now() + timeout;
  for (;;) {
    const v = await fn(); if (v) return v;
    if (Date.now() > end) throw Error(`timed out waiting for ${what}`);
    await sleep(100);
  }
}

// The guest wall deadline is tight (50 ms) and first compile of a cold host can miss it; a boot that dies
// in `--init` is retried on a fresh state dir (bounded), anything else fails immediately.
export async function bootMock(attempts = 4) {
  for (let i = 1; ; i++) {
    try { return await bootMockOnce(); } catch (error) {
      if (i >= attempts || !/deadline_exceeded|DeadlineExceeded/.test(String(error?.message ?? error))) throw error;
      console.error(`boot attempt ${i} missed the guest deadline, retrying on a fresh state dir`);
    }
  }
}

async function bootMockOnce() {
  if (!existsSync(COGLET_BIN)) throw Error(`Coglet binary missing (${COGLET_BIN}); run: bash examples/coglet-companion/build.sh --release`);
  const cleanups = [], t = { after: f => cleanups.push(f) };
  const world = new FakeWorld(), adapter = await startFakeAdapter(t, world), planner = mockPlanner(world);
  const dir = mkdtempSync(join(tmpdir(), 'coglet-smoke-')), token = join(dir, 'adapter-token');
  writeFileSync(token, adapter.config.token);
  const runtime = await launch({ CRAFTMAX_BODY: BODY, CRAFTMAX_OWNER: OWNER, ADAPTER_TOKEN_FILE: token, ADAPTER_URL: adapter.config.url,
    COMMAND_DECK_PORT: '0', CRAFTMAX_STATE_ROOT: join(dir, 'deck'), CRAFTMAX_INIT: '1', COGLET_BIN, LLM_MODEL: 'mock-planner',
    CRAFTMAX_MODELS: 'mock-planner,gpt-4.1,gpt-4.1-mini,o4-mini' }, { modelPort: planner });
  const stack = { mode: 'mock', origin: runtime.origin, world, planner, owner: OWNER, body: BODY, runtime,
    async close() { await runtime.close(); for (const f of cleanups.reverse()) await f(); rmSync(dir, { recursive: true, force: true }); } };
  return withHttp(stack);
}

export function withHttp(stack) {
  const { origin } = stack;
  stack.get = async path => { const r = await fetch(origin + path); if (!r.ok) throw Error(`${path} ${r.status}`); return r.json(); };
  stack.post = async (path, value) => { const r = await fetch(origin + path, { method: 'POST',
    headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(value) });
    return { status: r.status, data: await r.json().catch(() => null) }; };
  stack.overview = () => stack.get('/api/overview');
  // Send an owner turn and wait for the helper to go idle again (busy === false) with a reply.
  stack.say = async (text, { timeout = 60000 } = {}) => {
    const before = (await stack.overview()).chat.length;
    const res = await stack.post('/api/chat', { text });
    if (res.status !== 200) throw Error(`chat ${res.status} ${JSON.stringify(res.data)}`);
    // Fast can acknowledge while Slow admission is still deferred. An idle
    // snapshot plus that acknowledgement is not completion of this request.
    const mission = res.data?.id;
    await until(async () => {
      const o = await stack.overview(), goal = o.goals?.find(g => g.id === `goal-${mission}`);
      return typeof mission === 'string' && goal && goal.status !== 'active'
        && !o.status.busy && o.chat.slice(before).some(m => m.role === 'cogent' && m.message_id === mission);
    }, `reply to "${text}"`, timeout);
    const o = await stack.overview();
    return { overview: o, replies: o.chat.slice(before).filter(m => m.role === 'cogent' && m.message_id === mission), actions: o };
  };
  return stack;
}
