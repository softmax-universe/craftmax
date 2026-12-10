import { test } from 'node:test';
import { arrivalTarget } from './capabilities.mjs';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { fixture, serverPos, agree } from './fixture.mjs';
import { bareHandDrop, bodyProfile } from './capabilities.mjs';
import { collectDigDrop } from './drops-fixture.mjs';
import { fullInventory } from './inventory-fixture.mjs';
import { setBlock, blockViews, setHand, setInventory, inventory, result, unchanged, running, drainStates, state } from './blocks-fixture.mjs';

const target={x:4,y:78,z:0};
const dirt={item:'minecraft:dirt',count:1};

test('dig then place conserves exactly one dirt in wire, owner and server views; duplicate IDs cannot consume twice',async t=>{
  const f=await fixture(t),at=await serverPos(f),destination={x:4,y:78,z:2};
  for(const op of ['mc.dig','mc.place','mc.query']) assert.ok(f.data.capabilities.ops.includes(op));
  await inventory(f,[]);
  await setBlock(f,target,'minecraft:dirt');
  drainStates(f);
  const dig=await f.c.act('mc.dig',f.body,{...target,expectedBlock:'minecraft:dirt'},{id:'dig-once'});
  assert.deepEqual(result(dig,'done','broken'),{
    changed:[{pos:target,from:'minecraft:dirt',to:'minecraft:air'}],held:bodyProfile(f.data).drops==='vanilla'?null:dirt});
  await agree(f,at,0.15);
  await collectDigDrop(f,target,'minecraft:dirt');
  await state(f,s=>s.task===null && s.inventory[0]?.count===1);
  await blockViews(f,target,'minecraft:air'); await inventory(f,[dirt]);
  assert.deepEqual(await f.c.act('mc.dig',f.body,{...target,expectedBlock:'minecraft:dirt'},{id:'dig-once'}),dig);
  await inventory(f,[dirt]);
  const placeArgs={...destination,block:'minecraft:dirt',face:'top'};
  const placingAt=await serverPos(f);
  const placed=await f.c.act('mc.place',f.body,placeArgs,{id:'place-once'});
  assert.deepEqual(result(placed,'done','placed'),{
    changed:[{pos:destination,from:'minecraft:air',to:'minecraft:dirt'}],held:null});
  await blockViews(f,destination,'minecraft:dirt'); await inventory(f,[]);
  assert.deepEqual(await f.c.act('mc.place',f.body,placeArgs,{id:'place-once'}),placed);
  await blockViews(f,target,'minecraft:air'); await inventory(f,[]); await agree(f,placingAt,0.15);
});

test('Paper explicit block states validate before effects and queries retain canonical properties', async t => {
  const f = await fixture(t);
  // The survival palette remains unchanged: logs prove placement without widening it.
  await setHand(f, 'minecraft:oak_log', 1);
  result(await f.c.act('mc.place', f.body, { ...target, block: 'minecraft:oak_log', face: 'top', state: '[axis=x]' }), 'done', 'placed');
  assert.match(await f.r.run('execute if block 4 78 0 minecraft:oak_log[axis=x]'), /Test passed/);
  await blockViews(f, target, 'minecraft:oak_log');
  await inventory(f, []);
  await setBlock(f, target, 'minecraft:air');
  for (const state of ['[facing=up]', '[bogus=true]', '[facing=north,facing=south]', 'minecraft:stone']) {
    result(await f.c.act('mc.place', f.body, { ...target, block: 'minecraft:oak_stairs', state }), 'rejected', 'bad_args');
    await blockViews(f, target, 'minecraft:air');
    await inventory(f, []);
  }
  for (const state of ['oak_stairs[facing=east,half=top,shape=inner_left]',
    'oak_door[facing=west,half=upper,open=true]', 'oak_trapdoor[facing=east,half=top,open=true]',
    'red_bed[facing=south,part=head]']) {
    // Operator fixture seeds a single cell, never simulates an action receipt.
    await f.r.run(`setblock 4 78 0 minecraft:${state}`);
    const response = await f.c.act('mc.query', f.body, { what: 'nearest_blocks' });
    const block = result(response, 'done', 'queried').blocks.find(b => b.pos.x === 4 && b.pos.y === 78 && b.pos.z === 0);
    assert.equal(block?.block, `minecraft:${state.split('[')[0]}`);
    const properties = state.split('[')[1].slice(0, -1).split(',');
    for (const property of properties) assert.ok(block.state.includes(property), JSON.stringify(block));
    assert.match(await f.r.run(`execute if block 4 78 0 ${block.state}`), /Test passed/);
  }
  assert.deepEqual(f.c.violations, []);
});

