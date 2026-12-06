#!/usr/bin/env node
// Slice 0 allay-control spike: the pass check from docs/demo/adapter.md#the-allay-body.
//
//   1. Hold: an untouched helper allay, holding a diamond, with a dropped diamond and a note block being played
//      nearby, stays within one block of where it was put for HOLD_S seconds (60).
//   2. Fly: it reaches a target 20 blocks away on the far side of a 5-high wall in under 20 s.
//
// Positions come from two views: the server (over RCON) and the owner client (Mineflayer). Both must pass.
// Needs `demo/server.sh up`; reads MC_PORT, RCON_PORT and RCON_PASSWORD from the environment (demo/server.sh env).
//
//   node spike/allay-control.mjs [--method A|B] [--hold-s 60] [--out evidence.json]
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { Rcon } from '../src/rcon.mjs';
import { joinOwner } from '../src/owner.mjs';

const { values: opt } = parseArgs({ options: {
  method: { type: 'string', default: 'A' },
  'hold-s': { type: 'string', default: '60' },
  out: { type: 'string' },
} });
const METHOD = opt.method.toUpperCase();
const HOLD_S = Number(opt['hold-s']);
const env = process.env;
if (!env.RCON_PASSWORD) { console.error('RCON_PASSWORD is not set: eval "$(demo/server.sh env)" first'); process.exit(2); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const log = (...a) => console.log(new Date().toISOString().slice(11, 23), ...a);

const HOME = { x: 0.5, y: 79, z: 0.5 };
const TARGET = { x: 20.5, y: 78, z: 0.5 };
const FLY_LIMIT_S = 20;

const rcon = await Rcon.connect({ host: env.MC_HOST || '127.0.0.1', port: Number(env.RCON_PORT || 25675), password: env.RCON_PASSWORD });
const run = async (cmd) => (await rcon.run(cmd)).trim();
const evidence = { method: METHOD, hold_s: HOLD_S, started: new Date().toISOString() };
let owner;

try {
  // A clean, quiet stage: an empty box of air on the flat world's stone floor (surface y=77).
  for (const c of ['gamerule doMobSpawning false', 'gamerule doDaylightCycle false', 'time set day', 'gamerule sendCommandFeedback false',
    'cmspike clear', 'kill @e[type=item]', 'fill -6 77 -10 30 90 10 air']) await run(c);

  owner = await joinOwner({ host: env.MC_HOST || '127.0.0.1', port: Number(env.MC_PORT || 25665), username: 'Owner' });
  await run('tp Owner -4 77 0.5 -90 0');
  log('owner joined');

  // Bait for vanilla allay behaviour: a note block it can hear and a dropped item matching the one it holds.
  await run('setblock 3 77 3 note_block');
  await run('summon item 2.5 77 -1.5 {Item:{id:"minecraft:diamond",count:1}}');
  const spawned = await run(`cmspike spawn ${METHOD} ${HOME.x} ${HOME.y} ${HOME.z}`);
  const uuid = spawned.match(/spawned ([0-9a-f-]{36})/)?.[1];
  if (!uuid) throw new Error(`spawn failed: ${spawned}`);
  await run(`item replace entity ${uuid} weapon.mainhand with minecraft:diamond`);
  evidence.uuid = uuid;
  log('spawned', uuid);

  const serverPos = async () => {
    const m = (await run(`cmspike pos ${uuid}`)).match(/pos (\S+) (\S+) (\S+)/);
    return m ? { x: +m[1], y: +m[2], z: +m[3] } : null;
  };
  const clientPos = () => {
    const e = owner.entityByUuid(uuid);
    return e ? { x: e.position.x, y: e.position.y, z: e.position.z } : null;
  };

  // The owner client must see the body and its [AI] name tag.
  for (let i = 0; i < 40 && !owner.entityByUuid(uuid); i++) await sleep(250);
  const seen = owner.entityByUuid(uuid);
  evidence.client_sees_allay = !!seen;
  evidence.client_name_tag = seen ? owner.customName(seen) : null;
  log('client sees', evidence.client_name_tag);

  // 1. Hold.
  const start = await serverPos();
  const startClient = clientPos();
  let maxServer = 0, maxClient = 0, samples = 0;
  for (let t = 0; t < HOLD_S; t++) {
    if (t % 4 === 0) await run('setblock 3 77 4 redstone_block'); // a rising edge plays the note block
    if (t % 4 === 2) await run('setblock 3 77 4 air');
    await sleep(1000);
    const s = await serverPos();
    const c = clientPos();
    if (!s) throw new Error('allay disappeared');
    maxServer = Math.max(maxServer, dist(s, start));
    if (c && startClient) maxClient = Math.max(maxClient, dist(c, startClient));
    samples++;
    if (t % 10 === 9) log(`hold ${t + 1}s: server drift ${maxServer.toFixed(3)}, client drift ${maxClient.toFixed(3)}`);
  }
  const itemsLeft = await run('execute if entity @e[type=item]');
  const status = await run(`cmspike status ${uuid}`);
  evidence.hold = {
    samples, max_drift_server: +maxServer.toFixed(3), max_drift_client: +maxClient.toFixed(3),
    dropped_item_still_there: /count: 1|passed/i.test(itemsLeft), items_check: itemsLeft, adapter_status: status,
    pass: maxServer <= 1 && maxClient <= 1 && /count: 1|passed/i.test(itemsLeft),
  };
  log('hold', JSON.stringify(evidence.hold));

  // 2. Fly over a 5-high wall to a target 20 blocks away.
  await run('fill 10 77 -6 10 81 6 stone');
  const t0 = Date.now();
  log(await run(`cmspike fly ${uuid} ${TARGET.x} ${TARGET.y} ${TARGET.z}`));
  let st = '', maxY = -Infinity, minClear = Infinity;
  while (Date.now() - t0 < FLY_LIMIT_S * 1000) {
    st = await run(`cmspike status ${uuid}`);
    const p = await serverPos();
    // While the body's box (0.35 wide) overlaps the wall's column, its feet must be above the wall top (y=82).
    if (p) { maxY = Math.max(maxY, p.y); if (p.x > 9.825 && p.x < 11.175) minClear = Math.min(minClear, p.y - 82); }
    if (!/moving/.test(st)) break;
    await sleep(100);
  }
  const elapsed = (Date.now() - t0) / 1000;
  await sleep(500); // let the client's interpolation settle
  const endS = await serverPos();
  const endC = clientPos();
  evidence.fly = {
    target: TARGET, status: st, seconds: +elapsed.toFixed(2), max_y: +maxY.toFixed(3), wall_top_y: 82,
    clearance_over_wall: Number.isFinite(minClear) ? +minClear.toFixed(3) : null,
    end_server: endS, end_client: endC,
    server_to_target: endS ? +dist(endS, TARGET).toFixed(3) : null,
    client_to_target: endC ? +dist(endC, TARGET).toFixed(3) : null,
  };
  evidence.fly.pass = (evidence.fly.clearance_over_wall ?? 0) >= 0 && /arrived/.test(st) && elapsed < FLY_LIMIT_S && evidence.fly.server_to_target <= 1.5 && evidence.fly.client_to_target !== null && evidence.fly.client_to_target <= 1.5;
  log('fly', JSON.stringify(evidence.fly));

  evidence.pass = evidence.client_sees_allay && /\[AI\]/.test(evidence.client_name_tag ?? '') && evidence.hold.pass && evidence.fly.pass;
} catch (e) {
  evidence.error = String(e?.stack || e);
  evidence.pass = false;
} finally {
  try { await run('cmspike clear'); await run('fill 10 77 -6 10 81 6 air'); await run('gamerule sendCommandFeedback true'); } catch { /* best effort */ }
  owner?.quit();
  rcon.close();
}

evidence.finished = new Date().toISOString();
if (opt.out) writeFileSync(opt.out, JSON.stringify(evidence, null, 2) + '\n');
console.log(JSON.stringify(evidence, null, 2));
console.log(evidence.pass ? `PASS: method ${METHOD}` : `FAIL: method ${METHOD}`);
process.exit(evidence.pass ? 0 : 1);
