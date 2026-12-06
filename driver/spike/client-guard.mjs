// Real pinned guard + actual body + authenticated wire; no model or host server.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { joinOwner } from '../src/owner.mjs';
import { Rcon } from '../src/rcon.mjs';
import { Connector } from '../src/client.mjs';
import { loadUpstream } from '../../client-adapter/upstream.mjs';
import { createBodyBridge } from '../../client-adapter/body-bridge.mjs';
import { createWireSession } from '../../client-adapter/session.mjs';
import { startEndpoint } from '../../client-adapter/endpoint.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async fn => { for (let i = 0; i < 200; i++) { try { const v = await fn(); if (v) return v; } catch (e) { if (e.code !== 'ENOENT') throw e; } await sleep(50); } throw new Error('guard observation did not converge'); };
if (process.env.CRAFTMAX_CLIENT_GUARD_SMOKE !== 'yes' || process.env.MC_HOST !== '127.0.0.1') throw new Error('owned disposable loopback guard fixture required');
const state = process.env.CRAFTMAX_STATE;
assert.equal(readFileSync(`${state}/paper/plugins/CogentGuard/config.yml`, 'utf8').includes('cogents-open-containers: false'), true);
let r, owner, actor, neighbor, endpoint, client, bridge;
try {
  const upstream = await loadUpstream(process.env.COWORLD_DIR);
  r = await Rcon.connect({ host: '127.0.0.1', port: +process.env.RCON_PORT, password: process.env.RCON_PASSWORD });
  owner = await joinOwner({ port: +process.env.MC_PORT, username: 'GuardOwner' });
  neighbor = await joinOwner({ port: +process.env.MC_PORT, username: 'GuardNeighbor' });
  actor = await joinOwner({ port: +process.env.MC_PORT, username: 'GuardProof' });
  assert.match(await r.run('cogent status GuardProof'), /cogent=true frozen=false/);
  assert.match(await r.run('cogent status GuardOwner'), /cogent=false/);
  assert.match(await r.run('cogent status GuardNeighbor'), /cogent=false/);
  await r.run('fill -4 77 -4 16 77 4 stone'); await r.run('fill -4 78 -4 16 85 4 air');
  for (const name of ['GuardOwner', 'GuardNeighbor']) { await r.run(`gamemode creative ${name}`); await r.run(`tp ${name} 3.5 78 3.5`); await r.run(`give ${name} dirt 16`); }
  await r.run('tp GuardProof .5 78 .5'); await r.run('gamemode survival GuardProof'); await r.run('clear GuardProof');
  await until(() => Math.abs(actor.bot.entity.position.y - 78) < .1);
  await Promise.all([owner.bot.waitForChunksToLoad(), neighbor.bot.waitForChunksToLoad(), actor.bot.waitForChunksToLoad()]);
  const V = actor.bot.entity.position.constructor;
  async function placedBy(player, x, z, item = 'dirt') {
    await until(() => player.bot.inventory.items().find(i => i.name === item));
    await player.bot.equip(player.bot.inventory.items().find(i => i.name === item), 'hand');
    await player.bot.placeBlock(player.bot.blockAt(new V(x,77,z)), new V(0,1,0));
    await until(() => actor.blockAt(x,78,z) === item && owner.blockAt(x,78,z) === item);
    assert.match(await r.run(`execute if block ${x} 78 ${z} ${item}`), /Test passed/);
  }
  // Ownership must be recorded from real human BlockPlaceEvents, not RCON setblock.
  await placedBy(owner, 2, 0); await placedBy(neighbor, 2, 1);
  const events = { get dead() { return actor.bot.health <= 0; }, drain: () => [], snapshot: () => ({ events: [], chat: [] }) };
  const token = randomBytes(32).toString('hex'), ownerUuid = owner.bot.player.uuid;
  endpoint = await startEndpoint({ token, async createSession() {
    bridge = await createBodyBridge(actor.bot, upstream, { events, controls: { guiOpen: true }, isOwnerUuid: uuid => uuid === ownerUuid }, { protection: 'cogent-guard' });
    return createWireSession({ bridge, bodyId: `h_${actor.bot.player.uuid}`, name: '[AI] GuardProof', owner: { player: 'p_guard_owner', data_class: 'minor' },
      // Explicit local scope gate, NOT a mirror of guard ownership or trust.
      authorize(req) { const a = req.params.args; return req.method === 'mc.stop' || (a.x >= -2 && a.x <= 12 && a.y === 78 && a.z >= -2 && a.z <= 2) ? true : 'not_in_claim'; },
    });
  } });
  client = new Connector({ url: endpoint.url, token }); await client.connect();
  const body = (await client.next(m => m.method === 'body.appeared')).params.body;
  await client.next(m => m.method === 'mc.state');
  const dig = (x, z, id) => client.act('mc.dig', body, { x, y:78, z, expectedBlock:'minecraft:dirt' }, { id });
  const assertBlock = async (x,z,block) => { assert.match(await r.run(`execute if block ${x} 78 ${z} ${block}`), /Test passed/); await until(() => owner.blockAt(x,78,z) === block && actor.blockAt(x,78,z) === block); };
  const baseline = existsSync(`${state}/paper/plugins/CogentGuard/audit.jsonl`) ? readFileSync(`${state}/paper/plugins/CogentGuard/audit.jsonl`, 'utf8').trim().split('\n').length : 0;
  const denied = await dig(2,0,'guard-denied');
  assert.equal(denied.result.status, 'failed', JSON.stringify(denied)); assert.equal(denied.result.code, 'interrupted');
  assert.equal((await bridge.port.run('guard-denied', 'mc.dig', {})).code, 'protection_refused');
  await assertBlock(2,0,'dirt'); assert.equal(bridge.body.unwound, true); assert.equal(bridge.body.running, false);
  console.log('PASS guard human-block callback: failed/interrupted after unwind; owner and RCON confirm no break');
  owner.bot.chat('/cogenttrust GuardProof all on');
  await until(() => readFileSync(`${state}/paper/plugins/CogentGuard/trust.tsv`, 'utf8').includes('GuardOwner\tguardproof'));
  assert.deepEqual(await dig(2,0,'guard-denied'), denied); await assertBlock(2,0,'dirt');
  assert.equal((await dig(2,0,'guard-permitted')).result.code, 'broken'); await assertBlock(2,0,'air');
  console.log('PASS guard real owner trust: old denial replays unchanged; new request breaks with three-view air');
  const foreign = await dig(2,1,'guard-foreign'); assert.equal(foreign.result.status, 'failed'); assert.equal(foreign.result.code, 'interrupted');
  assert.equal((await bridge.port.run('guard-foreign', 'mc.dig', {})).code, 'protection_refused');
  await assertBlock(2,1,'dirt');
  console.log('PASS guard foreign owner: trust does not authorize neighbor blocks');
  await r.run('clear GuardProof'); await r.run('give GuardProof dirt 3');
  await until(() => actor.bot.inventory.items().some(i => i.name === 'dirt' && i.count === 3));
  await r.run('cogent freeze GuardProof');
  const placeArgs = { x:2, y:78, z:-1, block:'minecraft:dirt', face:'top' };
  const deniedPlace = await client.act('mc.place', body, placeArgs, { id:'guard-place-denied' });
  assert.equal(deniedPlace.result.status, 'failed', JSON.stringify(deniedPlace)); assert.equal(deniedPlace.result.code, 'interrupted');
  assert.equal((await bridge.port.run('guard-place-denied', 'mc.place', {})).code, 'protection_refused');
  await assertBlock(2,-1,'air');
  assert.match(await r.run('execute if data entity GuardProof Inventory[{id:"minecraft:dirt",count:3}]'), /Test passed/);
  await r.run('cogent unfreeze GuardProof');
  await until(() => actor.bot.entity.onGround === true);
  assert.deepEqual(await client.act('mc.place', body, placeArgs, { id:'guard-place-denied' }), deniedPlace);
  const permittedPlace = await client.act('mc.place', body, placeArgs, { id:'guard-place-permitted' });
  assert.equal(permittedPlace.result.code, 'placed', JSON.stringify(permittedPlace)); await assertBlock(2,-1,'dirt');
  assert.match(await r.run('execute if data entity GuardProof Inventory[{id:"minecraft:dirt",count:2}]'), /Test passed/);
  console.log('PASS guard frozen place callback and unfreeze: no denied block/item delta; new permitted block and exact item delta');
  await until(() => {
    const rows = readFileSync(`${state}/paper/plugins/CogentGuard/audit.jsonl`, 'utf8').trim().split('\n').slice(baseline).filter(Boolean).map(JSON.parse);
    return ['human-block','owner-permitted','frozen'].every(rule => rows.some(row => row.cogent === 'GuardProof' && row.rule === rule));
  });
  assert.deepEqual(client.violations, []);
  console.log(`PASS client guard proof: 4 checks; upstream ${upstream.commit}; NOT six-suite conformance or host policy`);
} finally {
  client?.close();
  try { if (endpoint) await endpoint.close(); else await bridge?.close(); }
  finally { actor?.quit(); owner?.quit(); neighbor?.quit(); r?.close(); }
}
