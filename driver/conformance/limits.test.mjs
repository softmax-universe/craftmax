import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixture, connector, sleep, until, agree } from './fixture.mjs';

const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG ?? new URL('./config.demo.json',import.meta.url),'utf8'));
const scanMaxBlocks=config.observation?.scan_max_blocks;

// Raw fault injection intentionally bypasses the opt-in connector pacer.
test('T-CONF-limits / T-FAULT-ratelimit: body burst changes only the accepted owner displays; refusal replays', async t => {
  const f=await fixture(t), limits=f.c.hello.limits;
  f.c.pace=false; // This test deliberately injects an over-limit raw burst.
  for(const key of ['actions_per_s_connection','actions_per_s_body','state_bytes_max','state_per_s_max']) assert.ok(Number.isInteger(limits[key]) && limits[key]>0);
  assert.ok(limits.actions_per_s_body<=1000,'reference fault fixture requires a bounded test burst');
  const seen=[]; const onMessage=text=>{if(text.includes('limit-burst-')) seen.push(text);};
  f.o.bot.on('messagestr',onMessage); t.after(()=>f.o.bot.off('messagestr',onMessage));
  const n=limits.actions_per_s_body+8;
  const responses=await Promise.all(Array.from({length:n},(_,i)=>f.c.act('mc.reply',f.body,{text:`limit-burst-${i}`},{id:`limit-burst-${i}`})));
  const accepted=responses.filter(r=>r.result.code==='shown'), refused=responses.filter(r=>r.result.code==='rate_limited');
  assert.ok(accepted.length>0); assert.ok(refused.length>0); assert.equal(accepted.length+refused.length,n);
  for(const r of refused) {assert.equal(r.result.status,'rejected');assert.ok(r.result.evidence.retry_after_ms>=1 && r.result.evidence.retry_after_ms<=1000);}
  await until(()=>seen.length===accepted.length); await sleep(150);
  assert.deepEqual(seen.map(s=>s.match(/limit-burst-\d+/)[0]).sort(),accepted.map(r=>r.result.evidence.shown).sort(),'owner client saw exactly the accepted lines, no refused side effects');
  await agree(f,f.initialState.pos);
  const original=refused[0]; await sleep(1050);
  assert.deepEqual(await f.c.act('mc.reply',f.body,{text:'must not display'},{id:original.id}),original,'a refused id never becomes runnable');
  assert.equal((await f.c.act('mc.reply',f.body,{text:'after budget reset'},{id:'after-budget-reset'})).result.code,'shown');
  t.diagnostic(`burst ${n}: accepted=${accepted.length}, rate_limited=${refused.length}, owner displays=${seen.length}`);
});

test('5,000 unobstructed non-air blocks produce a bounded mc.state below the advertised full-frame cap', async t => {
  const f=await fixture(t),p=f.initialState.pos;
  // Light blocks have empty collision shapes: all 5,000 candidates have clear eye rays.
  // This is a real Paper scene, not fabricated wire observations or an opaque cube.
  try {
  await f.r.run(`fill ${p.x-8} ${p.y-8} ${p.z-8} ${p.x+9} ${p.y+8} ${p.z+8} air`);
  const base=await f.r.run(`fill ${p.x-8} ${p.y-8} ${p.z-8} ${p.x+8} ${p.y+8} ${p.z+8} minecraft:light`);
  assert.match(base,/4913/);
  let extra=0;
  for(let y=-8;y<=8 && extra<87;y++) for(let z=-8;z<=8 && extra<87;z++) {
    assert.match(await f.r.run(`setblock ${p.x+9} ${p.y+y} ${p.z+z} minecraft:light`),/changed/i); extra++;
  }
  assert.equal(4913+extra,5000);
    f.c.inbox=[];
    const request=await f.c.act('mc.query',f.body,{what:'inventory'});
    assert.equal(request.result.code,'queried');
    // Fabric bounds observation before encoding; Paper retains byte-cap truncation.
    // Wait for light observations so an older, pre-scene state cannot satisfy this.
    const m=await f.c.next(m=>m.method==='mc.state' && m.params.body===f.body &&
      (scanMaxBlocks ? m.params.data.scan?.some(row=>row.block==='minecraft:light') : m.params.data.truncated===true));
    if(scanMaxBlocks) {
      assert.equal(m.params.data.scan.length,scanMaxBlocks,'dense clear scene fills the bounded scan');
      assert.notEqual(m.params.data.truncated,true,'bounded Fabric scan fits without encoding truncation');
    } else assert.equal(m.params.data.truncated,true);
    const bytes=Buffer.byteLength(JSON.stringify(m),'utf8');
    assert.ok(bytes<=f.c.hello.limits.state_bytes_max); assert.ok(m.params.data.scan.length<5000);
    for(const k of ['pos','hp','inventory','owner','task']) assert.ok(k in m.params.data);
    assert.deepEqual(m.params.data.inventory,[]); assert.equal(m.params.data.owner.online,true); assert.equal(m.params.data.task,null);
    assert.deepEqual(m.params.data.pos,p); assert.deepEqual(f.c.violations,[]);
    t.diagnostic(`scene=5000 unobstructed light blocks; scan=${m.params.data.scan.length} frame=${bytes} cap=${f.c.hello.limits.state_bytes_max} truncated=${m.params.data.truncated===true}`);
  } finally {
    await f.r.run(`fill ${p.x-8} ${p.y-8} ${p.z-8} ${p.x+9} ${p.y+8} ${p.z+8} air`);
    await f.r.run('fill -24 77 -24 24 77 24 stone');
  }
});

test('negotiated pacing on Paper does not hit either rate limit; emitted states respect bytes and cadence', async t => {
  const f=await fixture(t); const limits=f.c.hello.limits;
  // Negotiate a fresh paced connection, replacing the raw fixture connection.
  f.c.close(); f.c=await connector({pace:true});
  const messages=[]; const listen=event=>{const m=JSON.parse(event.data);if(m.method==='mc.state' && m.params.body===f.body) messages.push(m);};
  f.c.ws.addEventListener('message',listen); t.after(()=>f.c.ws.removeEventListener('message',listen));
  const results=await Promise.all(Array.from({length:60},(_,i)=>f.c.act('mc.reply',f.body,{text:`paced ${i}`})));
  assert.equal(results.filter(r=>r.result.code==='rate_limited').length,0);
  assert.ok(results.every(r=>r.result.code==='shown'));
  await sleep(100);
  assert.ok(messages.length>0);
  for(const m of messages) assert.ok(Buffer.byteLength(JSON.stringify(m),'utf8')<=limits.state_bytes_max);
  for(let i=limits.state_per_s_max;i<messages.length;i++) assert.ok(messages[i].params.at-messages[i-limits.state_per_s_max].params.at>=999,'no more than negotiated states in a rolling second (1ms timestamp rounding)');
  assert.deepEqual(f.c.violations,[]);
});
