// Real Paper acceptance for the bounded-area slice of #26. RCON is fixture-only.
import './survival.test.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fixture,until} from './fixture.mjs';
import {setBlock,setHand,blockViews,handViews,inventory,result,running} from './blocks-fixture.mjs';
import {executeOptional,planOptional} from '../src/optional-acts.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG ?? resolve(root,'driver/conformance/config.demo.json'),'utf8'));
const areaOps=['mc.clear_area','mc.fill_area','mc.blueprint'];
const ops=[...areaOps,'mc.collect'];
const envKeys=['CRAFTMAX_CLEAR_AREA','CRAFTMAX_FILL_AREA','CRAFTMAX_BLUEPRINT','CRAFTMAX_COLLECT'];
const box={x:4,y:78,z:0,x2:4,y2:78,z2:1};
const argsFor=op=>op==='mc.blueprint'?{x:4,y:78,z:0,shape:'floor',size:{x:1,y:1,z:2},block:'minecraft:dirt'}:op==='mc.fill_area'?{...box,block:'minecraft:dirt'}:box;
function boot(enabled) {
  const env={...process.env};envKeys.forEach((key,i)=>env[key]=String(enabled.includes(ops[i])));
  assert.ok(config.restart?.stop && config.restart?.start,'optional fixture requires explicit owned operator restart command arrays; never guesses a server');
  for(const command of [config.restart.stop,config.restart.start]) {
    const r=spawnSync(command[0],command.slice(1),{cwd:root,env,encoding:'utf8',timeout:180000});
    assert.equal(r.status,0,`Paper restart: ${r.stdout}\n${r.stderr}`);
  }
}
async function reset(f,op,args) {
  await f.r.run(`item replace entity ${f.e.uuid} weapon.mainhand with air`);
  await handViews(f,null);
  for(const p of planOptional(op,args)) await setBlock(f,p,op==='mc.clear_area'?'minecraft:dirt':'minecraft:air');
  // World restarts retain dropped items; block resets can also release drops.
  // Clear only item entities near this setup's cells, before measuring effects.
  for(const p of planOptional(op,args)) {
    const items=`@e[type=minecraft:item,x=${p.x-1},y=${p.y-1},z=${p.z-1},dx=2,dy=2,dz=2]`;
    await f.r.run(`kill ${items}`);
    await until(async()=>/Test passed/.test(await f.r.run(`execute unless entity ${items}`)));
  }
  if(op!=='mc.clear_area')await setHand(f,'minecraft:dirt',32);
}
function reader(f) {
  // These test cells are observed independently by the actual owner client and
  // exact RCON block predicates. This privileged scaffolding is not a host reader.
  return async p=>{
    if(p.x< -8||p.x>7||p.z< -8||p.z>7)throw Object.assign(new Error('foreign'),{code:'not_in_claim'});
    for(const id of ['minecraft:air','minecraft:dirt']) {
      if(/Test passed/.test(await f.r.run(`execute if block ${p.x} ${p.y} ${p.z} ${id}`))) {
        await blockViews(f,p,id);return id;
      }
    }
    throw new Error('unknown fixture block');
  };
}
async function snapshot(f) {
  const blocks=[];
  // Independent padded scene: include untouched neighbours, floor and roof.
  for(let y=77;y<=80;y++)for(let x=3;x<=5;x++)for(let z=-1;z<=2;z++){
    let found;
    for(const id of ["minecraft:air","minecraft:dirt","minecraft:stone"])
      if(/Test passed/.test(await f.r.run(`execute if block ${x} ${y} ${z} ${id}`))){found=id;break;}
    assert.ok(found,`unknown scene cell ${x},${y},${z}`);
    await blockViews(f,{x,y,z},found);blocks.push({x,y,z,block:found});
  }
  return blocks;
}
async function run(f,op,args,forceFallback=false) {
  return executeOptional(f.c,{body:f.body,capabilities:f.data.capabilities},op,args,{readBlock:reader(f),forceFallback});
}
async function verify(f,op,args,r) {
  assert.equal(r.status,'done',JSON.stringify(r));
  assert.equal(r.evidence.completed,planOptional(op,args).length);
  assert.equal(r.evidence.changed.length,r.evidence.completed);
  for(const p of planOptional(op,args))await blockViews(f,p,op==='mc.clear_area'?'minecraft:air':'minecraft:dirt');
  await inventory(f,[{item:'minecraft:dirt',count:op==='mc.clear_area'?r.evidence.completed:32-r.evidence.completed}]);
  assert.deepEqual(f.c.violations,[]);
  return r.evidence.changed;
}

