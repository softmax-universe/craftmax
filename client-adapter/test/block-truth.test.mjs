import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { createBodyBridge } from '../body-bridge.mjs';
import { createWireSession } from '../session.mjs';
import { createPlacementEvidence } from '../block-evidence.mjs';
const require = createRequire(new URL('../../driver/package.json', import.meta.url));
const { Vec3 } = require('vec3');
const WorldSync = require('prismarine-world/src/worldsync');
const Block = require('prismarine-block')('1.21.8');
const registry = require('minecraft-data')('1.21.8');
const at = { x: 2, y: 64, z: 0 };
const key = p => [Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)].join(',');
const request = (op, args, id = 'a') => ({ jsonrpc:'2.0', id, method:op, params:{body:'h_truth',deadline_s:1,args} });

// Real Prismarine collision-shape raycaster; injected protocol/body, no server.
async function fixture(t, { mode = 'place', correction = true } = {}) {
  const bot = new EventEmitter(); bot._client = new EventEmitter();
  bot.game = { dimension:'overworld' }; bot.registry = registry;
  bot.entity = {position:new Vec3(.5,64,.5),onGround:true}; bot.entities = {};
  const cells = new Map([[key(new Vec3(2,63,0)), 'stone']]);
  if (mode === 'dig') cells.set(key(at), 'stone');
  let loaded = true, starts = 0, receipt, carried = 3;
  bot.blockAt = p => {
    if (!loaded) return null;
    const name = cells.get(key(p)) ?? 'air';
    const block = Block.fromStateId(registry.blocksByName[name].defaultState, 0);
    block.position = p.floored(); return block;
  };
  const world = new WorldSync({}); world.getBlock = bot.blockAt; bot.world = world;
  bot._client.on('block_change', p => cells.set(key(p.location), registry.blocksByStateId[p.type].name));
  bot.inventory = {slots:[]};
  const body = {running:false,unwound:true,
    start(act) {
      starts++;
      receipt = {tag:act.tag,sessionId:act.sessionId,status:'done',cleanup:'released',completion:'observed_effect',
        evidence:{target:{...at,block:'stone'}}};
      if (mode === 'dig') {
        // Exact Mineflayer failure mode: prediction precedes server rejection.
        cells.set(key(at),'air');
        if (correction) bot._client.emit('block_change',{location:at,type:registry.blocksByName.stone.defaultState});
      } else {
        carried--;
        bot._client.emit('block_change',{location:at,type:registry.blocksByName.dirt.defaultState});
      }
    },
    cancel() {}, advance() {}, results:() => receipt ? [receipt] : [],
  };
  const upstream = {attachToolkit:async()=>({pf:{}}),createBody:()=>body,
    observe:()=>({connected:true,own:{pos:{...bot.entity.position},hp:20,dead:false},inventory:[{slot:9,name:'dirt',count:carried}],near:[],view:[],entities:[]}),
    placementSupport:(_bot,p)=>({ref:bot.blockAt(p.offset(0,-1,0)),face:new Vec3(0,1,0)}),
  };
  const bridge = await createBodyBridge(bot,upstream,{events:{}},{sessionId:'truth'});
  const events = [];
  const session = createWireSession({bridge,bodyId:'h_truth',name:'[AI] Truth',owner:{player:'p_owner',data_class:'adult'},authorize:()=>true});
  session.announce((method,p)=>events.push({method,...p}));
  t.after(()=>session.close());
  return {bot,cells,bridge,session,events,get starts(){return starts;},unload(){loaded=false;}};
}

test('server-rejected dig returns failed despite local predicted air, without guard opt-in', async t => {
  const f = await fixture(t,{mode:'dig'});
  const r = await f.session.act(request('mc.dig',{...at,expectedBlock:'minecraft:stone'}));
  assert.equal(f.starts,1); assert.equal(r.status,'failed'); assert.equal(r.code,'interrupted');
  assert.equal(f.bot._client.listenerCount('block_change'),1,'only fixture world listener remains');
});

test('silent dig prediction is not success and waits only to original deadline', async t => {
  const f = await fixture(t,{mode:'dig',correction:false});
  const r = await f.session.act(request('mc.dig',at));
  assert.equal(r.status,'timed_out'); assert.equal(f.bridge.port.quarantined,false);
});

