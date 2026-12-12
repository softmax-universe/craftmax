import {test} from 'node:test';
import './living-village.test.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {joinOwner} from '../src/owner.mjs';
import {fixture, connector, until, sleep, agree, serverPos, command} from './fixture.mjs';
const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG ?? new URL('./config.demo.json',import.meta.url)));
const script='Welcome to the village.';
function watch(o) {
  const lines=[]; o.bot.on('messagestr',text=>{if(text.startsWith('[AI] Dot: ')) lines.push({text,at:Date.now()});}); return lines;
}
async function setup(t) {
  let f;
  t.after(async()=>{try {await f.r.run('cmvillager clear'); await f.r.run('helper class Owner minor'); await f.r.run('helper release all');} catch {}});
  f=await fixture(t);
  await f.r.run('helper class Owner minor');
  await f.r.run('cmvillager clear');
  const response=await f.r.run('cmvillager spawn Dot 2 78 2');
  f.v=response.match(/h_[0-9a-f-]+/)?.[0]; assert.ok(f.v,response);
  f.ve=await until(()=>f.o.entities('villager').find(e=>f.o.customName(e)==='[AI] Dot'));
  f.lines=watch(f.o); return f;
}
async function stranger(t,f) {
  const s=await joinOwner({host:process.env.MC_HOST ?? config.host ?? '127.0.0.1',port:Number(process.env.MC_PORT ?? config.minecraft?.port ?? 25665),username:'Stranger'});
  t.after(()=>s.quit()); await f.r.run('gamemode creative Stranger'); await f.r.run('tp Stranger 1 78 0');
  await until(()=>s.entityByUuid(f.ve.uuid)); return s;
}
async function click(f,o=f.o) {
  const at=Date.now(); await o.bot.activateEntity(o.entityByUuid(f.ve.uuid));
  const m=await f.c.next(m=>m.method==='villager.clicked');
  assert.equal(m.params.body,f.v); assert.equal(m.params.data.villager,f.v);
  assert.equal(o.bot.currentWindow,null,'NPC never opens trades');
  return {...m.params.data,at};
}
function say(f,c,text,options={}) {
  return f.c.act('villager.say',f.v,{villager:f.v,player:c.player,click:c.click,text},options);
}
async function noEvent(f) {await assert.rejects(f.c.next(m=>m.method==='villager.clicked'||m.method==='mc.heard',{timeoutMs:400}),/no matching message/);}
async function views(f) {
  assert.match(await f.r.run(`data get entity ${f.ve.uuid} NoAI`),/1b/);
  assert.match(await f.r.run(`data get entity ${f.ve.uuid} Offers`),/Recipes: \[\]|Found no elements matching Offers|entity data: \{\}$/);
  const pos=await f.r.run(`data get entity ${f.ve.uuid} Pos`); assert.match(pos,/\[2.0d, 78.0d, 2.0d\]/);
  assert.equal(f.o.entityByUuid(f.ve.uuid).position.x,2);
  assert.deepEqual(f.c.violations,[]); await agree(f,await serverPos(f),.15);
}

for(const cls of ['minor','adult']) test(`villager click carries class and opaque quest; moderated answer is clicker-only (${cls})`,async t=>{
  const f=await setup(t),s=await stranger(t,f),other=watch(s);
  await f.r.run(`helper class Owner ${cls}`);
  const quest={quest:'river',stage:2,nested:{done:false},unknown:['opaque',3]};
  assert.match(await f.r.run(`cmvillager quest Owner ${JSON.stringify(quest)}`),/quest state set/);
  const c=await click(f); assert.equal(c.data_class,cls); assert.deepEqual(c.quest_state,quest);
  const text=`Private ${cls} quest reply.`; const first=await say(f,c,text,{id:`villager-${cls}`});
  assert.equal(first.result.code,'shown'); assert.deepEqual(first.result.evidence,{shown:text,moderation:'passed'});
  await until(()=>f.lines.length===1); assert.equal(f.lines[0].text,`[AI] Dot: ${text}`);
  assert.deepEqual((await say(f,c,'Must not show',{id:`villager-${cls}`})).result,first.result);
  assert.equal((await say(f,c,'Consumed click')).result.code,'too_late');
  await sleep(3200); assert.equal(f.lines.length,1); assert.deepEqual(other,[]);
  await views(f);
});

test('unanswered click falls back at the window; late answer never adds a second line',async t=>{
  const f=await setup(t),s=await stranger(t,f),other=watch(s),c=await click(f);
  await until(()=>f.lines.length===1,5000);
  const elapsed=f.lines[0].at-c.at; assert.ok(elapsed>=2900 && elapsed<4500,`fallback at ${elapsed}ms`);
  assert.equal(f.lines[0].text,`[AI] Dot: ${script}`);
  assert.equal((await say(f,c,'Late quest answer')).result.code,'too_late');
  await sleep(350); assert.equal(f.lines.length,1); assert.deepEqual(other,[]); await views(f);
});

