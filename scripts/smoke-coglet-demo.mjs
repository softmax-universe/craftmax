#!/usr/bin/env node
// Boot-up smoke for the native Coglet Flightdeck. Usage:
//   node scripts/smoke-coglet-demo.mjs [--scenario <id|all>] [--mode mock|live]
// mock (default, CI): real Connector/Sidecar/Flightdeck + real Rust/Wasm Coglets, deterministic block-world adapter and planner.
// live: scripts/demo-coglet.sh --smoke boots a real Fabric 26.4 server and passes CRAFTMAX_SMOKE_ORIGIN here.
import { scenarios, order, deferred } from './scenarios/index.mjs';
import { bootMock, withHttp } from './smoke-coglet/stack.mjs';
import { openDeck } from './smoke-coglet/dom.mjs';
import { steeringSmoke } from './smoke-coglet/steering.mjs';
import { voiceHudSmoke, assertNoHudErrors } from './smoke-coglet/voice-hud.mjs';
// Assert mid-turn chat is visible in Flightdeck before releasing the held op.
scenarios['s9-steering'] = { run: steeringSmoke };
order.push('s9-steering');

const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i < 0 ? undefined : args[i + 1]; };
const pick = opt('--scenario') ?? 'all', mode = opt('--mode') ?? (process.env.CRAFTMAX_SMOKE_ORIGIN ? 'live' : 'mock');
if (args.includes('--list')) { console.log([...order, ...deferred.map(d => d + ' (deferred)')].join('\n')); process.exit(0); }
const ids = pick === 'all' ? order : pick.split(',');
for (const id of ids) if (!scenarios[id]) { console.error(`unknown or deferred scenario: ${id}`); process.exit(2); }

let failures = 0;
// Every scenario boots its own fresh stack; S8 runs in each (cross-cutting) after the scenario's own checks.
for (const id of ids.filter(i => i !== 's8-ui-hygiene')) {
  const stack = mode === 'live' ? withHttp({ mode, origin: process.env.CRAFTMAX_SMOKE_ORIGIN, close() {} }) : await bootMock();
  const deck = await openDeck(stack.origin), ctx = { deck };
  const started = Date.now();
  try {
    if (id !== 's0-boot') await scenarios['s0-boot'].run(stack, ctx);
    await scenarios[id].run(stack, ctx);
    if (mode === 'live') await voiceHudSmoke(stack);
    if (ids.includes('s8-ui-hygiene')) await scenarios['s8-ui-hygiene'].run(stack, ctx);
    if (mode === 'live') assertNoHudErrors(await stack.get('/api/trace'));
    console.log(`PASS ${id} (${Date.now() - started} ms)`);
  } catch (error) {
    failures++; console.error(`FAIL ${id}: ${error.stack ?? error}`);
  } finally { await deck.close(); await stack.close(); }
}
if (ids.length === 1 && ids[0] === 's8-ui-hygiene') { console.error('s8-ui-hygiene is a gate; run with another scenario'); process.exit(2); }
console.log(failures ? `${failures} scenario(s) failed` : `smoke ok: ${ids.join(', ')}`);
process.exit(failures ? 1 : 0);
