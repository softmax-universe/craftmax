// Reference Paper recipe smoke: real recipes, equipment packets and RCON state.
// Run on an owned disposable server with CRAFTMAX_RECIPE_PAPER=enabled|disabled.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,until} from '../conformance/fixture.mjs';
import {setHand,handViews,result,query,running} from '../conformance/blocks-fixture.mjs';
const mode=process.env.CRAFTMAX_RECIPE_PAPER;
const enabled=mode==='enabled';
const item=(name,count=1)=>({item:`minecraft:${name}`,count});
const act=(f,op,args,options={})=>f.c.act(op,f.body,args,options);

test('Paper recipes disabled: absent capabilities and unsupported without mutation',{skip:mode!=='disabled'},async t=>{
  const f=await fixture(t);
  await setHand(f,'minecraft:oak_log',1);
  for(const op of ['mc.craft','mc.smelt']) {
    assert.ok(!f.data.capabilities.ops.includes(op));
    result(await act(f,op,item('oak_planks')),'rejected','unsupported');
    await handViews(f,item('oak_log'));
  }
  assert.deepEqual(f.c.violations,[]);
});

test('Paper craft: shaped/shapeless/stonecut recipes and atomic refusals',{skip:!enabled,timeout:90000},async t=>{
  const f=await fixture(t);
  for(const op of ['mc.craft','mc.smelt']) assert.ok(f.data.capabilities.ops.includes(op));
  await setHand(f,'minecraft:oak_log',1);
  assert.deepEqual(result(await act(f,'mc.craft',item('oak_planks')),'done','crafted'),item('oak_planks',4));
  await handViews(f,item('oak_planks',4));
  await setHand(f,'minecraft:oak_log',2);
  result(await act(f,'mc.craft',item('oak_planks')),'rejected','inventory_full'); await handViews(f,item('oak_log',2));
  result(await act(f,'mc.craft',item('diamond_block')),'rejected','missing_materials'); await handViews(f,item('oak_log',2));
  await setHand(f,'minecraft:iron_ingot',9);
  result(await act(f,'mc.craft',item('iron_block')),'rejected','no_workstation'); await handViews(f,item('iron_ingot',9));
  await f.r.run('setblock 1 78 2 crafting_table');
  assert.deepEqual(result(await act(f,'mc.craft',item('iron_block')),'done','crafted'),item('iron_block'));
  await handViews(f,item('iron_block'));
  await f.r.run('setblock 1 78 2 stonecutter');
  await setHand(f,'minecraft:stone',1);
  assert.deepEqual(result(await act(f,'mc.craft',item('stone_stairs')),'done','crafted'),item('stone_stairs'));
  await handViews(f,item('stone_stairs'));
  assert.deepEqual(f.c.violations,[]);
});

test('Paper smelt: tagged recipe never substitutes another named input',{skip:!enabled,timeout:90000},async t=>{
  const f=await fixture(t,{kind:'golem'});
  await f.r.run('setblock 3 78 2 barrel');
  await f.r.run('setblock 1 78 -1 furnace');
  async function take(name) {
    await f.r.run(`item replace block 3 78 2 container.0 with ${name} 1`);
    result(await act(f,'mc.take',{x:3,y:78,z:2,...item(name)}),'done','taken');
  }
  await take('birch_log'); await take('coal');
  const before=(await query(f,'inventory')).evidence.inventory;
  result(await act(f,'mc.smelt',item('oak_log')),'rejected','missing_materials');
  assert.deepEqual((await query(f,'inventory')).evidence.inventory,before);
  await handViews(f,item('birch_log'));
  await take('oak_log');
  const mixed=(await query(f,'inventory')).evidence.inventory;
  result(await act(f,'mc.smelt',item('oak_log',2)),'rejected','missing_materials');
  assert.deepEqual((await query(f,'inventory')).evidence.inventory,mixed);
  assert.deepEqual(result(await act(f,'mc.smelt',item('oak_log'),{deadline_s:30}),'done','smelted'),item('charcoal'));
  assert.deepEqual((await query(f,'inventory')).evidence.inventory,[item('birch_log'),item('charcoal')]);
  await handViews(f,item('birch_log'));
  assert.deepEqual(f.c.violations,[]);
});

for(const [station,input,output] of [['furnace','raw_iron','iron_ingot'],['blast_furnace','raw_gold','gold_ingot'],['smoker','beef','cooked_beef']]) {
  test(`Paper smelt: ${station} consumes carried input/fuel with bounded atomic completion`,{skip:!enabled,timeout:90000},async t=>{
    const f=await fixture(t,{kind:'golem'});
    await f.r.run('setblock 3 78 2 barrel');
    async function take(name) {
      await f.r.run(`item replace block 3 78 2 container.0 with ${name} 1`);
      result(await act(f,'mc.take',{x:3,y:78,z:2,...item(name)}),'done','taken');
    }
    await take(input);
    result(await act(f,'mc.smelt',item(input)),'rejected','missing_materials');
    await take('coal');
    const before=(await query(f,'inventory')).evidence.inventory;
    result(await act(f,'mc.smelt',item(input)),'rejected','no_workstation');
    await f.r.run(`setblock 1 78 -1 ${station}`);
    await f.r.run('item replace block 1 78 -1 container.0 with cobblestone 1');
    result(await act(f,'mc.smelt',item(input)),'rejected','no_workstation');
    await f.r.run('item replace block 1 78 -1 container.0 with air');
    if(station==='furnace') {
      const pending=act(f,'mc.smelt',item(input),{id:'recipe-stop',deadline_s:30});
      await running(f,'recipe-stop');
      result(await act(f,'mc.craft',item('iron_block')),'rejected','busy');
      result(await act(f,'mc.stop',{}),'done','stopped');
      result(await pending,'cancelled','stopped');
      assert.deepEqual((await query(f,'inventory')).evidence.inventory,before);
      result(await act(f,'mc.smelt',item(input),{deadline_s:1}),'timed_out','deadline');
      assert.deepEqual((await query(f,'inventory')).evidence.inventory,before);
    }
    const started=Date.now();
    assert.deepEqual(result(await act(f,'mc.smelt',item(input),{deadline_s:30}),'done','smelted'),item(output));
    assert.ok(Date.now()-started>=(station==='furnace'?9900:4900),'must wait for vanilla cooking duration');
    assert.deepEqual((await query(f,'inventory')).evidence.inventory,[item(output)]);
    await handViews(f,item(output));
    assert.match(await f.r.run('data get block 1 78 -1 Items'),/\[\]/,'shared furnace slots are never borrowed');
    assert.match(await f.r.run('data get block 1 78 -1 lit_time_remaining'),/block data: 0s?$/);
    await until(()=>f.o.blockAt(1,78,-1)===station);
    assert.deepEqual(f.c.violations,[]);
  });
}