// Gate scenarios isolate one rule: the hand, claim, support and reach are otherwise valid.
const gates=[
  {name:'dig outside owner claim',op:'mc.dig',p:{x:9,y:78,z:0},block:'minecraft:dirt',code:'not_in_claim',move:true},
  {name:'place outside owner claim',op:'mc.place',p:{x:9,y:78,z:0},block:'minecraft:air',held:dirt,code:'not_in_claim',move:true},
  {name:'dig beyond reach four',op:'mc.dig',p:{x:7,y:78,z:0},block:'minecraft:dirt',code:'out_of_reach'},
  {name:'place beyond reach four',op:'mc.place',p:{x:7,y:78,z:0},block:'minecraft:air',held:dirt,code:'out_of_reach'},
  {name:'dig through an opaque wall',op:'mc.dig',p:{x:5,y:79,z:0},block:'minecraft:dirt',code:'out_of_reach',wall:true},
  {name:'expectedBlock mismatch',op:'mc.dig',p:target,block:'minecraft:dirt',code:'target_changed',expectedBlock:'minecraft:stone'},
  {name:'full matching stack',op:'mc.dig',p:target,block:'minecraft:dirt',held:{...dirt,count:64},full:true,code:'inventory_full'},
  {name:'incompatible held stack',op:'mc.dig',p:target,block:'minecraft:dirt',held:{item:'minecraft:stone',count:1},full:true,code:'inventory_full'},
  {name:'unbreakable bedrock',op:'mc.dig',p:target,block:'minecraft:bedrock',code:'unbreakable'},
  {name:'place with empty hand',op:'mc.place',p:target,block:'minecraft:air',code:'no_item'},
  {name:'place with wrong item',op:'mc.place',p:target,block:'minecraft:air',held:{item:'minecraft:stone',count:1},code:'no_item'},
  {name:'place into solid block',op:'mc.place',p:target,block:'minecraft:stone',held:dirt,code:'occupied'},
  {name:'place into an entity',op:'mc.place',p:{x:4,y:78,z:2},block:'minecraft:air',held:dirt,code:'occupied',entity:true},
  {name:'place without solid support',op:'mc.place',p:{x:4,y:80,z:2},block:'minecraft:air',held:dirt,code:'no_support'},
];
for(const g of gates) test(`${g.name} rejects without changing blocks, inventory or position`,async t=>{
  let f;
  // Register before fixture teardown so the RCON connection is still available.
  t.after(async()=>{ if(g.entity && f?.r) await f.r.run('kill @e[type=minecraft:armor_stand,tag=slice4-occupied]'); });
  f=await fixture(t);
  if(g.move) result(await f.c.act('mc.goto',f.body,{...arrivalTarget(f.data,{x:7,y:78,z:0},80),r:1}),'done','arrived');
  await setBlock(f,g.p,g.block);
  const expected=g.full ? fullInventory(f.data,g.held) : g.held?[g.held]:[];
  if(g.full) await setInventory(f,expected);
  else if(g.held) await setHand(f,g.held.item,g.held.count);
  if(g.wall) {
    await f.r.run('fill 4 78 -2 4 83 2 stone');
    await blockViews(f,{x:4,y:80,z:0},'minecraft:stone');
  }
  if(g.entity) {
    await f.r.run(`summon minecraft:armor_stand ${g.p.x+0.5} ${g.p.y} ${g.p.z+0.5} {Tags:["slice4-occupied"],NoGravity:1b,Invulnerable:1b}`);
  }
  await inventory(f,expected);
  const at=await serverPos(f);
  const args={...g.p,...(g.op==='mc.place'?{block:'minecraft:dirt'}:{}),...(g.expectedBlock?{expectedBlock:g.expectedBlock}:{})};
  result(await f.c.act(g.op,f.body,args),'rejected',g.code);
  await unchanged(f,g.p,g.block,g.held,at,expected);
});

test('matching partial stack increments once and explicit face requires that support',async t=>{
  const f=await fixture(t);
  await setBlock(f,target,'minecraft:dirt');await setHand(f,'minecraft:dirt',63);
  result(await f.c.act('mc.dig',f.body,{...target,expectedBlock:'minecraft:dirt'}),'done','broken');
  await blockViews(f,target,'minecraft:air');
  await collectDigDrop(f,target,'minecraft:dirt',[{item:'minecraft:dirt',count:63}]);
  await inventory(f,[{item:'minecraft:dirt',count:64}]);
  const at=await serverPos(f);
  result(await f.c.act('mc.place',f.body,{...target,block:'minecraft:dirt',face:'bottom'}),'rejected','no_support');
  await unchanged(f,target,'minecraft:air',{item:'minecraft:dirt',count:64},at);
  result(await f.c.act('mc.place',f.body,{...target,block:'minecraft:dirt',face:'top'}),'done','placed');
  await blockViews(f,target,'minecraft:dirt');await inventory(f,[{item:'minecraft:dirt',count:63}]);
});

