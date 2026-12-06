// Opt-in real Paper proof, never synthetic RCON job execution.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { openIsolatedPaper } from './isolated-paper.mjs';
import { runSuite } from './suite.mjs';
import { scoreTask } from './score.mjs';
import { xyz } from '../../driver/conformance/blocks-fixture.mjs';
const load=async file=>JSON.parse(await readFile(new URL(file,import.meta.url))).tasks;
test('elevated mine spawn survives delayed teleport setup and restores owner physics',{
  skip:process.env.CRAFTMAX_ISOLATION_PAPER!=='1',timeout:60000,
},async t=>{
  const host=await openIsolatedPaper({capacity:1});t.after(()=>host.close());
  const f=host.slots[0],run=f.r.run.bind(f.r);let delayed=0;
  const act=host.connector.act.bind(host.connector);
  host.connector.act=(...args)=>{
    assert.equal(f.o.bot.physicsEnabled,true,'physics must be restored before every job effect');
    return act(...args);
  };
  f.r.run=async line=>{
    const result=await run(line);
    if(delayed===0&&line.startsWith(`tp ${f.p.ownerName} `)){
      delayed++;await new Promise(resolve=>setTimeout(resolve,600));
      assert.equal(f.o.bot.physicsEnabled,false,'arrangement must pin the unsupported owner');
    }
    return result;
  };
  const task=(await load('mine-tasks.json')).find(t=>t.id==='mine-column');
  const observation=await host.run(task,{slot:0});
  assert.equal(delayed,1);assert.equal(f.o.bot.physicsEnabled,true);
  assert.equal(f.initialState.pos.y,81,'the actual helper must spawn at the authored height');
  assert.ok(scoreTask(task,observation).passed);
});
test('ONE connector: concurrent bodies, foreign-claim refusal, reset/cleanup isolation',{
  skip:process.env.CRAFTMAX_ISOLATION_PAPER!=='1',timeout:180000,
},async t=>{
  const host=await openIsolatedPaper({capacity:2});t.after(()=>host.close());
  const [haul,mine,build,small,fault]=await Promise.all(['tasks.json','mine-tasks.json','build-tasks.json','small-saved-tasks.json','fault-tasks.json'].map(load));
  const tape=[],active=new Set();let peak=0;
  const act=host.connector.act.bind(host.connector);
  host.connector.act=async(op,body,args,opts)=>{
    active.add(body);peak=Math.max(peak,active.size);
    try{const response=await act(op,body,args,opts);tape.push({op,body,args,response});return response;}
    finally{active.delete(body);}
  };
  const report=await runSuite({corpus:{version:1,tasks:[haul[0],build[0],mine[0],haul[1]]},host});
  await mkdir(new URL('../out/',import.meta.url),{recursive:true});
  await writeFile(new URL('../out/isolation-progress.json',import.meta.url),JSON.stringify(report,null,2));
  assert.ok(report.passed,JSON.stringify({error:report.error,scores:report.tasks.map(t=>({id:t.id,runs:t.runs.map(r=>({score:r.score,error:r.error}))}))}));assert.equal(report.scheduling.maxActive,2);assert.equal(peak,2);
  assert.equal(new Set(host.slots.map(f=>f.o.bot.player.uuid)).size,2);
  assert.equal(new Set(host.slots.map(f=>f.body)).size,2);
  assert.equal(host.connector.closed,null);
  // Freeze the idle foreign slot, then reset/rebuild another entire slot twice.
  const foreign=host.slots[1],own=host.slots[0],p=foreign.p;
  const marker={x:p.x+7,y:78,z:7};
  await foreign.r.run(`setblock ${xyz(marker)} minecraft:gold_block`);
  await foreign.r.run(`clone ${xyz(p.min)} ${xyz(p.max)} ${xyz(p.copy)} replace force`);
  const before=await act('mc.query',foreign.body,{what:'inventory'}),idleChecks=[];
  for(const task of [build[1],mine[1],...small,...fault]){
    const observation=await host.run(task,{slot:0});assert.ok(scoreTask(task,observation).passed);
    idleChecks.push({id:task.id,observation,score:scoreTask(task,observation)});
    assert.match(await foreign.r.run(`execute if blocks ${xyz(p.min)} ${xyz(p.max)} ${xyz(p.copy)} all`),/Test passed/);
  }
  const after=await act('mc.query',foreign.body,{what:'inventory'});
  assert.deepEqual(after.result.evidence.inventory,before.result.evidence.inventory);
  const refusal=await act('mc.dig',own.body,{...marker,expectedBlock:'minecraft:gold_block'});
  assert.equal(refusal.result?.status,'rejected');assert.equal(refusal.result?.code,'not_in_claim');
  assert.match(await foreign.r.run(`execute if block ${xyz(marker)} minecraft:gold_block`),/Test passed/);
  assert.match(await foreign.r.run(`execute if blocks ${xyz(p.min)} ${xyz(p.max)} ${xyz(p.copy)} all`),/Test passed/);
  await mkdir(new URL('../out/',import.meta.url),{recursive:true});
  await writeFile(new URL('../out/isolation.json',import.meta.url),JSON.stringify({report,peakWireBodies:peak,foreignUnchanged:true,idleChecks,before,after,refusal,tape},null,2));
});
