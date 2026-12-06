import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {fixture,until,sleep,serverPos} from '../../driver/conformance/fixture.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {initialGuardMemory,guardStep} from '../../minds/core/index.js';
import {GUARD_REPORT} from '../../minds/core/guard.js';

// Partial #63: this is the guard portion, NOT T-JOB-team construction/timing.
test('passive golem guard: actual stranger walks in, one private report, no physical action',{skip:process.env.CRAFTMAX_GUARD_PAPER!=='1',timeout:60000},async t=>{
  assert.ok(['127.0.0.1','localhost','::1'].includes(process.env.MC_HOST??'127.0.0.1'),'disposable loopback only');
  assert.ok(process.env.CRAFTMAX_STATE&&isAbsolute(process.env.CRAFTMAX_STATE),'explicit absolute owned fixture state required');
  let f,cloned=false;
  t.after(async()=>{if(cloned)await f.r.run('forceload remove 100 100 115 115');});
  f=await fixture(t,{kind:'golem'});
  const guest=await joinOwner({host:process.env.MC_HOST??'127.0.0.1',port:Number(process.env.MC_PORT??25665),username:'Stranger'});
  t.after(()=>guest.quit());
  await f.r.run('gamerule doMobSpawning false');
  await f.r.run('gamemode survival Stranger');
  await f.r.run('tp Stranger 10.5 78 0.5');
  await until(()=>guest.bot.entity.position.x>10);
  // Pin actual fixture claim derivation rather than accepting owner/model geometry.
  const adapter=await readFile(new URL('../../adapter/src/main/java/com/softmax/craftmax/adapter/paper/HelperBodies.java',import.meta.url),'utf8');
  assert.match(adapter,/new RegionSelection.Point\(x-8, w.getMinHeight\(\), z-8\)/);
  assert.match(adapter,/new RegionSelection.Point\(x\+7, w.getMaxHeight\(\)-1, z\+7\)/);
  const claim={min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}};
  let memory=initialGuardMemory({body:f.body,owner:f.data.owner.player,claim,capabilities:f.data.capabilities});
  const ownerLines=[],guestLines=[],actions=[],tape=[];
  f.o.bot.on('messagestr',line=>ownerLines.push(line));guest.bot.on('messagestr',line=>guestLines.push(line));
  const outside=await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body&&m.params.data.entities.some(e=>e.kind==='minecraft:player'&&e.player!==f.data.owner.player&&e.pos.x===10));
  const guestId=outside.params.data.entities.find(e=>e.kind==='minecraft:player'&&e.player!==f.data.owner.player).player;
  const feed=async message=>{
    const event={kind:'mc.state',body:f.body,seq:message.params.seq,payload:message.params.data};
    const output=guardStep(event,memory);assert.deepEqual(output,guardStep(structuredClone(event),structuredClone(memory)));
    memory=output.memory;tape.push({event,output});
    for(const a of output.actions){
      actions.push(a);assert.equal(a.kind,'mc.reply');assert.deepEqual(a.payload,{text:GUARD_REPORT});
      const r=(await f.c.act(a.kind,a.body,a.payload,{id:a.correlation_id})).result;
      assert.equal(r.status,'done');assert.equal(r.code,'shown');assert.equal(r.evidence.shown,GUARD_REPORT);
    }
  };
  await feed(outside);assert.equal(actions.length,0);
  const before=await serverPos(f),health=guest.bot.health,inventory=f.initialState.inventory;
  await f.r.run('forceload add 100 100 115 115');
  cloned=true;
  assert.match(await f.r.run('clone -8 77 -8 7 84 7 100 77 100 replace force'),/cloned/);
  const logPath=`${process.env.CRAFTMAX_STATE}/paper/plugins/CraftmaxAdapter/actions.jsonl`;
  const logs=async()=> (await readFile(logPath,'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);
  const baseline=(await logs()).length;
  // Movement is real player input. RCON is setup/observation only, never entry.
  await guest.bot.look(Math.PI/2,0,true);guest.bot.setControlState('forward',true);
  try {await until(()=>guest.bot.entity.position.x<6.5,5000);}finally{guest.bot.clearControlStates();}
  assert.ok(guest.bot.entity.position.x<8);
  const entered=await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body&&m.params.seq>outside.params.seq&&m.params.data.entities.some(e=>e.player===guestId&&e.pos.x<8));
  await feed(entered);await until(()=>ownerLines.filter(l=>l.includes(GUARD_REPORT)).length===1);
  // Fresh real states and exact replay cannot duplicate the notice.
  for(let i=0;i<3;i++){
    const response=await f.c.act('mc.query',f.body,{what:'inventory'});assert.deepEqual(response.result.evidence.inventory,inventory);
    const s=await f.c.next(m=>m.method==='mc.state'&&m.params.body===f.body&&m.params.seq>memory.lastSeq);
    await feed(s);await feed(s);
  }
  await sleep(500);
  assert.equal(actions.length,1);assert.equal(ownerLines.filter(l=>l.includes(GUARD_REPORT)).length,1);
  assert.equal(guestLines.filter(l=>l.includes(GUARD_REPORT)).length,0,'private report leaked');
  const after=await serverPos(f);for(const axis of ['x','y','z'])assert.ok(Math.abs(after[axis]-before[axis])<.01);
  assert.equal(guest.bot.health,health);assert.equal(guest.lastError,null);assert.equal(f.o.lastError,null);
  assert.match(await f.r.run('execute if blocks -8 77 -8 7 84 7 100 77 100 all'),/Test passed/);
  const rows=(await logs()).slice(baseline),ops=rows.map(r=>r.action?.op??r.action?.method??r.op).filter(Boolean);
  // Log schema is independently inspected, not inferred from the sent actions.
  const terminals=rows.filter(r=>r.result);
  assert.equal(terminals.filter(r=>r.id===actions[0].correlation_id).length,1);
  for(const row of rows)assert.ok(!/mc\.(goto|follow|dig|place|take|store|pickup)/.test(JSON.stringify(row)),`physical action in operator log: ${JSON.stringify(row)}`);
  assert.deepEqual(f.c.violations,[]);
  // Recorded observation tape replays exactly without any model/network port.
  let replay=initialGuardMemory({body:f.body,owner:f.data.owner.player,claim,capabilities:f.data.capabilities});
  for(const row of tape){const out=guardStep(row.event,replay);assert.deepEqual(out,row.output);replay=out.memory;}
  t.diagnostic(`guard reports=1 owner_lines=1 stranger_lines=0 physical_actions=0 unchanged_claim_cells=2048 replay_steps=${tape.length} audit_rows=${rows.length} audit_ops=${ops.join(',')}`);
});