test('semantic orientation and explicit state refuse before starting client placement', async t => {
  const f = await fixture(t);
  for (const extra of [{orient:{face_toward:{x:4,y:64,z:0}}}, {state:'[waterlogged=false]'}]) {
    const r = await f.session.act(request('mc.place',{...at,block:'minecraft:dirt',...extra}));
    assert.equal(r.status,'rejected'); assert.equal(r.code,'unsupported');
  }
  assert.equal(f.starts,0); assert.equal(f.cells.has(key(at)),false);
});

test('placement behind glass is refused within reach by real collision raycast', async t => {
  const f = await fixture(t);
  f.cells.set('1,64,0','glass'); f.cells.set('1,65,0','glass');
  const seen = f.bridge.inspectBlock(at);
  assert.ok(seen.eyeDistance < 4.5); assert.equal(seen.visible,false);
  const r = await f.session.act(request('mc.place',{...at,block:'minecraft:dirt'}));
  assert.equal(r.status,'rejected'); assert.equal(r.code,'out_of_reach'); assert.equal(f.starts,0);
});

test('support face must be hit, not just an unobstructed ray to destination air', async t => {
  const f = await fixture(t);
  f.cells.delete('2,63,0');
  assert.equal(f.bridge.inspectBlock(at).visible,true);
  assert.equal(f.bridge.inspectBlock(at).supportVisible,false);
  const r = await f.session.act(request('mc.place',{...at,block:'minecraft:dirt'}));
  assert.equal(r.status,'rejected'); assert.equal(r.code,'out_of_reach'); assert.equal(f.starts,0);
});

test('confirmed placement mc.state evidence rechecks removal, unload and dimension', async t => {
  const f = await fixture(t);
  assert.equal(f.bridge.inspectBlock(at).supportVisible,true);
  const r = await f.session.act(request('mc.place',{...at,block:'minecraft:dirt'}));
  assert.equal(r.status,'done');
  const evidence = () => {f.session.afterResult(); return f.events.at(-1).data.evidence;};
  assert.deepEqual(evidence(),{blocks_placed:1,placed_blocks_present:1,last_placement:{dimension:'overworld',pos:at,block:'minecraft:dirt'}});
  f.bot.game.dimension='the_nether'; assert.equal(evidence().placed_blocks_present,0);
  f.bot.game.dimension='overworld'; assert.equal(evidence().placed_blocks_present,1);
  f.cells.set(key(at),'air'); assert.equal(evidence().placed_blocks_present,0);
  f.cells.set(key(at),'dirt'); f.unload(); assert.equal(evidence().placed_blocks_present,0);
  assert.equal(evidence().blocks_placed,1);
});

test('wire receipt replay cannot increment placement count twice', async t => {
  const f = await fixture(t);
  const args = {...at,block:'dirt'};
  const first = await f.bridge.port.run('same','mc.place',args);
  assert.equal(first.status,'done');
  assert.deepEqual(await f.bridge.port.run('same','mc.place',args),first);
  assert.equal(f.bridge.observe().blockEvidence.blocks_placed,1);
  assert.equal(f.starts,1);
});

test('inbound section correction after prediction is also failed', async t => {
  const f = await fixture(t,{mode:'dig',correction:false});
  f.bot.supportFeature = name => ['usesMultiblockSingleLong','usesMultiblock3DChunkCoords'].includes(name);
  const pending = f.session.act(request('mc.dig',at));
  await new Promise(r=>setTimeout(r,10));
  const state = BigInt(registry.blocksByName.stone.defaultState);
  f.bot._client.emit('multi_block_change',{chunkCoordinates:{x:0,y:4,z:0},records:[(state<<12n)|(2n<<8n)]});
  assert.equal((await pending).status,'failed');
});

test('ledger is bounded and snapshots do not grant write access or alias dimensions', () => {
  const bot={game:{dimension:'overworld'},entity:{position:new Vec3(0,0,0)},blockAt:()=>({name:'dirt'})};
  const ledger=createPlacementEvidence(bot,2);
  for(let x=0;x<3;x++)ledger.record({x,y:64,z:0,block:'dirt'},'overworld');
  const s=ledger.snapshot(); assert.equal(s.blocks_placed,3); assert.equal(s.placed_blocks_present,2);
  s.last_placement.pos.x=99; assert.equal(ledger.snapshot().last_placement.pos.x,2);
  bot.game.dimension='the_nether'; ledger.record({x:2,y:64,z:0,block:'dirt'},'overworld');
  assert.equal(ledger.snapshot().blocks_placed,3); assert.equal(ledger.snapshot().placed_blocks_present,0);
});
