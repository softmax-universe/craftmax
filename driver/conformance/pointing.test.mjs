import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fixture, agree, serverPos, until, sleep, command, connector} from './fixture.mjs';
import {owner} from './fixture.mjs';
import {pointingInput} from '../src/pointing-input.mjs';

function vec(f,x,y,z) { const V=f.o.bot.entity.position.constructor; return new V(x,y,z); }
async function aim(f,x,y,z) {
  await f.o.bot.lookAt(vec(f,x,y,z),true); await sleep(150);
}
async function heard(f,text='Pip, dig here') {
  f.o.bot.chat(text);
  return (await f.c.next(m=>m.method==='mc.heard')).params.data;
}
async function select(f,a,b,response='region selected') {
  await f.r.run('item replace entity Owner weapon.mainhand with stick');
  await until(()=>f.o.bot.heldItem?.name==='stick');
  for(const [i,p] of [a,b].entries()) {
    // Move close enough to use each corner; actual block-use packets, not an adapter command.
    await f.r.run(`tp Owner ${p[0]+.5} ${p[1]+1} ${p[2]+.5}`);
    await until(()=>Math.abs(f.o.bot.entity.position.x-p[0]-.5)<.1 && Math.abs(f.o.bot.entity.position.z-p[2]-.5)<.1);
    const block=await until(()=>f.o.bot.blockAt(vec(f,...p)));
    const ack=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{f.o.bot.off('messagestr',on);reject(new Error('no selection acknowledgement'));},10000);
      const on=s=>{if(s.includes(i===0?'first corner':response)){clearTimeout(timer);f.o.bot.off('messagestr',on);resolve();}};
      f.o.bot.on('messagestr',on);
    });
    await f.o.bot.activateBlock(block,vec(f,0,1,0)); await ack;
  }
}

test('owner ray and position on chat, whisper and click agree with client and server',async t=>{
  const f=await fixture(t,{extensions:['owner_snapshot_v1']}),at=await serverPos(f);
  await f.r.run('setblock 0 79 3 dirt');
  await until(()=>f.o.blockAt(0,79,3)==='dirt');
  await aim(f,.5,79.5,3.5);
  const ray=f.o.bot.blockAtCursor(6); assert.equal(ray.name,'dirt');
  const expected={x:ray.position.x,y:ray.position.y,z:ray.position.z,block:'minecraft:dirt'};
  const data=await heard(f); assert.deepEqual(data.looking_at,expected);
  const snapshot=data.owner_snapshot; assert.equal(snapshot.version,1);
  assert.deepEqual(Object.fromEntries(['x','y','z','block'].map(k=>[k,snapshot.looking_at[k]])),expected);
  assert.ok(['up','down','north','south','east','west'].includes(snapshot.looking_at.face));
  assert.ok(snapshot.looking_at.distance>0 && snapshot.looking_at.distance<=6);
  assert.equal(snapshot.under_feet.block,'minecraft:stone');
  // Fabric's native view vector uses float trig; allow only its angle-conversion
  // residue, not a different ray. Wire snapshot equality remains exact below.
  assert.ok(Math.abs(Math.hypot(...Object.values(snapshot.look))-1)<1e-6);
  assert.ok(Math.abs(snapshot.pos.x-f.o.bot.entity.position.x)<.01);
  const before=Date.now();
  // Await the real server rotation before asking on the separate adapter socket.
  await f.r.run('tp Owner 0 78 0 0 -90');
  await until(()=>Math.abs(f.o.bot.entity.pitch-Math.PI/2)<.01);
  const queried=await f.c.act('mc.query',f.body,{what:'owner'});
  assert.equal(queried.result.code,'queried');
  assert.equal(queried.result.evidence.owner_snapshot.looking_at,null);
  assert.ok(queried.result.evidence.owner_snapshot.captured_at>=before);
  assert.deepEqual(data.owner_snapshot,snapshot);
  await aim(f,.5,79.5,3.5);
  assert.deepEqual(data.owner_pos,{x:0,y:78,z:0});
  assert.match(await f.r.run('execute if block 0 79 3 dirt'),/Test passed/);
  const places=pointingInput({method:'mc.heard',params:{data}});
  assert.deepEqual(places,{owner_pos:data.owner_pos,looking_at:expected,region:null});
  f.o.bot.chat('/msg Pip put it there');
  const whisper=await f.c.next(m=>m.method==='mc.heard'); assert.deepEqual(whisper.params.data.looking_at,expected);
  // Send a use-entity packet without Mineflayer activateEntity's automatic lookAt.
  f.o.bot._client.write('use_entity',{target:f.e.id,mouse:0,sneaking:false,hand:0,location:{x:0,y:0,z:0}});
  const click=await f.c.next(m=>m.method==='mc.clicked'); assert.deepEqual(click.params.data.looking_at,expected);
  assert.deepEqual(click.params.data.owner_pos,data.owner_pos);
  await agree(f,at,.15);
});

