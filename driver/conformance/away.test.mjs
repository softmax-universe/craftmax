// T-CONF-away: disposable Paper only. Observer stays online while the owner leaves.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {fixture,command,owner,until,sleep,connector,rcon} from './fixture.mjs';
import {joinOwner} from '../src/owner.mjs';
import {setBlock,blockViews,handViews,state,result,drainStates} from './blocks-fixture.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG??resolve(root,'driver/conformance/config.demo.json'),'utf8'));
const cell={x:4,y:78,z:0};
function boot(overrides={}) {
  assert.ok(config.restart?.stop && config.restart?.start,'away suite needs explicit owned restart commands');
  for(const cmd of [config.restart.stop,config.restart.start]) {
    const r=spawnSync(cmd[0],cmd.slice(1),{cwd:root,env:{...process.env,...overrides},encoding:'utf8',timeout:180000});
    assert.equal(r.status,0,`owned Paper restart failed: ${r.stdout}\n${r.stderr}`);
  }
}
async function setup(t,on) {
  const f=await fixture(t);
  await command(f.o,`/helper away ${on?'on':'off'}`,`away ${on?'on':'off'}`);
  const witness=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'AwayWitness'});
  t.after(()=>witness.quit());
  await f.r.run('gamemode creative AwayWitness');await f.r.run('tp AwayWitness 0 78 3');
  await until(()=>witness.entityByUuid(f.e.uuid));
  f.view={...f,o:witness};
  await f.r.run('cmprotect off');
  return f;
}
async function leave(f,on) {
  drainStates(f);f.o.quit();
  const s=await state(f,s=>s.owner.online===false);
  assert.equal(s.owner.away_work,on?'on':'off');assert.equal(s.owner.pos,undefined);
  return s;
}
async function back(f,visible=true) {
  drainStates(f);f.o=await owner();
  await state(f,s=>s.owner.online===true);if(visible)await until(()=>f.o.entityByUuid(f.e.uuid));
}
async function dig(f,id,block='minecraft:stone') {
  await setBlock(f,cell,block);drainStates(f);
  const pending=f.c.act('mc.dig',f.body,{...cell,expectedBlock:block},{id,deadline_s:30});
  await state(f,s=>s.task===id);return {pending};
}
function audits() {
  const path=process.env.CRAFTMAX_STATE?resolve(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl'):
    config.action_log.replace(/^~/,process.env.HOME);
  return readFileSync(path,'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s));
}

test('T-CONF-away: off/on, caps, owner return, offline protection and ticket release',{timeout:480000},async t=>{
  t.after(()=>boot());
  boot({CRAFTMAX_AWAY_MINUTES:'0.1',CRAFTMAX_AWAY_ACTIONS:'3'});
  await t.test('off: disconnect cancels once; no block/hand changes after observed absence; return never resumes cancelled work',async t=>{
    const f=await setup(t,false);
    assert.equal(f.data.owner.online,true);assert.equal(f.data.owner.away_work,f.initialState.owner.away_work);
    const {pending}=await dig(f,'away-off-dig');
    await leave(f,false);result(await pending,'cancelled','owner_away');
    await sleep(1000);await blockViews(f.view,cell,'minecraft:stone');await handViews(f.view,null);
    result(await f.c.act('mc.dig',f.body,{...cell,expectedBlock:'minecraft:stone'}),'rejected','owner_away');
    assert.match(await f.r.run('helper status'),/tickets=0\b/);
    await back(f);await sleep(700);await blockViews(f,cell,'minecraft:stone');await handViews(f,null);
    result(await f.c.act('mc.query',f.body,{what:'inventory'}),'done','queried');
    assert.ok(!f.c.inbox.some(m=>m.id==='away-off-dig'));
  });
  await t.test('on: three accepted actions, duplicate replay does not spend budget, fourth refused and audit preserves last success',async t=>{
    const f=await setup(t,true);await leave(f,true);
    assert.match(await f.r.run('helper status'),/tickets=1\b/);
    const baseline=audits().length;
    for(let i=1;i<=3;i++) {
      await setBlock(f.view,cell,'minecraft:dirt');
      const args={...cell,expectedBlock:'minecraft:dirt'},id=`away-budget-${i}`;
      const r=await f.c.act('mc.dig',f.body,args,{id});result(r,'done','broken');
      await blockViews(f.view,cell,'minecraft:air');await handViews(f.view,{item:'minecraft:dirt',count:i});
      assert.deepEqual(await f.c.act('mc.dig',f.body,args,{id}),r);
    }
    await setBlock(f.view,cell,'minecraft:dirt');
    result(await f.c.act('mc.dig',f.body,{...cell,expectedBlock:'minecraft:dirt'},{id:'away-budget-denied'}),'rejected','away_cap');
    await blockViews(f.view,cell,'minecraft:dirt');await handViews(f.view,{item:'minecraft:dirt',count:3});
    await until(async()=>/tickets=0\b/.test(await f.r.run('helper status')));
    const rows=audits().slice(baseline);
    const last=rows.find(r=>r.id==='away-budget-3'),denied=rows.find(r=>r.id==='away-budget-denied');
    assert.ok(last&&denied,JSON.stringify(rows));assert.ok(rows.indexOf(last)<rows.indexOf(denied));
    assert.equal(last.result.status,'done');assert.equal(last.result.code,'broken');assert.equal(denied.result.code,'away_cap');
    assert.equal(rows.filter(r=>r.id==='away-budget-3').length,1);
    await back(f);result(await f.c.act('mc.query',f.body,{what:'inventory'}),'done','queried');
    console.log('away action cap: 3 confirmed breaks, replay unchanged, action4 rejected; ordered action audit verified');
  });
  await t.test('on: time cap cancels in-flight dig and releases tickets; no late change',async t=>{
    const f=await setup(t,true);const {pending}=await dig(f,'away-time-dig');await leave(f,true);
    result(await pending,'cancelled','away_cap');
    await blockViews(f.view,cell,'minecraft:stone');await handViews(f.view,null);
    result(await f.c.act('mc.query',f.body,{what:'inventory'}),'rejected','away_cap');
    await until(async()=>/tickets=0\b/.test(await f.r.run('helper status')));
    await back(f);await blockViews(f,cell,'minecraft:stone');
  });
  await t.test('on: owner returns mid-task, same task finishes once without restart',async t=>{
    const f=await setup(t,true);const {pending}=await dig(f,'away-return-dig');await leave(f,true);
    await sleep(600);await back(f);
    result(await pending,'done','broken');await blockViews(f,cell,'minecraft:air');await handViews(f,{item:'minecraft:stone',count:1});
    assert.ok(!f.c.inbox.some(m=>m.id==='away-return-dig'));
  });
  await t.test('on: offline reply/menu are refused, foreign blocks and roam margin remain fenced; reconnect cannot reset cap',async t=>{
    const f=await setup(t,true);await leave(f,true);
    result(await f.c.act('mc.reply',f.body,{text:'Cannot display offline'}),'rejected','no_owner_online');
    result(await f.c.act('menu.open',f.body,{title:'Work',items:[{slot:0,icon:'minecraft:stone',label:'Mine',job:'mine',params:{}}]}),'rejected','no_owner_online');
    await setBlock(f.view,{x:8,y:78,z:0},'minecraft:dirt');
    result(await f.c.act('mc.dig',f.body,{x:8,y:78,z:0,expectedBlock:'minecraft:dirt'}),'rejected','not_in_claim');
    await blockViews(f.view,{x:8,y:78,z:0},'minecraft:dirt');
    result(await f.c.act('mc.goto',f.body,{x:9,y:80,z:0}),'rejected','not_in_claim');
    result(await f.c.act('mc.query',f.body,{what:'inventory'}),'done','queried');
    f.c.close();f.c=await connector();
    const shown=await f.c.next(m=>m.method==='body.appeared'&&m.params.body===f.body);
    assert.equal(shown.params.data.owner.online,false);assert.equal(shown.params.data.owner.away_work,'on');
    result(await f.c.act('mc.query',f.body,{what:'inventory'}),'rejected','away_cap');
    result(await f.c.act('mc.stop',f.body,{}),'done','stopped');await back(f);
  });
  await t.test('on: offline chest uses real owner protection attribution; denied callback cannot transfer',async t=>{
    const f=await setup(t,true);
    await setBlock(f,cell,'minecraft:chest');await f.r.run('item replace block 4 78 0 container.0 with minecraft:dirt 5');
    await leave(f,true);await f.r.run('cmprotect click-deny');
    result(await f.c.act('mc.take',f.body,{...cell,item:'minecraft:dirt',count:2}),'failed','interrupted');
    assert.match(await f.r.run('cmprotect status'),/last=click:Owner:/);
    assert.match(await f.r.run('data get block 4 78 0 Items[{Slot:0b}].count'),/5/);await handViews(f.view,null);
    result(await f.c.act('mc.take',f.body,{...cell,item:'minecraft:dirt',count:2}),'done','taken');
    assert.match(await f.r.run('data get block 4 78 0 Items[{Slot:0b}].count'),/3/);await handViews(f.view,{item:'minecraft:dirt',count:2});
    await back(f);
  });
  await t.test('on: cap expires during real protection callback, no chest/hand mutation',async t=>{
    const f=await setup(t,true);
    await setBlock(f,cell,'minecraft:chest');await f.r.run('item replace block 4 78 0 container.0 with minecraft:dirt 5');
    await leave(f,true);await sleep(5100);await f.r.run('cmprotect slow');
    result(await f.c.act('mc.take',f.body,{...cell,item:'minecraft:dirt',count:2}),'cancelled','away_cap');
    assert.match(await f.r.run('cmprotect status'),/last=click:Owner:/);
    assert.match(await f.r.run('data get block 4 78 0 Items[{Slot:0b}].count'),/: 5$/);await handViews(f.view,null);
    await back(f);
  });
  await t.test('off: releasing one helper never drops another helper ticket in the shared chunk',async t=>{
    const f=await setup(t,false),peer=f.view.o;
    await command(peer,'/helper claim','claimed');await command(peer,'/helper spawn Dot','spawned');
    const other=await f.c.next(m=>m.method==='body.appeared'&&m.params.body!==f.body);
    await leave(f,false);assert.match(await f.r.run('helper status'),/tickets=1\b/);
    result(await f.c.act('mc.query',other.params.body,{what:'inventory'}),'done','queried');
    await command(peer,'/helper dismiss','dismissed');
    await until(async()=>/tickets=0\b/.test(await f.r.run('helper status')));await back(f);
  });
  await t.test('off: real chunk unload keeps the persistent helper index; owner return reloads the same entity',async t=>{
    const f=await setup(t,false);
    await command(f.o,'/helper dismiss','dismissed');
    await f.r.run('fill 992 77 992 1008 77 1008 stone');
    await f.r.run('tp Owner 1000 78 1000');await until(()=>f.o.bot.entity.position.x>=999);
    await command(f.o,'/helper claim','claimed');await command(f.o,'/helper spawn Pip','spawned');
    const shown=await f.c.next(m=>m.method==='body.appeared'&&m.params.body!==f.body);
    f.body=shown.params.body;f.data=shown.params.data;
    assert.equal(f.data.pos.x,1002,'remote helper really spawned in the tested chunk');
    f.e=await until(()=>f.o.entities('allay').find(e=>f.o.customName(e)===f.data.name&&e.position.x>=1002&&e.position.x<1003));
    const uuid=f.e.uuid;
    await f.r.run('tp Owner 0 78 0');await until(()=>f.o.bot.entity.position.x<1);await leave(f,false);
    await until(async()=>/Test passed/.test(await f.r.run('execute unless loaded 1002 78 1000')),60000);
    // Vanilla's loaded predicate can turn false before Paper unloads entity sections.
    // Await the actual EntitiesUnloadEvent as well, not just block-ticking status.
    await until(async()=>/helpers=0\b/.test(await f.r.run('helper status')),60000);
    assert.match(await f.r.run(`data get entity ${uuid} Pos`),/No entity|No elements|not found/i);
    result(await f.c.act('mc.query',f.body,{what:'inventory'}),'rejected','owner_away');
    result(await f.c.act('mc.reply',f.body,{text:'Still offline'}),'rejected','no_owner_online');
    result(await f.c.act('mc.stop',f.body,{}),'done','stopped');
    assert.match(await f.r.run('helper kill Pip'),/helper: killed Pip/);
    result(await f.c.act('mc.query',f.body,{what:'inventory'}),'rejected','killed');
    assert.match(await f.r.run(`helper release ${f.body}`),/helper: released /);
    result(await f.c.act('mc.query',f.body,{what:'inventory'}),'rejected','owner_away');
    assert.match(await f.r.run('helper status'),/tickets=0\b/);
    await back(f,false);
    await f.r.run('tp Owner 1000 78 1000');await until(()=>f.o.entityByUuid(uuid));
    assert.equal(f.o.entityByUuid(uuid).uuid,uuid);
    result(await f.c.act('mc.query',f.body,{what:'inventory'}),'done','queried');
  });
  await t.test('persistent opt-in survives server restart, but offline recovery fails closed until owner returns',async t=>{
    const f=await setup(t,true);await leave(f,true);
    f.c.close();f.r.close();
    boot({CRAFTMAX_AWAY_MINUTES:'0.1',CRAFTMAX_AWAY_ACTIONS:'3'});
    f.r=await rcon();f.c=await connector();
    const shown=await f.c.next(m=>m.method==='body.appeared'&&m.params.body===f.body);
    assert.equal(shown.params.data.owner.away_work,'on');assert.equal(shown.params.data.owner.online,false);
    result(await f.c.act('mc.query',f.body,{what:'inventory'}),'rejected','away_cap');
    assert.match(await f.r.run('helper status'),/tickets=0\b/);
    await back(f);result(await f.c.act('mc.query',f.body,{what:'inventory'}),'done','queried');
    assert.equal(f.o.entityByUuid(f.e.uuid).uuid,f.e.uuid);
  });
});
