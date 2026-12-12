import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixture, agree, serverPos, sleep, distance, until, restart } from './fixture.mjs';

const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG ?? new URL('./config.demo.json',import.meta.url),'utf8'));
async function control(f,op,name) {
  const template=config.fixtures?.[op]?.command ?? `helper ${op} {name}`;
  return f.r.run(template.replaceAll('{name}',name));
}

for(const scope of ['Pip','all']) test(`kill ${scope} cancels mid-flight exactly once, latches actions off, then releases`,async t=>{
  // Register before fixture cleanup so a failed assertion never leaves kill-all latched.
  let f;
  t.after(async()=>{if(f) await control(f,'release','all');});
  f=await fixture(t);
  const initial=await serverPos(f),id=`kill-${scope}-moving`;
  const pending=f.c.act('mc.goto',f.body,{x:22,y:100,z:22},{id,deadline_s:15});
  // Do not kill a task that never started: RCON and owner must both witness movement.
  await until(async()=>distance(await serverPos(f),initial)>0.5);
  await until(()=>distance(f.o.entityByUuid(f.e.uuid).position,initial)>0.5);
  const started=Date.now();
  await control(f,'kill',scope);
  const result=await pending;
  assert.equal(result.result.status,'cancelled'); assert.equal(result.result.code,'killed');
  assert.ok(Date.now()-started<1000,'kill must cancel within one second');
  const gone=await f.c.next(m=>m.method==='body.gone' && m.params.body===f.body);
  assert.equal(gone.params.data.reason,'killed');
  const at=await serverPos(f);
  await sleep(600); await agree(f,at,0.15);
  await assert.rejects(f.c.next(m=>m.id===id,{timeoutMs:250}),/no matching message/);
  for(const [op,args] of [['mc.goto',{x:0,y:80,z:0}],['mc.reply',{text:'Must not be shown while killed'}],['mc.stop',{}]]) {
    const r=await f.c.act(op,f.body,args);
    assert.equal(r.result.status,'rejected'); assert.equal(r.result.code,'killed');
  }
  await agree(f,at,0.15);
  await control(f,'release',scope);
  const released=await f.c.next(m=>m.method==='body.appeared' && m.params.body===f.body);
  assert.equal(released.params.data.name,f.data.name);
  assert.deepEqual(released.params.data.owner,f.data.owner);
  // Same physical entity is still visible; release is not a new helper identity.
  assert.equal(f.o.entityByUuid(f.e.uuid).uuid,f.e.uuid);
  const r=await f.c.act('mc.goto',f.body,{x:0,y:82,z:0,r:1},{id:`kill-${scope}-released`});
  assert.equal(r.result.status,'done'); assert.equal(r.result.code,'arrived');
  await agree(f,{x:0,y:82,z:0},1.05);
  assert.deepEqual(f.c.violations,[]);
});
test('global and per-helper latches and data class survive restart without phantom appearance',async t=>{
  let f;
  t.after(async()=>{ if(f) { await control(f,'release','all'); await control(f,'release','Pip'); await f.r.run('helper class Owner minor'); } });
  f=await fixture(t);
  await f.r.run('helper class Owner adult');
  await control(f,'kill','Pip');
  await f.c.next(m=>m.method==='body.gone');
  await control(f,'kill','all');
  const at=await serverPos(f),player=f.data.owner.player;
  await restart(f);
  await assert.rejects(f.c.next(m=>m.method==='body.appeared' && m.params.body===f.body,{timeoutMs:400}),/no matching message/);
  let r=await f.c.act('mc.goto',f.body,{x:0,y:82,z:0}); assert.equal(r.result.code,'killed');
  await control(f,'release','all');
  // Releasing the global latch cannot clear an independent individual latch.
  r=await f.c.act('mc.reply',f.body,{text:'Still killed.'}); assert.equal(r.result.code,'killed');
  await assert.rejects(f.c.next(m=>m.method==='body.appeared' && m.params.body===f.body,{timeoutMs:300}),/no matching message/);
  await control(f,'release','Pip');
  const appeared=await f.c.next(m=>m.method==='body.appeared' && m.params.body===f.body);
  const {delegates,delegation_epoch,stop_epoch,presence_epoch,...owner}=appeared.params.data.owner;
  if(f.data.owner.presence_epoch!==undefined){
    assert.equal(typeof presence_epoch,'string');assert.ok(presence_epoch.length>0 && presence_epoch.length<=36);
    assert.notEqual(presence_epoch,f.data.owner.presence_epoch,'new body incarnation fences old presence custody');
  }
  if(f.data.owner.stop_epoch!==undefined){
    assert.equal(typeof stop_epoch,'string');
    assert.notEqual(stop_epoch,f.data.owner.stop_epoch,'new body incarnation fences old owner Stop custody');
  }
  assert.deepEqual(owner,{player,data_class:'adult',online:true,away_work:f.data.owner.away_work});
  assert.deepEqual(delegates,[]);
  assert.equal(typeof delegation_epoch,'string');
  assert.notEqual(delegation_epoch,f.data.owner.delegation_epoch,'restart fences old delegation epochs');
  await until(()=>f.o.entityByUuid(f.e.uuid));
  await agree(f,at,0.15);
  assert.deepEqual(f.c.violations,[]);
});