test('native owner gaze reaches beyond six blocks but not beyond 64, with explicit null for sky',async t=>{
  const f=await fixture(t,{extensions:['owner_snapshot_v1']});
  await aim(f,0,100,0);
  assert.equal(f.o.bot.blockAtCursor(64),null);
  {const data=await heard(f);assert.equal(data.looking_at,null);assert.equal(data.owner_snapshot.looking_at,null);}
  await f.r.run('setblock 0 79 10 dirt'); await until(()=>f.o.blockAt(0,79,10)==='dirt');
  await aim(f,.5,79.5,10.5); assert.equal(f.o.bot.blockAtCursor(6),null);
  {const data=await heard(f);
    assert.deepEqual(data.looking_at,{x:0,y:79,z:10,block:'minecraft:dirt'});
    assert.equal(data.owner_snapshot.looking_at.block,'minecraft:dirt');
    assert.ok(data.owner_snapshot.looking_at.distance>6 && data.owner_snapshot.looking_at.distance<=64);
  }
  await f.r.run('setblock 0 79 10 air');
  await f.r.run('forceload add 0 64');
  await f.r.run('setblock 0 79 70 dirt');
  assert.match(await f.r.run('execute if block 0 79 70 dirt'),/Test passed/);
  await aim(f,.5,79.5,70.5);
  {const data=await heard(f);assert.equal(data.looking_at,null);assert.equal(data.owner_snapshot.looking_at,null);}
  await f.r.run('forceload remove 0 64');
  await agree(f,await serverPos(f),.15);
});

test('stick box is normalized, clipped, not consumed by click or unaddressed chat, consumed once by instruction',async t=>{
  const f=await fixture(t),at=await serverPos(f);
  // Claim is [-8,7] in x/z. Reversed outside->inside selection crosses its east edge.
  await select(f,[9,77,2],[6,77,0]);
  const expected={min:{x:6,y:77,z:0},max:{x:7,y:77,z:2}};
  f.o.bot.chat('ordinary chat is not an instruction'); await sleep(250);
  await f.r.run('tp Owner 0 78 0'); await until(()=>f.o.bot.entity.position.x<1);
  await f.o.bot.activateEntity(f.o.entityByUuid(f.e.uuid));
  const click=await f.c.next(m=>m.method==='mc.clicked'); assert.ok(!('region' in click.params.data));
  const data=await heard(f,'Pip, clear this area'); assert.deepEqual(data.region,expected);
  assert.deepEqual(pointingInput({method:'mc.heard',params:{data}}).region,expected);
  assert.ok(!('region' in await heard(f,'Pip, again')));
  // Selection is read-only: both clicked cells (including the outside cell) remain stone.
  for(const p of [[9,77,2],[6,77,0]]) {
    assert.equal(f.o.blockAt(...p),'stone'); assert.match(await f.r.run(`execute if block ${p.join(' ')} stone`),/Test passed/);
  }
  await agree(f,at,.15);
});

test('empty and over-96 selections refuse without stale region; reconnect and claim reset selection',async t=>{
  const f=await fixture(t);
  await select(f,[0,77,0],[1,77,1]);
  // Starting another box discards the old pending box, including when replacement fails.
  await select(f,[-8,77,-8],[7,77,7],'region empty');
  assert.ok(!('region' in await heard(f)));
  await select(f,[9,77,0],[10,77,1],'region empty');
  assert.ok(!('region' in await heard(f)));
  await select(f,[0,77,0],[1,77,1]);
  f.c.close();await f.c.whenClosed();f.c=await connector();
  await f.c.next(m=>m.method==='body.appeared' && m.params.body===f.body);
  assert.ok(!('region' in await heard(f)));
  await select(f,[0,77,0],[1,77,1]);
  await f.r.run('tp Owner 0 78 0');await until(()=>f.o.bot.entity.position.x<1);
  await command(f.o,'/helper claim','claimed');
  assert.ok(!('region' in await heard(f)));
  assert.deepEqual(f.c.violations,[]);
});
test('stranger input cannot consume owner box; kill and player world changes discard it',async t=>{
  const f=await fixture(t);
  const stranger=await owner({username:'Stranger'});
  t.after(()=>stranger.quit());
  await f.r.run('gamemode creative Stranger');await f.r.run('tp Stranger 0 78 0');
  await select(f,[0,77,0],[1,77,1]);
  stranger.bot.chat('Pip, clear it');await sleep(250);
  assert.ok(!f.c.inbox.some(m=>m.method==='mc.heard'));
  const d=await heard(f);assert.deepEqual(d.region,{min:{x:0,y:77,z:0},max:{x:1,y:77,z:1}});
  await select(f,[0,77,0],[1,77,1]);
  await f.r.run('helper kill all');await f.c.next(m=>m.method==='body.gone');
  await f.r.run('helper release all');await f.c.next(m=>m.method==='body.appeared');
  assert.ok(!('region' in await heard(f)));
  await select(f,[0,77,0],[1,77,1]);
  await f.r.run('execute in minecraft:the_nether run tp Owner 0 80 0');
  await until(()=>f.o.bot.game.dimension==='the_nether');
  await f.r.run('execute in minecraft:overworld run tp Owner 0 78 0');
  await until(()=>f.o.bot.game.dimension==='overworld');
  assert.ok(!('region' in await heard(f)));
  assert.deepEqual(f.c.violations,[]);
});
