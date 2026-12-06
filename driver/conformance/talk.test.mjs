import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { joinOwner } from '../src/owner.mjs';
import { fixture, connector, agree, serverPos, sleep, until, command } from './fixture.mjs';

const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG ?? new URL('./config.demo.json',import.meta.url),'utf8'));
const expand=p=>p.replace(/^~(?=\/)/,homedir());
const logPath=expand(process.env.CRAFTMAX_ACTION_LOG ?? (process.env.CRAFTMAX_STATE ? `${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl` : null) ?? config.action_log ?? '~/.cache/craftmax/server/paper/plugins/CraftmaxAdapter/actions.jsonl');
function logRows() { return readFileSync(logPath,'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)); }
function watch(o) { const lines=[]; o.bot.on('messagestr',s=>lines.push(s)); return lines; }
async function noEvent(c,method) { await assert.rejects(c.next(m=>m.method===method,{timeoutMs:450}),/no matching message/); }
async function logged(id,result,baseline) {
  const row=await until(()=>logRows().slice(baseline).find(r=>(r.id ?? r.action?.id)===id && r.result));
  assert.deepEqual(row.result,result,'operator action log agrees with wire result');
}
async function classCommand(f,value) {
  const template=config.fixtures?.set_class?.command ?? 'helper class {player} {class}';
  await f.r.run(template.replaceAll('{player}','Owner').replaceAll('{class}',value));
}
async function stranger(t,f) {
  const s=await joinOwner({host:process.env.MC_HOST ?? config.host ?? '127.0.0.1',port:Number(process.env.MC_PORT ?? config.minecraft?.port ?? 25665),username:'Stranger'});
  t.after(()=>s.quit());
  await f.r.run('gamemode creative Stranger');
  await f.r.run('tp Stranger 1 78 0');
  await until(()=>s.entityByUuid(f.e.uuid));
  return s;
}

for(const dataClass of ['minor','adult']) test(`owner-only click, addressed chat and moderated replies (${dataClass})`,async t=>{
  let f;
  t.after(async()=>{if(f) await classCommand(f,'minor');});
  f=await fixture(t);
  const s=await stranger(t,f),baseline=logRows().length;
  await classCommand(f,dataClass);
  // Re-enumeration verifies the class in the public body metadata as well as events.
  f.c.close(); await f.c.whenClosed(); f.c=await connector();
  const appeared=await f.c.next(m=>m.method==='body.appeared' && m.params.body===f.body);
  assert.equal(appeared.params.data.owner.data_class,dataClass);
  const observed=await f.c.act('mc.query',f.body,{what:'entities'});
  assert.equal(observed.result.code,'queried');
  const ownerEntity=observed.result.evidence.entities.find(e=>e.player===f.data.owner.player);
  assert.ok(ownerEntity,'visible owner is in query observations');
  assert.equal(ownerEntity.data_class,dataClass,'entity observations use the configured class too');
  const ownerLines=watch(f.o),strangerLines=watch(s),at=await serverPos(f);
  // An actual use-entity packet, from each player, exercises the server's click listener.
  await s.bot.activateEntity(s.entityByUuid(f.e.uuid));
  await noEvent(f.c,'mc.clicked');
  await f.o.bot.activateEntity(f.o.entityByUuid(f.e.uuid));
  const clicked=await f.c.next(m=>m.method==='mc.clicked');
  assert.equal(clicked.params.body,f.body);
  assert.equal(clicked.params.data.player,f.data.owner.player);
  assert.equal(clicked.params.data.data_class,dataClass);
  assert.ok(clicked.params.data.owner_pos);
  assert.ok("looking_at" in clicked.params.data);
  s.bot.chat('Pip, stranger probe');
  await noEvent(f.c,'mc.heard');
  f.o.bot.chat('hello without addressing the helper');
  await noEvent(f.c,'mc.heard');
  f.o.bot.chat('Pip, hello');
  const heard=await f.c.next(m=>m.method==='mc.heard');
  assert.equal(heard.params.body,f.body);
  assert.equal(heard.params.data.player,f.data.owner.player);
  assert.equal(heard.params.data.data_class,dataClass);
  assert.match(heard.params.data.text,/hello/);
  await until(()=>ownerLines.some(l=>l.includes('Pip, hello')) && strangerLines.some(l=>l.includes('Pip, hello')));

  const cap=f.c.hello.limits.reply_chars[dataClass];
  assert.equal(cap,config.moderation?.reply_chars?.[dataClass] ?? (dataClass==='minor'?120:300));
  for(const [suffix,text,moderation] of [
    ['passed',`Private ${dataClass} reply probe.`, 'passed'],
    ['rewritten','R'.repeat(cap+25),'rewritten'],
  ]) {
    const id=`talk-${dataClass}-${suffix}`;
    const r=await f.c.act('mc.reply',f.body,{text},{id});
    assert.equal(r.result.status,'done'); assert.equal(r.result.code,'shown');
    const shown=r.result.evidence.shown;
    assert.equal(r.result.evidence.moderation,moderation);
    assert.ok(shown.length>0 && shown.length<=cap);
    if(moderation==='passed') assert.equal(shown,text); else assert.notEqual(shown,text);
    await until(()=>ownerLines.some(l=>l.includes(shown)));
    await sleep(300);
    assert.ok(!strangerLines.some(l=>l.includes(shown)),'private reply leaked to Stranger');
    await logged(id,r.result,baseline);
  }
  for(const [suffix,text] of [['blocked','badword blocked-probe'],['link','https://example.com/private-probe']]) {
    const beforeOwner=ownerLines.length,beforeStranger=strangerLines.length,id=`talk-${dataClass}-${suffix}`;
    const r=await f.c.act('mc.reply',f.body,{text},{id});
    assert.equal(r.result.status,'rejected'); assert.equal(r.result.code,'moderation_dropped');
    await sleep(450);
    assert.deepEqual(ownerLines.slice(beforeOwner),[],'dropped reply must show nothing to Owner');
    assert.deepEqual(strangerLines.slice(beforeStranger),[],'dropped reply must show nothing to Stranger');
    await logged(id,r.result,baseline);
  }
  await agree(f,at,0.15);
  assert.deepEqual(f.c.violations,[]);
});

test('reply with owner offline is refused rather than broadcast to Stranger',async t=>{
  const f=await fixture(t),s=await stranger(t,f),lines=watch(s),baseline=logRows().length;
  f.o.quit();
  await until(async()=>!(await f.r.run('list')).includes('Owner'));
  const text='Offline private reply probe',r=await f.c.act('mc.reply',f.body,{text},{id:'talk-offline'});
  assert.equal(r.result.status,'rejected'); assert.equal(r.result.code,'no_owner_online');
  await logged('talk-offline',r.result,baseline); await sleep(400);
  assert.ok(!lines.some(l=>l.includes(text)));
  const pos=await serverPos(f);
  await until(()=>s.entityByUuid(f.e.uuid) && Math.hypot(...['x','y','z'].map(k=>s.entityByUuid(f.e.uuid).position[k]-pos[k]))<0.15);
  assert.deepEqual(f.c.violations,[]);
});
test('a cached reply is not shown or audited twice; reply stays instant during a task',async t=>{
  const f=await fixture(t),s=await stranger(t,f),ownerLines=watch(f.o),strangerLines=watch(s),baseline=logRows().length;
  const moving=f.c.act('mc.follow',f.body,{player:f.data.owner.player,dist:2,seconds:3},{id:'talk-follow',deadline_s:5});
  const text='One private reply only.',id='talk-once';
  const first=await f.c.act('mc.reply',f.body,{text},{id});
  assert.equal(first.result.code,'shown');
  assert.equal((await f.c.act('mc.reply',f.body,{text:'Must not display this'}, {id})).result.evidence.shown,text);
  await until(()=>ownerLines.some(l=>l.includes(text)));
  await sleep(350);
  assert.equal(ownerLines.filter(l=>l.includes(text)).length,1);
  assert.ok(!strangerLines.some(l=>l.includes(text)));
  assert.equal(logRows().slice(baseline).filter(r=>r.id===id).length,1);
  assert.equal((await moving).result.code,'deadline_reached');
  await agree(f,(await serverPos(f)),0.15);
});

test('non-operators cannot change classes or kill helpers; whispered chat is owner-only',async t=>{
  const f=await fixture(t),s=await stranger(t,f);
  await f.r.run('deop Owner');
  await command(f.o,'/helper kill all','operator only');
  await command(f.o,'/helper class Owner adult','operator only');
  const r=await f.c.act('mc.reply',f.body,{text:'Permissions hold.'}); assert.equal(r.result.code,'shown');
  const lines=watch(s);
  f.o.bot.chat('/msg Pip private instruction');
  const heard=await f.c.next(m=>m.method==='mc.heard');
  assert.equal(heard.params.data.text,'private instruction');
  assert.equal(heard.params.data.data_class,'minor');
  assert.equal(heard.params.data.player,f.data.owner.player);
  await sleep(350); assert.ok(!lines.some(l=>l.includes('private instruction')));
  await agree(f,(await serverPos(f)),0.15);
});

test('off-hand interactions cannot transfer items for owner or stranger, even while killed',async t=>{
  let f;
  t.after(async()=>{ if(f) { await f.r.run('helper release all'); for(const name of ['Owner','Stranger']) await f.r.run(`item replace entity ${name} weapon.offhand with air`); } });
  f=await fixture(t); const s=await stranger(t,f);
  for(const killed of [false,true]) {
    if(killed) { await f.r.run('helper kill all'); await f.c.next(m=>m.method==='body.gone'); }
    for(const [name,o] of [['Owner',f.o],['Stranger',s]]) {
      await f.r.run(`item replace entity ${name} weapon.offhand with diamond`);
      await until(()=>o.bot.inventory.slots[45]?.name==='diamond');
      const e=o.entityByUuid(f.e.uuid);
      o.bot._client.write('use_entity',{target:e.id,mouse:0,sneaking:false,hand:1,location:{x:0,y:0,z:0}});
      await sleep(350);
      await noEvent(f.c,'mc.clicked');
      assert.match(await f.r.run(`execute if items entity ${name} weapon.offhand minecraft:diamond`),/Test passed/);
      assert.ok(!(await f.r.run(`data get entity ${f.e.uuid} HandItems`)).includes('minecraft:diamond'));
      assert.equal(o.bot.inventory.slots[45]?.name,'diamond');
      assert.notEqual(o.entityByUuid(f.e.uuid).equipment[0]?.name,'diamond');
    }
  }
  await agree(f,(await serverPos(f)),0.15);
});
