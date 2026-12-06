import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,until,serverPos} from '../../driver/conformance/fixture.mjs';
import {cast,buildVillage} from './build-village.mjs';
test('living village preset rebuilds scenic landmarks, stock and profession cast reproducibly',async t=>{
  let f;t.after(async()=>{try{await f.r.run('cmvillager clear');}catch{}});f=await fixture(t);
  const first=await buildVillage(f.r);const second=await buildVillage(f.r);
  assert.equal(first.villagers.length,5);assert.equal(second.villagers.length,5);
  assert.equal(new Set([...first.villagers,...second.villagers].map(v=>v.id)).size,10);
  for(const v of cast) {
    const e=await until(()=>f.o.entities('villager').find(e=>f.o.customName(e)===`[AI] ${v.name}`));
    assert.match(await f.r.run(`data get entity ${e.uuid} VillagerData.profession`),new RegExp(`minecraft:${v.profession}`));
  }
  const farmer=second.villagers.find(v=>v.profession==='farmer');
  const entity=await until(()=>f.o.entities('villager').find(e=>f.o.customName(e)===`[AI] ${farmer.name}`));
  const result=await f.c.act('villager.move',farmer.id,{x:-15,y:78,z:-10},{deadline_s:5});
  assert.equal(result.result.code,'arrived','farmer can leave the built garden without operator terrain edits');
  const pos=await serverPos({...f,e:entity});
  assert.ok(Math.hypot(pos.x+15,pos.y-78,pos.z+10)<=1);
  await until(()=>Math.abs(f.o.entityByUuid(entity.uuid).position.z-pos.z)<.15);
  assert.match(await f.r.run('execute if block -16 77 -16 farmland'),/Test passed/);
  assert.deepEqual(f.c.violations,[]);
  assert.match(await f.r.run('data get block 5 78 6 Items[0].count'),/32/);
  assert.match(await f.r.run('execute if block 29 78 0 oak_fence'),/Test passed/);
  assert.match(await f.r.run('execute if block 0 81 0 water'),/Test passed/);
});