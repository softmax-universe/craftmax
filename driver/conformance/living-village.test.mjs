import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture,until,sleep,serverPos,connector} from './fixture.mjs';

async function setup(t,profession='farmer') {
  let f;
  t.after(async()=>{try{await f.r.run('cmvillager clear');await f.r.run('helper release all');}catch{}});
  f=await fixture(t);
  await f.r.run('cmvillager clear');
  const response=await f.r.run(`cmvillager spawn Dot 2 78 2 ${profession}`);
  f.v=response.match(/h_[0-9a-f-]+/)?.[0];assert.ok(f.v,response);
  f.ve=await until(()=>f.o.entities('villager').find(e=>f.o.customName(e)==='[AI] Dot'));
  return f;
}
const move=(f,args,options)=>f.c.act('villager.move',f.v,args,options);
const vpos=f=>serverPos({...f,e:f.ve});
test('living village walks with physical arrival, bounds, replay and unchanged ground',async t=>{
  const f=await setup(t);const seen=[];
  f.o.bot.on('entityMoved',e=>{if(e.uuid===f.ve.uuid)seen.push({...e.position});});
  const args={x:8,y:78,z:2};const action=move(f,args,{id:'v-walk',deadline_s:5});
  assert.equal((await move(f,{x:12,y:78,z:2})).result.code,'busy');
  const r=(await action).result;assert.equal(r.code,'arrived');
  assert.deepEqual((await move(f,args,{id:'v-walk'})).result,r);
  const pos=await vpos(f);assert.ok(Math.hypot(pos.x-8,pos.y-78,pos.z-2)<=1);
  await until(()=>Math.abs(f.o.entityByUuid(f.ve.uuid).position.x-pos.x)<.15);
  assert.ok(seen.some(p=>p.x>2 && p.x<7),'observed intermediate ground steps');
  assert.ok(seen.every(p=>p.y===78),'never flies');
  for(const target of [{x:33,y:78,z:2},{x:0,y:75,z:0},{x:-32,y:78,z:0}])
    assert.equal((await move(f,target)).result.code,'not_in_claim');
  assert.deepEqual(await vpos(f),pos);
  assert.match(await f.r.run('execute if block 4 77 2 stone'),/Test passed/);
  assert.deepEqual(f.c.violations,[]);
});
test('living village obstacles timeout without grief and kill/replacement stop movement',async t=>{
  const f=await setup(t);
  await f.r.run('fill 1 78 1 3 81 1 stone');await f.r.run('fill 1 78 3 3 81 3 stone');
  await f.r.run('fill 1 78 2 1 81 2 stone');await f.r.run('fill 3 78 2 3 81 2 stone');
  assert.equal((await move(f,{x:8,y:78,z:2},{deadline_s:1})).result.status,'timed_out');
  assert.deepEqual(await vpos(f),{x:2,y:78,z:2});
  assert.match(await f.r.run('execute if block 3 78 2 stone'),/Test passed/);
  await f.r.run('fill 1 78 1 3 81 3 air');
  const moving=move(f,{x:25,y:78,z:2},{deadline_s:10});
  await sleep(250);await f.r.run('helper kill all');
  assert.equal((await moving).result.code,'killed');
  const killed=await vpos(f);await sleep(400);assert.deepEqual(await vpos(f),killed);
  assert.equal((await f.c.act('villager.say_local',f.v,{text:'Hello.'})).result.code,'killed');
  await f.r.run('helper release all');
  const old=f.c;const pending=move(f,{x:25,y:78,z:2},{deadline_s:10}).catch(()=>null);
  await sleep(200);f.c=await connector();await pending;
  const stopped=await vpos(f);await sleep(400);assert.deepEqual(await vpos(f),stopped);old.close();
});
test('living village looks at villager, helper and player but refuses remote/unknown targets',async t=>{
  const f=await setup(t);
  const response=await f.r.run('cmvillager spawn Zip 8 78 2 librarian');
  const other=response.match(/h_[0-9a-f-]+/)?.[0];assert.ok(other);
  const look=target=>f.c.act('villager.look',f.v,{target});
  assert.equal((await look(other)).result.code,'looked');
  assert.match(await f.r.run(`data get entity ${f.ve.uuid} Rotation`),/-90\.0f/);
  await until(()=>Math.abs(f.o.entityByUuid(f.ve.uuid).yaw)>0.1);
  assert.equal((await look(f.body)).result.code,'looked');
  await f.o.bot.activateEntity(f.o.entityByUuid(f.ve.uuid));
  const click=await f.c.next(m=>m.method==='villager.clicked');
  assert.equal((await look(click.params.data.player)).result.code,'looked');
  await f.r.run('tp Owner 50 78 0');
  assert.equal((await look(click.params.data.player)).result.code,'out_of_reach');
  assert.equal((await look('h_missing')).result.code,'out_of_reach');
  assert.equal((await look(f.v)).result.code,'out_of_reach');
});
test('living village ambient speech needs no click, is minor-moderated, nearby and rate bounded',async t=>{
  const f=await setup(t);const lines=[];
  f.o.bot.on('messagestr',text=>{if(text.startsWith('[AI] Dot:'))lines.push(text);});
  const say=text=>f.c.act('villager.say_local',f.v,{text});
  assert.equal((await say('Hello from the garden.')).result.code,'shown');
  await until(()=>lines.length===1);
  assert.equal((await say('Flood.')).result.code,'rate_limited');
  await sleep(1050);
  assert.equal((await say('badword https://example.com')).result.code,'moderation_dropped');
  await sleep(1050);
  const r=(await say('x'.repeat(121))).result;
  assert.equal(r.evidence.moderation,'rewritten');
  await until(()=>lines.length===2);assert.ok(lines[1].length<'[AI] Dot: '.length+121);
  await f.r.run('tp Owner 50 78 0');await sleep(1050);
  assert.equal((await say('Distant line.')).result.code,'no_owner_online');
  assert.equal(lines.length,2);assert.deepEqual(f.c.violations,[]);
});
