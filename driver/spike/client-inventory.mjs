// Operator-only inventory fixture proof on an owned disposable Paper world.
// Query-only session; this does not enforce fullness or prove guard protection.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomBytes, createHmac } from 'node:crypto';
import { joinOwner } from '../src/owner.mjs';
import { Rcon } from '../src/rcon.mjs';
import { Connector } from '../src/client.mjs';
import { loadUpstream } from '../../client-adapter/upstream.mjs';
import { createBodyBridge } from '../../client-adapter/body-bridge.mjs';
import { createWireSession } from '../../client-adapter/session.mjs';
import { startEndpoint } from '../../client-adapter/endpoint.mjs';
import { setInventory } from '../conformance/blocks-fixture.mjs';
import { fullInventory } from '../conformance/inventory-fixture.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async fn => { for (let i = 0; i < 200; i++) { const v = await fn(); if (v) return v; await sleep(50); } throw new Error('observation did not converge'); };
if (process.env.CRAFTMAX_CLIENT_INVENTORY_SMOKE !== 'yes') throw new Error('set CRAFTMAX_CLIENT_INVENTORY_SMOKE=yes for an owned disposable world');
const host = process.env.MC_HOST ?? '127.0.0.1';
if (host !== '127.0.0.1') throw new Error('wire smoke is loopback-only');
let r, observer, actor, endpoint, client, bridge;
try {
  const upstream = await loadUpstream(process.env.COWORLD_DIR);
  r = await Rcon.connect({ host, port: Number(process.env.RCON_PORT), password: process.env.RCON_PASSWORD ?? readFileSync(process.env.RCON_PASSWORD_FILE, 'utf8').trim() });
  observer = await joinOwner({ host, port: Number(process.env.MC_PORT), username: 'WireObserver' });
  actor = await joinOwner({ host, port: Number(process.env.MC_PORT), username: 'WireProof' });
  await r.run('gamemode creative WireObserver'); await r.run('tp WireObserver 0 80 3');
  await r.run('fill -4 77 -4 24 77 4 stone'); await r.run('fill -4 78 -4 24 85 4 air');
  await r.run('tp WireProof 0.5 78 0.5'); await r.run('gamemode survival WireProof'); await r.run('clear WireProof');
  await until(() => Math.abs(actor.bot.entity.position.y - 78) < .1 && actor.bot.inventory.items().length === 0);
  await actor.bot.waitForChunksToLoad();
  const events = { get dead() { return actor.bot.health <= 0; }, drain: () => [], snapshot: () => ({ events: [], chat: [] }) };
  const ownerUuid = observer.bot.player.uuid;
  const owner = { player: `p_${createHmac('sha256', randomBytes(32)).update(ownerUuid).digest('hex')}`, data_class: 'minor' };
  const token = randomBytes(32).toString('hex');
  let sessions = 0;
  endpoint = await startEndpoint({ token, async createSession() {
    sessions++;
    bridge = await createBodyBridge(actor.bot, upstream, { events, controls: { guiOpen: true }, isOwnerUuid: uuid => uuid === ownerUuid });
    return createWireSession({ bridge, bodyId: `h_${actor.bot.player.uuid}`, name: '[AI] WireProof', owner,
      authorize: () => 'unsupported' });
  } });
  client = new Connector({ url: endpoint.url, token }); await client.connect();
  const appeared = await client.next(m => m.method === 'body.appeared');
  const body = appeared.params.body;
  const initial = await client.next(m => m.method === 'mc.state');
  assert.equal(appeared.params.data.kind, 'player'); assert.equal(appeared.params.data.capabilities.moves, 'walk');
  assert.equal(appeared.params.data.capabilities.inventory_stacks, 36); assert.equal(initial.params.data.owner.online, true);
  assert.deepEqual(initial.params.data.inventory, []);
  const f = { c: client, r, o: observer, body, data: appeared.params.data, e: { uuid: actor.bot.player.uuid } };
  const layout = Array.from({ length: 36 }, (_, i) => ({ item: i < 27 ? 'minecraft:dirt' : 'minecraft:cobblestone', count: i < 27 ? i + 1 : i - 26 }));
  await r.run('item replace entity WireProof armor.head with minecraft:iron_helmet');
  await r.run('item replace entity WireProof weapon.offhand with minecraft:diamond');
  await setInventory(f, layout);
  console.log('PASS actual player fixture: 36 distinct-count stacks in wire/state and per-slot RCON; observer sees selected cobblestone, not first dirt; equipment excluded');
  await setInventory(f, fullInventory(f.data, { item: 'minecraft:dirt', count: 64 }));
  console.log('PASS actual player fixture: all 36 stacks full, including nonselected main/hotbar slots');
  // Main slot 26 and last hotbar slot must not disappear behind mainhand evidence.
  const changed = fullInventory(f.data, { item: 'minecraft:dirt', count: 64 });
  changed[26].count = 63; changed[35].count = 62; changed[27] = null;
  await setInventory(f, changed);
  console.log('PASS actual player fixture: nonselected slot deltas and empty selected hand retain 35 real stacks');
  assert.deepEqual(client.violations, []); assert.equal(sessions, 1);
  console.log(`PASS player inventory fixture: 3 checks, upstream ${upstream.commit}; NOT fullness enforcement, guard or required-six conformance`);
} finally {
  client?.close();
  try { if (endpoint) await endpoint.close(); else await bridge?.close(); }
  finally { actor?.quit(); observer?.quit(); r?.close(); }
}
