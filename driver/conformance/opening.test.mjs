import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fixture, command, until, sleep, serverPos, agree, distance, restart, rcon, owner } from './fixture.mjs';
import {restoreOpening} from './opening-cleanup.mjs';

const bucket = uuid => createHash('sha256').update(uuid).digest().readUInt32BE(0) % 10000;
async function open(f, setting) {
  const result = await f.r.run(`helper open ${setting}`);
  assert.match(result, /helper: opening /); return result;
}
async function gone(f, body=f.body) {
  const m=await f.c.next(m=>m.method==='body.gone' && m.params.body===body);
  assert.equal(m.params.data.reason,'switched_off');
}
async function appeared(f, body=f.body) {
  return f.c.next(m=>m.method==='body.appeared' && m.params.body===body);
}
async function refused(f, body=f.body) {
  for(const [op,args] of [['mc.goto',{x:0,y:82,z:0}],['mc.query',{what:'inventory'}],['mc.reply',{text:'Must stay hidden'}],['mc.stop',{}]]) {
    const r=await f.c.act(op,body,args);
    assert.equal(r.result.status,'rejected'); assert.equal(r.result.code,'switched_off');
  }
}

test('opening list, none, all: persistent identity, no excluded observations or actions, permission and validation fences',async t=>{
  let f;
  t.after(async()=>{if(f) await restoreOpening(rcon);});
  f=await fixture(t);
  const id=f.o.bot.player.uuid, other='00000000-0000-0000-0000-000000000001';
  await open(f,`list ${other}`); await gone(f); await refused(f);
  const at=await serverPos(f); f.c.inbox=[];
  f.o.bot.chat('/msg Pip hidden owner text');
  await sleep(1100);
  assert.ok(!f.c.inbox.some(m=>['mc.state','mc.heard','mc.clicked'].includes(m.method) && m.params.body===f.body));
  await agree(f,at,0.15);
  await restart(f);
  await assert.rejects(f.c.next(m=>m.method==='body.appeared' && m.params.body===f.body,{timeoutMs:350}), /no matching message/);
  await refused(f);
  await open(f,'list Owner');
  const shown=await appeared(f);
  const {delegation_epoch:beforeEpoch,stop_epoch:beforeStop,presence_epoch:beforePresence,...beforeOwner}=f.data.owner;
  const {delegation_epoch:afterEpoch,stop_epoch:afterStop,presence_epoch:afterPresence,...afterOwner}=shown.params.data.owner;
  assert.deepEqual(afterOwner,beforeOwner,'restart preserves identity and effective policy');
  if(beforePresence!==undefined || afterPresence!==undefined) {
    assert.equal(typeof beforePresence,'string');assert.ok(beforePresence.length>0);
    assert.equal(typeof afterPresence,'string');assert.ok(afterPresence.length>0 && afterPresence.length<=36);
    assert.notEqual(afterPresence,beforePresence,'restart rotates owner presence authority, not identity');
  }
  // Legacy adapters may omit stop epochs; an advertised epoch must rotate.
  if(beforeStop!==undefined || afterStop!==undefined) {
    assert.equal(typeof beforeStop,'string');assert.ok(beforeStop.length>0);
    assert.equal(typeof afterStop,'string');assert.ok(afterStop.length>0 && afterStop.length<=128);
    assert.notEqual(afterStop,beforeStop,'restart rotates body stop authority, not identity');
  }
  if(beforeEpoch!==undefined || afterEpoch!==undefined) {
    assert.equal(typeof afterEpoch,'string');assert.ok(afterEpoch.length>0 && afterEpoch.length<=128);
    assert.notEqual(afterEpoch,beforeEpoch,'restart rotates delegation authority, not identity');
  }
  await until(()=>f.o.entityByUuid(f.e.uuid)); await agree(f,at,0.15);
  for(const bad of ['share -1','share 101','share potato','all extra','list','list Owner missing-player'])
    assert.match(await f.r.run(`helper open ${bad}`),/invalid opening/);
  // Owner is not an operator; a chat command cannot turn everybody off.
  await command(f.o,'/helper open none','operator only');
  assert.equal((await f.c.act('mc.query',f.body,{what:'inventory'})).result.status,'done');
  await open(f,'none'); await gone(f); await refused(f);
  await f.r.run('helper kill Pip');
  f.c.inbox=[];
  await open(f,`list ${id}`);
  await assert.rejects(f.c.next(m=>m.method==='body.appeared',{timeoutMs:250}),/no matching message/);
  assert.equal((await f.c.act('mc.stop',f.body,{})).result.code,'killed');
  await f.r.run('helper release Pip'); await appeared(f);
  await open(f,'all');
  await assert.rejects(f.c.next(m=>m.method==='body.appeared',{timeoutMs:250}),/no matching message/);
  assert.deepEqual(f.c.violations,[]);
});

