// Recorded tool-choice regression + real Paper world proof. No inference provider.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {until} from './fixture.mjs';
import {blockViews,result,handViews} from './blocks-fixture.mjs';
import {validateParams} from '../src/schema.mjs';

const recording=JSON.parse(readFileSync(new URL('./clear-ground.recording.json',import.meta.url)));
export async function clearGround(f){
  assert.ok(f.data.capabilities.ops.includes('mc.clear_area'),'enable CRAFTMAX_CLEAR_AREA=true');
  // Reproduce the reported superflat surface at block Y=76, including identical
  // stone in the floor and structures. The ordinary fixture pads its floor at 77.
  await f.r.run('fill -1 77 -2 5 80 2 air');
  await f.r.run('fill -1 75 -2 5 76 2 stone');
  // Authoritative full-depth snapshot, well outside the helper claim/scene.
  await f.r.run('clone -1 -64 -2 5 76 2 32 -64 -2 replace force');
  try {
  const structures=[{x:2,y:77,z:0},{x:2,y:78,z:0},{x:3,y:77,z:0}];
  for(const p of structures){await f.r.run(`setblock ${p.x} ${p.y} ${p.z} stone`);await blockViews(f,p,'minecraft:stone');}
  const moved=new Promise(resolve=>f.o.bot.once('forcedMove',resolve));
  await f.r.run('tp Owner 0 77 0');await moved;
  result(await f.c.act('mc.goto',f.body,{x:0,y:79,z:0}),'done','arrived');
  // Replay authored model tool replies through the real public wire. Recorded
  // choices are regression inputs, not claims about live model generalization.
  for(const turn of recording.turns){
    assert.ok(validateParams(turn.op,{body:f.body,deadline_s:30,args:turn.args}).ok);
    const response=await f.c.act(turn.op,f.body,turn.args,{deadline_s:30});
    if(turn.op==='mc.query'){
      const e=result(response,'done','queried');
      assert.equal(e.ground?.pos.y,76,JSON.stringify(e));
      assert.equal(e.ground.block,'minecraft:stone');
    }else{
      const e=result(response,'done','area_cleared');
      assert.equal(e.completed,turn.args.y2===75?0:3);assert.ok(e.changed.every(c=>c.pos.y>76));
    }
  }
  for(const p of structures)await blockViews(f,p,'minecraft:air');
  for(let x=-1;x<=5;x++)for(let z=-2;z<=2;z++)for(let y=75;y<=76;y++)
    await blockViews(f,{x,y,z},'minecraft:stone');
  assert.match(await f.r.run('execute if blocks -1 -64 -2 5 76 2 32 -64 -2 all'),/Test passed/);
  await handViews(f,{item:'minecraft:stone',count:3});
  assert.deepEqual(f.c.violations,[]);
  } finally {
    await f.r.run('fill -1 77 -2 5 80 2 air');
    await f.r.run('fill -1 77 -2 5 77 2 stone');
    await f.r.run('fill 32 -64 -2 38 76 2 air');
    await f.r.run(`item replace entity ${f.e.uuid} weapon.mainhand with air`);
  }
}