test('netherrack uses the required-tool multiplier rather than dirt speed',async t=>{
  const f=await fixture(t);await setBlock(f,target,'minecraft:netherrack');
  const start=performance.now();
  result(await f.c.act('mc.dig',f.body,{...target,expectedBlock:'minecraft:netherrack'},{deadline_s:10}),'done','broken');
  const reference=bodyProfile(f.data).drops==='block';
  assert.ok(performance.now()-start>=(reference?2950:1950),'required-tool bare-hand break must not be instant');
  const drop=bareHandDrop(f.data,'minecraft:netherrack');
  await blockViews(f,target,'minecraft:air');await inventory(f,drop?[drop]:[]);
});

test('bare-hand stone takes at least five dirt break times and both drops are conserved',async t=>{
  const f=await fixture(t),times={};
  for(const block of ['dirt','stone']) {
    await setBlock(f,target,`minecraft:${block}`);
    const start=performance.now();
    const response=await f.c.act('mc.dig',f.body,{...target,expectedBlock:`minecraft:${block}`},{deadline_s:30});
    times[block]=performance.now()-start;
    const held=bareHandDrop(f.data,`minecraft:${block}`);
    assert.deepEqual(result(response,'done','broken'),{
      changed:[{pos:target,from:`minecraft:${block}`,to:'minecraft:air'}],held:bodyProfile(f.data).drops==='vanilla'?null:held});
    if(held) await collectDigDrop(f,target,held.item);
    await blockViews(f,target,'minecraft:air'); await inventory(f,held?[held]:[]);
    if(held) {
      result(await f.c.act('mc.place',f.body,{...target,block:`minecraft:${block}`}),'done','placed');
      await blockViews(f,target,`minecraft:${block}`); await inventory(f,[]);
    }
  }
  assert.ok(times.stone>=5*times.dirt,`stone ${times.stone.toFixed(1)}ms vs dirt ${times.dirt.toFixed(1)}ms`);
  assert.ok(times.dirt>=650,'dirt break must not be instant');
});

test('stop cancels an in-progress dig, releases busy slot and leaves no drop or delayed break',async t=>{
  const f=await fixture(t),at=await serverPos(f);
  await setBlock(f,target,'minecraft:stone');
  const pending=f.c.act('mc.dig',f.body,{...target,expectedBlock:'minecraft:stone'},{id:'stop-dig',deadline_s:30});
  await running(f,'stop-dig');
  result(await f.c.act('mc.place',f.body,{x:4,y:78,z:2,block:'minecraft:dirt'}),'rejected','busy');
  assert.deepEqual(result(await f.c.act('mc.stop',f.body),'done','stopped'),{cancelled:'stop-dig'});
  result(await pending,'cancelled','stopped');
  await unchanged(f,target,'minecraft:stone',null,at);
  // Stay observable past the original completion time without a fixed sleep.
  result(await f.c.act('mc.follow',f.body,{player:f.data.owner.player,dist:3,seconds:12},{deadline_s:15}),'done','deadline_reached');
  await blockViews(f,target,'minecraft:stone'); await inventory(f,[]);
  await assert.rejects(f.c.next(m=>m.id==='stop-dig',{timeoutMs:200}),/no matching message/);
});

test('a short dig deadline preserves the block and empty hand',async t=>{
  const f=await fixture(t),at=await serverPos(f);
  await setBlock(f,target,'minecraft:stone');
  const start=performance.now();
  result(await f.c.act('mc.dig',f.body,{...target,expectedBlock:'minecraft:stone'},{deadline_s:1}),'timed_out','deadline');
  assert.ok(performance.now()-start>=900,'deadline must not be an immediate rejection');
  await unchanged(f,target,'minecraft:stone',null,at);
});

test('mid-dig target replacement interrupts rather than destroying the replacement or minting a drop',async t=>{
  const f=await fixture(t),at=await serverPos(f);
  await setBlock(f,target,'minecraft:stone');
  const pending=f.c.act('mc.dig',f.body,{...target,expectedBlock:'minecraft:stone'},{id:'mutated-dig',deadline_s:30});
  await running(f,'mutated-dig');
  await setBlock(f,target,'minecraft:gold_block');
  result(await pending,'failed','interrupted');
  await unchanged(f,target,'minecraft:gold_block',null,at);
});
