// Leaf C: real pinned body + guard + Paper. RCON arranges/observes, never acts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { playerFixture } from '../conformance/player-fixture.mjs';
import { until, agree, serverPos, distance, command } from '../conformance/fixture.mjs';
import { inventory, setBlock as setSharedBlock, blockViews, result, xyz } from '../conformance/blocks-fixture.mjs';
import { fullInventory, stackList, writeStorage } from '../conformance/inventory-fixture.mjs';

if (process.env.CRAFTMAX_CLIENT_ITEMS_SMOKE !== 'yes' || process.env.MC_HOST !== '127.0.0.1') throw new Error('explicit owned disposable loopback item proof required');
const guardDir = `${process.env.CRAFTMAX_STATE}/paper/plugins/CogentGuard`;
assert.match(readFileSync(`${guardDir}/config.yml`, 'utf8'), /^cogents-open-containers: false$/m);
const cleanup = [];
const dirt = 'minecraft:dirt', p = { x: 2, y: 78, z: 0 };
const stacks = n => n ? [{ item: dirt, count: n }] : [];
let f;
try {
  f = await playerFixture({ after(fn) { cleanup.push(fn); } }, {
    port: Number(process.env.MC_PORT), upstreamDirectory: process.env.COWORLD_DIR,
    rcon: { port: Number(process.env.RCON_PORT), password: process.env.RCON_PASSWORD ?? readFileSync(process.env.RCON_PASSWORD_FILE, 'utf8').trim() },
    // LAB-only spatial gate; deliberately independent of guard's human ownership.
    authorize(req) { const a = req.params.args; return ['mc.stop', 'mc.pickup'].includes(req.method) ||
      Number.isInteger(a.x) && Math.abs(a.x) <= 23 && a.y === 78 && Math.abs(a.z) <= 23; },
  });
  const bot = f.actor.bot, V = bot.entity.position.constructor;
  for (const op of ['mc.dig', 'mc.pickup', 'mc.take', 'mc.store', 'mc.view_container']) assert.ok(f.data.capabilities.ops.includes(op), `missing ${op}`);
  assert.equal(f.data.capabilities.inventory_stacks, 36);
  assert.match(await f.r.run('cogent status ClientProof'), /cogent=true frozen=false/);
  assert.match(await f.r.run('cogent status ClientOwner'), /cogent=false/);
  await f.r.run('gamerule doMobSpawning false');
  await f.r.run('kill @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]');
  const act = (op, args = {}, id) => f.c.act(op, f.body, args, { ...(id ? { id } : {}), deadline_s: 20 });
  const items = async expected => {
    // Wait for the real client packet before asking the synchronous wire query.
    await until(() => isDeepStrictEqual(stackList(bot.inventory.items().map(i => ({ item: `minecraft:${i.name}`, count: i.count }))), stackList(expected)));
    await inventory(f, expected);
  };
  const noDrops = async () => {
    assert.match(await f.r.run('execute unless entity @e[type=item,x=-24,y=77,z=-24,dx=48,dy=16,dz=48]'), /Test passed/);
    await until(() => f.o.entities('item').length === 0);
  };
  const setInventory=async(_f,layout)=>{
    await writeStorage(f.r,f.e.uuid,f.data,layout);
    await items(layout.filter(Boolean)); // packet fence before synchronous wire query
  };
  const setBlock=async(_f,point,block)=>{
    await setSharedBlock(f,point,block);
    await until(()=>bot.blockAt(new V(point.x,point.y,point.z))?.name===block.replace(/^minecraft:/,''));
  };
  const dig = () => act('mc.dig', { ...p, expectedBlock: dirt });
  const full = fullInventory(f.data, { item: dirt, count: 64 });
  await setInventory(f, full);
  await setBlock(f, p, dirt);
  result(await dig(), 'rejected', 'inventory_full');
  await blockViews(f, p, dirt); await items(full); await noDrops();
  console.log('PASS full36 dig refusal: target intact, every storage stack unchanged, no ground-item delta');

  await setInventory(f, Array(36).fill(null));
  await setBlock(f, p, 'minecraft:stone');
  result(await act('mc.dig', { ...p, expectedBlock: 'minecraft:stone' }), 'done', 'broken');
  await blockViews(f, p, 'minecraft:air'); await items([]); await noDrops();
  console.log('PASS bare-hand stone: real break with vanilla no-drop, no fabricated stone inventory');

  await setBlock(f, p, 'minecraft:air');
  // A loaded item is not necessarily visible: refuse the sweep behind a wall.
  await f.r.run('fill 2 78 -2 2 81 2 stone');
  await until(()=>bot.blockAt(new V(2,79,0))?.name==='stone');
  await f.r.run('summon item 5.5 78.2 0.5 {Tags:["occluded-items"],PickupDelay:0s,Item:{id:"minecraft:dirt",count:5},Motion:[0d,0d,0d]}');
  await until(()=>f.o.entities('item').some(e=>e.position.x>5));
  const hiddenBefore=await serverPos(f);
  result(await act('mc.pickup'),'rejected','out_of_reach');
  await items([]);await agree(f,hiddenBefore,.05);
  assert.match(await f.r.run('data get entity @e[type=item,tag=occluded-items,limit=1] Item.count'),/: 5$/);
  await f.r.run('kill @e[type=item,tag=occluded-items]');await noDrops();
  await f.r.run('fill 2 78 -2 2 81 2 air');
  await until(()=>bot.blockAt(new V(2,79,0))?.name==='air');
  console.log('PASS occluded pickup: loaded drop behind wall refused, player/inventory/item unchanged');
  await f.r.run('summon item 5.5 78.2 0.5 {Tags:["client-items"],PickupDelay:0s,Item:{id:"minecraft:dirt",count:5},Motion:[0d,0d,0d]}');
  await until(() => f.o.entities('item').some(e => e.position.x > 5));
  await setInventory(f, full);
  result(await act('mc.pickup'), 'rejected', 'inventory_full');
  await items(full);
  assert.match(await f.r.run('data get entity @e[type=item,tag=client-items,limit=1] Item.count'), /: 5$/);
  await setInventory(f, Array(36).fill(null));
  const before = await serverPos(f);
  const pickup = await act('mc.pickup', {}, 'physical-pickup');
  assert.equal(result(pickup, 'done', 'picked_up').count, 5);
  assert.equal(pickup.result.evidence.item, dirt);
  await items(stacks(5)); await noDrops();
  assert.ok(distance(await serverPos(f), before) > 2, 'pickup must move the actual player');
  await agree(f, await serverPos(f), .2);
  assert.deepEqual(await act('mc.pickup', {}, 'physical-pickup'), pickup);
  await items(stacks(5)); await noDrops();
  console.log('PASS physical pickup: real player movement, wire/full-inventory + RCON delta five, owner sees ground entity disappear; replay unchanged');

  // A real human BlockPlaceEvent establishes guard ownership. RCON setblock
  // would bypass that ownership, making a denial check meaningless.
  async function trust(on) {
    await command(f.o, `/cogenttrust ClientProof all ${on ? 'on' : 'off'}`, `${on ? 'granted' : 'revoked'} all trust`);
    await until(() => {
      const text = readFileSync(`${guardDir}/trust.tsv`, 'utf8');
      return text.includes('ClientOwner\tclientproof') === on;
    });
  }
  async function container(expected) {
    const actual = [];
    for (let slot = 0; slot < 27; slot++) {
      const text = await f.r.run(`data get block ${xyz(p)} Items[{Slot:${slot}b}].id`);
      if (/Found no elements/.test(text)) continue;
      const item = text.match(/: "([a-z0-9_.-]+:[a-z0-9_./-]+)"$/)?.[1];
      const countText = await f.r.run(`data get block ${xyz(p)} Items[{Slot:${slot}b}].count`);
      const count = Number(countText.match(/: (\d+)$/)?.[1]);
      assert.ok(item && Number.isInteger(count), `${text}; ${countText}`);
      actual.push({ slot, item, count });
    }
    assert.deepEqual(actual, expected);
    const w = await f.o.bot.openContainer(f.o.bot.blockAt(new V(p.x, p.y, p.z)));
    try { await until(() => isDeepStrictEqual(w.containerItems().map(i => ({ slot: i.slot, item: `minecraft:${i.name}`, count: i.count })).sort((a,b) => a.slot-b.slot), expected)); }
    finally { w.close(); }
  }
  for (const type of ['chest', 'barrel', 'shulker_box']) {
    await f.reset(); await trust(false);
    await setBlock(f, p, 'minecraft:air');
    await f.r.run(`give ClientOwner ${type} 1`);
    await until(() => f.o.bot.inventory.items().some(i => i.name === type));
    await f.o.bot.equip(f.o.bot.inventory.items().find(i => i.name === type), 'hand');
    await f.o.bot.placeBlock(f.o.bot.blockAt(new V(p.x, 77, p.z)), new V(0,1,0));
    await blockViews(f, p, `minecraft:${type}`);
    await until(() => bot.blockAt(new V(p.x,p.y,p.z))?.name === type);
    await f.r.run(`item replace block ${xyz(p)} container.0 with dirt 11`);
    const initial = [{ slot: 0, item: dirt, count: 11 }];
    await setInventory(f, [{ item: dirt, count: 3 }, ...Array(35).fill(null)]);
    const baseline = readFileSync(`${guardDir}/audit.jsonl`, 'utf8').trim().split('\n').length;
    for (const op of ['mc.view_container', 'mc.take', 'mc.store']) {
      const denied = await act(op, op === 'mc.view_container' ? p : { ...p, item: dirt, count: 2 }, `${type}-${op}-denied`);
      assert.deepEqual(result(denied, 'failed', 'interrupted'), {}, 'guard refusal must not disclose slots');
      assert.equal(bot.currentWindow, null, 'denied container GUI must unwind');
      await container(initial); await items(stacks(3)); await noDrops();
    }
    await until(() => {
      const rows = readFileSync(`${guardDir}/audit.jsonl`, 'utf8').trim().split('\n').slice(baseline).filter(Boolean).map(JSON.parse);
      return rows.filter(r => r.cogent === 'ClientProof' && ['human-container','human-block'].includes(r.rule)).length >= 3;
    }); // The pinned audit writer flushes asynchronously; human-block use can deny before InventoryOpenEvent.
    await trust(true);
    assert.deepEqual(result(await act('mc.view_container', p), 'done', 'container_viewed').items, initial);
    await container(initial); await items(stacks(3));
    const taken = await act('mc.take', { ...p, item: dirt, count: 7 }, `${type}-take`);
    assert.equal(result(taken, 'done', 'taken').count, 7);
    await container([{ slot: 0, item: dirt, count: 4 }]); await items(stacks(10));
    assert.deepEqual(await act('mc.take', { ...p, item: dirt, count: 7 }, `${type}-take`), taken);
    await container([{ slot: 0, item: dirt, count: 4 }]); await items(stacks(10));
    const stored = await act('mc.store', { ...p, item: dirt, count: 99 }, `${type}-store`);
    assert.equal(result(stored, 'done', 'stored').count, 10);
    const final = [{ slot: 0, item: dirt, count: 14 }];
    await container(final); await items([]); await noDrops();
    assert.deepEqual(await act('mc.store', { ...p, item: dirt, count: 99 }, `${type}-store`), stored);
    assert.deepEqual(result(await act('mc.view_container', p), 'done', 'container_viewed').items, final);
    await container(final); await items([]); await agree(f, { x:.5,y:78,z:.5 }, .2);
    console.log(`PASS ${type}: strict human-container guard denial for view/take/store, real owner trust, exact 14-item conservation, partial-count store and duplicate replay`);
    for(const change of type==='chest'?['double','components']:['components']) for(const op of ['mc.take','mc.store']) {
      await f.r.run(`item replace block ${xyz(p)} container.0 with dirt 11`);
      await setInventory(f,[{item:dirt,count:3},...Array(35).fill(null)]);
      const originalOpen=bot.openBlock, originalWrite=bot._client.write;
      let opens=0,clicks=0;
      bot._client.write=function(name,...args) {if(name==='window_click') clicks++;return originalWrite.call(this,name,...args);};
      bot.openBlock=async function(...args) {
        if(++opens===2) {
          if(change==='double') {
            await f.r.run('setblock 3 78 0 chest[facing=north,type=right]');
            await f.r.run('setblock 2 78 0 chest[facing=north,type=left]');
            // setblock may clear the tile inventory while arranging the state.
            await f.r.run('item replace block 2 78 0 container.0 with dirt 11');
            await until(()=>bot.blockAt(new V(2,78,0))?.getProperties().type==='left');
          } else await f.r.run(`item replace block ${xyz(p)} container.0 with dirt[custom_name='"changed"'] 11`);
        }
        return originalOpen.apply(this,args);
      };
      try {
        const refused=await act(op,{...p,item:dirt,count:1});
        assert.notEqual(refused.result.status,'done');
        assert.equal(opens,2,'must reach actual changed transfer window');
        assert.equal(clicks,0,'unsupported actual window must refuse before first click');
        assert.equal(bot.currentWindow,null);
        await items(stacks(3));
        assert.match(await f.r.run(`data get block ${xyz(p)} Items[{Slot:0b}].count`),/: 11$/);
        console.log(`PASS ${type} ${op} ${change} transition: real second window, zero clicks, inventory/container unchanged`);
      } finally {
        bot.openBlock=originalOpen;bot._client.write=originalWrite;
        if(change==='double') {
          await f.r.run('setblock 3 78 0 air');
          await f.r.run('setblock 2 78 0 chest[facing=north,type=single]');
          await until(()=>bot.blockAt(new V(2,78,0))?.getProperties().type==='single');
        }
        await f.r.run(`item replace block ${xyz(p)} container.0 with dirt 14`);
      }
    }
  }
  assert.deepEqual(f.c.violations, []);
  console.log(`PASS leaf C items: full36/drop refusal, physical pickup, chest/barrel/shulker guard+conservation; upstream ${f.upstreamCommit}; NOT required-six or production acceptance`);
} finally { for (const close of cleanup.reverse()) await close(); }
