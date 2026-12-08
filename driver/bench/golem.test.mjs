// Real Paper acceptance, intentionally outside driver unit tests and fast PR smoke.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fixture, serverPos, until, distance } from '../conformance/fixture.mjs';
import { loadWorlds, digest } from './reference.mjs';
const worlds=loadWorlds(),rows=[];
const output=process.env.CRAFTMAX_PATH_REPORT;
assert.equal(process.env.CRAFTMAX_PATH_DISPOSABLE,'yes','set CRAFTMAX_PATH_DISPOSABLE=yes only for an owned disposable Paper world');
const source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
after(()=>{
  const reached=rows.filter(r=>r.reached).length;
  const report={format:1,source,worlds:rows.length,reached,misses:rows.filter(r=>!r.reached).map(r=>r.world),rows};
  if(output) writeFileSync(output,JSON.stringify(report,null,2)+'\n');
  console.log(`GOLEM ${reached}/${worlds.length} reached; misses: ${report.misses.join(', ')}`);
  assert.equal(rows.length,10,'every saved world must be executed');
  assert.ok(reached>=8,`only ${reached}/10 golem goals reached`);
});
for(const world of worlds) test(`saved world ${world.id}: golem ${world.golem.expectedReach?'reaches':'documents miss'}`,{timeout:90000},async t=>{
  const f=await fixture(t,{kind:'golem'});
  // Sealed boundary matches offline out-of-volume bedrock, not a fresh flat-world detour.
  const [a,b,c]=world.bounds.min,[A,B,C]=world.bounds.max;
  const fills=[
    {from:[a-1,b-1,c-1],to:[A+1,b-1,C+1],block:'bedrock'},
    {from:[a-1,B+1,c-1],to:[A+1,B+1,C+1],block:'bedrock'},
    {from:[a-1,b,c-1],to:[a-1,B,C+1],block:'bedrock'},
    {from:[A+1,b,c-1],to:[A+1,B,C+1],block:'bedrock'},
    {from:[a,b,c-1],to:[A,B,c-1],block:'bedrock'},
    {from:[a,b,C+1],to:[A,B,C+1],block:'bedrock'},...world.fills];
  await f.r.run('tp Owner -5.5 84 -5.5');
  for(const fill of fills) {
    const reply=await f.r.run(`fill ${fill.from.join(' ')} ${fill.to.join(' ')} minecraft:${fill.block}`);
    assert.match(reply,/Successfully filled|No blocks were filled/);
  }
  const [sx,sy,sz]=world.start;
  await f.r.run(`tp ${f.e.uuid} ${sx+.5} ${sy} ${sz+.5}`);
  await until(async()=>distance(await serverPos(f),{x:sx+.5,y:sy,z:sz+.5})<.15);
  const receipts=[];
  // Bridge preparation is explicit required-act work, not automatic goto terrain edits.
  if(world.policy.scaffolding) {
    await f.r.run('setblock -3 78 3 barrel');
    await f.r.run(`item replace block -3 78 3 container.0 with cobblestone ${world.policy.scaffolding}`);
    const approach=(await f.c.act('mc.goto',f.body,{x:-3,y:78,z:2,r:1})).result;
    assert.equal(approach.status,'done',JSON.stringify(approach));
    const r=(await f.c.act('mc.take',f.body,{x:-3,y:78,z:3,item:'minecraft:cobblestone',count:world.policy.scaffolding})).result;
    assert.equal(r.status,'done',JSON.stringify(r));receipts.push(r);
    await f.r.run('setblock -3 78 3 air');
    // Walk to the near lip; the shorter body's eye cannot see the trench
    // placement centres from the saved starting cell through the stone floor.
    const returned=(await f.c.act('mc.goto',f.body,{x:0,y:sy,z:sz,r:1})).result;
    assert.equal(returned.status,'done',JSON.stringify(returned));
  }
  for(const action of world.golem.prelude) {
    const r=(await f.c.act(action.op,f.body,action.args)).result;
    assert.equal(r.status,'done',JSON.stringify(r));receipts.push(r);
    const {x,y,z}=action.args;
    assert.match(await f.r.run(`execute if block ${x} ${y} ${z} cobblestone`),/Test passed/);
    await until(()=>f.o.blockAt(x,y,z)==='cobblestone');
  }
  const [x,y,z]=world.goal,goal={x,y,z};
  const reply=await f.c.act('mc.goto',f.body,{...goal,r:1},{deadline_s:12});
  const result=reply.result;assert.ok(result,JSON.stringify(reply));
  const position=await serverPos(f);
  await until(()=>{const e=f.o.entityByUuid(f.e.uuid);return e && distance(e.position,position)<.15;});
  if(result.status==='done') assert.deepEqual(result.evidence.pos,{x:Math.floor(position.x),y:Math.floor(position.y),z:Math.floor(position.z)});
  let claimProbe;
  if(world.claim) {
    claimProbe=(await f.c.act('mc.dig',f.body,{x:8,y:77,z:0,expectedBlock:'minecraft:stone'})).result;
    assert.equal(claimProbe.code,'not_in_claim',JSON.stringify(claimProbe));
    assert.match(await f.r.run('execute if block 8 77 0 stone'),/Test passed/);
    await until(()=>f.o.blockAt(8,77,0)==='stone');
  }
  const reached=result.status==='done' && result.code==='arrived' && distance(position,goal)<=1.05;
  rows.push({world:world.id,worldSha256:digest(world),reached,result,serverPosition:position,ownerPosition:{x:f.o.entityByUuid(f.e.uuid).position.x,y:f.o.entityByUuid(f.e.uuid).position.y,z:f.o.entityByUuid(f.e.uuid).position.z},prelude:receipts,...(claimProbe?{claimProbe}:{})});
  assert.deepEqual(f.c.violations,[]);
  assert.equal(reached,world.golem.expectedReach,JSON.stringify(rows.at(-1)));
  if(!reached) assert.equal(result.status,'timed_out',JSON.stringify(result));
});
