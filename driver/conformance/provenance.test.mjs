// Genuine player placements exercise Paper BlockPlaceEvent, not operator setblock attribution.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Vec3} from 'vec3';
import {fixture,owner,until} from './fixture.mjs';
import {blockViews,result} from './blocks-fixture.mjs';

test('foreign player build is protected inside owner claim; owner dig retains attribution', {timeout:120000}, async t=>{
  const f=await fixture(t);
  const friend=await owner({username:'Friend'});t.after(()=>friend.quit());
  const foreign={x:3,y:78,z:1}, own={x:3,y:78,z:-1};
  async function place(player,p) {
    const name=player.bot.username;
    await f.r.run(`gamemode creative ${name}`);
    await f.r.run(`tp ${name} 1 78 ${p.z}`);
    await until(()=>Math.abs(player.bot.entity.position.x-1)<.8 && Math.abs(player.bot.entity.position.z-p.z)<.8);
    await f.r.run(`give ${name} minecraft:dirt 1`);
    const item=await until(()=>player.bot.inventory.items().find(i=>i.name==='dirt'));
    await player.bot.equip(item,'hand');
    const support=await until(()=>player.bot.blockAt(new Vec3(p.x,p.y-1,p.z)));
    assert.equal(support.name,'stone');
    await player.bot.placeBlock(support,new Vec3(0,1,0));
    await blockViews(f,p,'minecraft:dirt');
    await f.r.run(`tp ${name} -2 78 0`);
  }
  await place(friend,foreign);
  await place(f.o,own);
  await f.r.run(`tp ${f.e.uuid} 2 78 0`);
  await until(()=>{
    const e=f.o.entityByUuid(f.e.uuid);
    return e && Math.abs(e.position.x-2)<.8 && Math.abs(e.position.z)<.8;
  });
  const refused=await f.c.act('mc.dig',f.body,foreign);
  result(refused,'rejected','protected');
  assert.equal(refused.result.evidence?.provenance,undefined);
  await blockViews(f,foreign,'minecraft:dirt'); // independent RCON predicate + actual owner client
  const allowed=await f.c.act('mc.dig',f.body,own);
  const evidence=result(allowed,'done','broken');
  assert.equal(evidence.provenance,'owner');
  assert.deepEqual(evidence.changed,[{pos:own,from:'minecraft:dirt',to:'minecraft:air'}]);
  for(const identity of [f.o.bot.username,friend.bot.username,f.o.bot.player.uuid,friend.bot.player.uuid])
    assert.ok(!JSON.stringify(evidence).includes(identity),'receipt must not expose player identity');
  await blockViews(f,own,'minecraft:air');
  await blockViews(f,foreign,'minecraft:dirt');
  assert.deepEqual(f.c.violations,[]);
});