test('T-CONF-optional: none, each executable operation, all; T-JOB-equivalence exact world diff', {timeout:900000},async t=>{
  // Restore the caller's configuration even after a failed subtest.
  t.after(()=>{const enabled=ops.filter((_,i)=>process.env[envKeys[i]]==='true');boot(enabled);});
  for(const enabled of [[],...ops.map(op=>[op]),ops]) {
    boot(enabled);
    await t.test(`capabilities ${enabled.join(',')||'none'}`,async t=>{
      const f=await fixture(t,{pace:false});
      assert.deepEqual(ops.filter(op=>f.data.capabilities.ops.includes(op)),enabled);
      if(enabled.length===0) {
        // Retained drops from earlier survival fixtures can overlap an air cell.
        // Prove the real placement guard, then prove reset isolates this scene.
        await reset(f,'mc.fill_area',argsFor('mc.fill_area'));
        await f.r.run('summon item 4.5 78 0.5 {Item:{id:"minecraft:dirt",count:1},NoGravity:1b,PickupDelay:32767s,Tags:["optional-reset-control"]}');
        assert.match(await f.r.run('execute if entity @e[tag=optional-reset-control]'),/Test passed/);
        result(await f.c.act('mc.place',f.body,{x:4,y:78,z:0,block:'minecraft:dirt'}),'rejected','occupied');
        await reset(f,'mc.fill_area',argsFor('mc.fill_area'));
        assert.match(await f.r.run('execute unless entity @e[tag=optional-reset-control]'),/Test passed/);
        result(await f.c.act('mc.place',f.body,{x:4,y:78,z:0,block:'minecraft:dirt'}),'done','placed');
        await blockViews(f,{x:4,y:78,z:0},'minecraft:dirt');
      }
      for(const op of areaOps) {
        const args=argsFor(op);
        if(!enabled.includes(op))result(await f.c.act(op,f.body,args),'rejected','unsupported');
        await reset(f,op,args);
        const selected=await verify(f,op,args,await run(f,op,args));
        const nativeWorld=await snapshot(f);
        await reset(f,op,args);
        const fallback=await verify(f,op,args,await run(f,op,args,true));
        assert.deepEqual(selected,fallback,`${op}: nonempty receipt diff`);
        assert.deepEqual(await snapshot(f),nativeWorld,`${op}: nonempty padded 48-cell world diff`);
      }
      // A unique block kind isolates collect from the earlier area fixtures.
      const args={block:'minecraft:oak_log',count:3};
      const positions=[{x:4,y:78,z:-1},{x:4,y:78,z:1}];
      if(!enabled.includes('mc.collect'))result(await f.c.act('mc.collect',f.body,args),'rejected','unsupported');
      const receipts=[];
      for(const forceFallback of [false,true]) {
        await f.r.run(`item replace entity ${f.e.uuid} weapon.mainhand with air`);await handViews(f,null);
        for(const p of positions)await setBlock(f,p,'minecraft:oak_log');
        const r=await executeOptional(f.c,{body:f.body,capabilities:f.data.capabilities},'mc.collect',args,{forceFallback});
        assert.equal(r.status,'done',JSON.stringify(r));assert.equal(r.evidence.completed,2);assert.match(r.note,/2 of 3/);
        for(const p of positions)await blockViews(f,p,'minecraft:air');
        await inventory(f,[{item:'minecraft:oak_log',count:2}]);receipts.push(r.evidence);
        assert.ok(!f.data.capabilities.ops.includes('mc.give'));
        const give=await executeOptional(f.c,{body:f.body,capabilities:f.data.capabilities},'mc.give',{item:'minecraft:oak_log',count:1});
        assert.equal(give.code,'unsupported');await inventory(f,[{item:'minecraft:oak_log',count:2}]);
      }
      assert.deepEqual(receipts[0],receipts[1],'collect native/fallback confirmed inventory and mutation mismatch');
      assert.deepEqual(f.c.violations,[]);
    });
  }
  // All ops remain enabled here. Each must clip per cell without exposing a foreign block.
  await t.test('claim-straddling boxes and shapes touch inside only',async t=>{
    const f=await fixture(t,{pace:false});
    result(await f.c.act('mc.goto',f.body,{x:6,y:79,z:0,r:1}),'done','arrived');
    for(const op of areaOps){
      const args=op==='mc.blueprint'?{x:7,y:78,z:0,shape:'floor',size:{x:2,y:1,z:1},block:'minecraft:dirt'}:{x:7,y:78,z:0,x2:8,y2:78,z2:0,...(op==='mc.fill_area'?{block:'minecraft:dirt'}:{})};
      await reset(f,op,args);
      const r=await run(f,op,args);assert.equal(r.status,'done',JSON.stringify(r));
      assert.equal(r.evidence.completed,1);assert.deepEqual(r.evidence.skipped,[{pos:{x:8,y:78,z:0},code:'not_in_claim'}]);
      await blockViews(f,{x:8,y:78,z:0},op==='mc.clear_area'?'minecraft:dirt':'minecraft:air');
      await blockViews(f,{x:7,y:78,z:0},op==='mc.clear_area'?'minecraft:air':'minecraft:dirt');
    }
  });
  await t.test('deadline progress, new-ID resumption, idempotent replay and stop/busy',async t=>{
    const f=await fixture(t,{pace:false});
    // Two dirt breaks take >1s together; the first commits before expiry.
    await reset(f,'mc.clear_area',box);
    const response=await f.c.act('mc.clear_area',f.body,box,{id:'area-timeout',deadline_s:1});
    const e=result(response,'timed_out','deadline');assert.equal(e.completed,1);assert.equal(e.changed.length,1);
    assert.deepEqual(await f.c.act('mc.clear_area',f.body,box,{id:'area-timeout',deadline_s:1}),response);
    const resumed=await f.c.act('mc.clear_area',f.body,box,{deadline_s:5});
    assert.equal(result(resumed,'done','area_cleared').completed,1);
    await inventory(f,[{item:'minecraft:dirt',count:2}]);
    await reset(f,'mc.clear_area',box);
    const pending=f.c.act('mc.clear_area',f.body,box,{id:'area-stop',deadline_s:10});
    await running(f,'area-stop');
    result(await f.c.act('mc.fill_area',f.body,{...box,block:'minecraft:dirt'}),'rejected','busy');
    result(await f.c.act('mc.stop',f.body),'done','stopped');
    const stopped=result(await pending,'cancelled','stopped');assert.equal(stopped.completed,0);
    for(const p of planOptional('mc.clear_area',box))await blockViews(f,p,'minecraft:dirt');
  });
  await t.test('collect claim exclusions, deadline/resume/replay and shared Stop/busy slot',async t=>{
    const f=await fixture(t,{pace:false});const args={block:'minecraft:oak_log',count:2};
    result(await f.c.act('mc.goto',f.body,{x:6,y:79,z:0,r:1}),'done','arrived');
    const inside={x:7,y:78,z:-1},outside={x:8,y:78,z:1};
    for(const forceFallback of [false,true]) {
      await f.r.run(`item replace entity ${f.e.uuid} weapon.mainhand with air`);await handViews(f,null);
      await setBlock(f,inside,'minecraft:oak_log');await setBlock(f,outside,'minecraft:oak_log');
      const r=await executeOptional(f.c,{body:f.body,capabilities:f.data.capabilities},'mc.collect',args,{forceFallback});
      assert.equal(r.code,'collected');assert.equal(r.evidence.completed,1);
      assert.deepEqual(r.evidence.skipped,[{pos:outside,code:'not_in_claim'}]);
      await blockViews(f,outside,'minecraft:oak_log');await blockViews(f,inside,'minecraft:air');
      await inventory(f,[{item:'minecraft:oak_log',count:1}]);
    }
    await setBlock(f,outside,'minecraft:air');
    await f.r.run(`item replace entity ${f.e.uuid} weapon.mainhand with air`);await handViews(f,null);
    await setBlock(f,inside,'minecraft:oak_log');await setBlock(f,{x:7,y:78,z:1},'minecraft:oak_log');
    const response=await f.c.act('mc.collect',f.body,args,{id:'collect-timeout',deadline_s:4});
    assert.equal(result(response,'timed_out','deadline').completed,1);
    assert.deepEqual(await f.c.act('mc.collect',f.body,args,{id:'collect-timeout',deadline_s:4}),response);
    assert.equal(result(await f.c.act('mc.collect',f.body,args),'done','collected').completed,1);
    await inventory(f,[{item:'minecraft:oak_log',count:2}]);
    await setBlock(f,inside,'minecraft:oak_log');
    const pending=f.c.act('mc.collect',f.body,args,{id:'collect-stop',deadline_s:10});
    // A queued pre-task state can race a query result. Require the exact active
    // task observation before fault injection, not the next arbitrary state.
    await f.c.next(m=>m.method==='mc.state' && m.params.body===f.body && m.params.data.task==='collect-stop');
    result(await f.c.act('mc.clear_area',f.body,box),'rejected','busy');
    result(await f.c.act('mc.stop',f.body),'done','stopped');
    assert.equal(result(await pending,'cancelled','stopped').completed,0);await blockViews(f,inside,'minecraft:oak_log');
    assert.deepEqual(f.c.violations,[]);
  });
  await t.test('shape dimensions/volume rejected atomically; all four named shapes run',async t=>{
    const f=await fixture(t,{pace:false});
    result(await f.c.act('mc.clear_area',f.body,{...box,x2:100}),'rejected','invalid_region');
    result(await f.c.act('mc.blueprint',f.body,{...argsFor('mc.blueprint'),size:{x:2,y:2,z:2}}),'rejected','invalid_region');
    for(const [shape,size] of [['floor',{x:1,y:1,z:2}],['wall',{x:1,y:2,z:1}],['pillar',{x:1,y:2,z:1}],['hut',{x:1,y:2,z:2}]]){
      const args={x:4,y:78,z:0,shape,size,block:'minecraft:dirt'};
      await reset(f,'mc.blueprint',args);const a=await verify(f,'mc.blueprint',args,await run(f,'mc.blueprint',args));
      await reset(f,'mc.blueprint',args);const b=await verify(f,'mc.blueprint',args,await run(f,'mc.blueprint',args,true));assert.deepEqual(a,b);
      // Do not leave a roof in the next shape's visibility path.
      for(const p of planOptional('mc.blueprint',args))await setBlock(f,p,'minecraft:air');
    }
  });
});