test('two clickers and repeated clicks have independent one-shot windows',async t=>{
  const f=await setup(t),s=await stranger(t,f),other=watch(s);
  await f.r.run('helper class Stranger adult');
  const a=await click(f),b=await click(f,s),c=await click(f);
  assert.equal(b.data_class,'adult'); assert.notEqual(a.player,b.player);
  assert.equal(new Set([a.click,b.click,c.click]).size,3);
  assert.equal((await say(f,{...a,player:b.player},'Wrong clicker')).result.code,'too_late');
  assert.equal((await say(f,a,'First private line.')).result.code,'shown');
  assert.equal((await say(f,b,'Second private line.')).result.code,'shown');
  await until(()=>f.lines.length===2 && other.length===1,5000);
  assert.deepEqual(f.lines.map(l=>l.text),['[AI] Dot: First private line.',`[AI] Dot: ${script}`]);
  assert.deepEqual(other.map(l=>l.text),['[AI] Dot: Second private line.']);
  assert.equal((await say(f,c,'Too late third')).result.code,'too_late');
  await f.r.run('helper class Stranger minor'); await views(f);
});

test('blocked replies preserve fallback; rewritten minor reply consumes its click',async t=>{
  const f=await setup(t),c=await click(f);
  for(const text of ['badword private','https://example.com']) assert.equal((await say(f,c,text)).result.code,'moderation_dropped');
  assert.deepEqual(f.lines,[]); await until(()=>f.lines.length===1,5000);
  assert.equal(f.lines[0].text,`[AI] Dot: ${script}`);
  const c2=await click(f),r=await say(f,c2,'R'.repeat(150));
  assert.equal(r.result.evidence.moderation,'rewritten'); assert.equal(r.result.evidence.shown,'R'.repeat(120));
  await until(()=>f.lines.length===2); await sleep(3200); assert.equal(f.lines.length,2); await views(f);
});

test('without a click or after session replacement no runtime speech; old fallback survives replacement',async t=>{
  const f=await setup(t);
  assert.equal((await say(f,{player:f.data.owner.player,click:'invented'},'Unsolicited')).result.code,'too_late');
  f.o.bot.chat('Dot, hello'); await noEvent(f); assert.deepEqual(f.lines,[]);
  const c=await click(f),old=f.c; f.c=await connector(); await old.whenClosed();
  assert.equal((await say(f,c,'Old session reply')).result.code,'too_late'); await noEvent(f);
  await until(()=>f.lines.length===1,5000); assert.equal(f.lines[0].text,`[AI] Dot: ${script}`); await views(f);
});

test('runtime disconnected: every actual click gets exactly one scripted line, none replay on reconnect',async t=>{
  const f=await setup(t),s=await stranger(t,f),other=watch(s);
  f.c.close(); await f.c.whenClosed();
  for(let n=0;n<2;n++) {
    await f.o.bot.activateEntity(f.o.entityByUuid(f.ve.uuid));
    await until(()=>f.lines.length===n+1,5000);
    assert.equal(f.lines[n].text,`[AI] Dot: ${script}`);
  }
  await s.bot.activateEntity(s.entityByUuid(f.ve.uuid)); await until(()=>other.length===1,5000);
  assert.equal(other[0].text,`[AI] Dot: ${script}`); assert.equal(f.lines.length,2);
  f.c=await connector(); await noEvent(f); await sleep(350); assert.equal(f.lines.length,2); assert.equal(other.length,1); await views(f);
});

test('off-hand, operator controls, foreign body and global kill cannot bypass the click gate',async t=>{
  const f=await setup(t);
  await command(f.o,'/cmvillager spawn Dot 2 78 2','operator only');
  f.o.bot._client.write('use_entity',{target:f.ve.id,mouse:0,sneaking:false,hand:1,location:{x:0,y:0,z:0}});
  await noEvent(f); assert.deepEqual(f.lines,[]);
  const c=await click(f);
  const r=await f.c.act('villager.say',f.body,{villager:f.v,player:c.player,click:c.click,text:'Wrong body'});
  assert.equal(r.result.code,'unknown_body');
  await f.r.run('helper kill all');
  assert.equal((await say(f,c,'Killed reply')).result.code,'killed');
  await f.r.run('helper release all');
  assert.equal((await say(f,c,'Cannot resurrect after release')).result.code,'too_late');
  await sleep(3200); assert.deepEqual(f.lines,[]); await views(f);
});