test('share up/down mid-task cancels only dropped owner within one second, retains other task and survives restart',async t=>{
  let f,second;
  t.after(async()=>{
    try {if(f) await restoreOpening(rcon);}
    finally {if(second) {try {second.bot.chat('/helper dismiss');await sleep(250);} finally {second.quit();}}}
  });
  f=await fixture(t);
  second=await owner({username:'OpeningPeer'});
  await f.r.run('gamemode creative OpeningPeer'); await f.r.run('tp OpeningPeer 5 78 0');
  second.bot.chat('/helper dismiss');await sleep(300);
  await command(second,'/helper claim','claimed'); await command(second,'/helper spawn Pip','spawned');
  const peer=(await f.c.next(m=>m.method==='body.appeared' && m.params.body!==f.body)).params.body;
  const peerEntity=await until(()=>f.o.entities('allay').find(e=>e.uuid!==f.e.uuid));
  const a=bucket(f.o.bot.player.uuid), b=bucket(second.bot.player.uuid);
  assert.notEqual(Math.floor(a/100),Math.floor(b/100),'test owners must straddle an integer percentage');
  const percent=Math.floor(Math.min(a,b)/100)+1;
  const dropped=a>b?f.body:peer, retained=a>b?peer:f.body;
  await open(f,'share 0'); await gone(f); await gone(f,peer);
  await open(f,`share ${percent}`); await appeared(f,retained);
  await refused(f,dropped);
  await open(f,'share 100'); await appeared(f,dropped);
  // A fixed high waypoint gives observable movement and several seconds to shrink the cohort.
  const p1=f.c.act('mc.goto',dropped,{x:22,y:100,z:22},{id:'opening-dropped',deadline_s:30});
  const p2=f.c.act('mc.goto',retained,{x:10,y:100,z:22},{id:'opening-retained',deadline_s:30});
  for (const [body,id] of [[dropped,'opening-dropped'],[retained,'opening-retained']])
    await f.c.next(m=>m.method==='mc.state' && m.params.body===body && m.params.data.task===id);
  const before=await serverPos(f);
  await until(async()=>distance(await serverPos(f),before)>.5);
  const started=Date.now(); await open(f,`share ${percent}`);
  const r=await p1;
  assert.equal(r.result.status,'cancelled');assert.equal(r.result.code,'switched_off');
  const elapsed=Date.now()-started; assert.ok(elapsed<1000,`cancelled in ${elapsed}ms`);
  await gone(f,dropped);
  const keep=await p2; assert.equal(keep.result.status,'done',JSON.stringify(keep));assert.equal(keep.result.code,'arrived');
  assert.ok(!f.c.inbox.some(m=>m.method==='body.gone' && m.params.body===retained));
  await refused(f,dropped);
  const droppedView=dropped===f.body?f:{...f,e:peerEntity};
  const retainedView=retained===f.body?f:{...f,e:peerEntity};
  const stopped=await serverPos(droppedView);await sleep(600); await agree(droppedView,stopped,.15);
  await agree(retainedView,{x:10,y:100,z:22},1.05);
  await assert.rejects(f.c.next(m=>m.id==='opening-dropped',{timeoutMs:250}),/no matching message/);
  // Stable cohort remains identical after a real server restart. The second helper persists offline too.
  second.quit(); second=null;
  await restart(f);
  await appeared(f,retained);
  await assert.rejects(f.c.next(m=>m.method==='body.appeared' && m.params.body===dropped,{timeoutMs:350}),/no matching message/);
  await refused(f,dropped);
  await open(f,'all'); await appeared(f,dropped);
  console.log(`opening: cancellation=${elapsed}ms; retained task=arrived; restart cohort unchanged`);
  assert.deepEqual(f.c.violations,[]);
  second=await owner({username:'OpeningPeer'});
});
