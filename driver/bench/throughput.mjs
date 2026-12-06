#!/usr/bin/env node
// T-JOB-throughput. Disposable reference Paper only. RCON arranges/grades, never
// supplies job observations or mutates the world inside the measured interval.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {fixture,until} from '../conformance/fixture.mjs';
import {blockViews,inventory,xyz} from '../conformance/blocks-fixture.mjs';
import {once} from 'node:events';
import {isDeepStrictEqual} from 'node:util';
import {endpointConfig} from '../src/client.mjs';
import {FaultProxy} from '../src/faultproxy.mjs';
import {createHash} from 'node:crypto';
import {source,destination,dirt,roofPatches,pitPatches,cells,runJob,metrics,compareReports,assertDisposable,scene} from './jobs.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const argv=process.argv.slice(2),opt=(key,fallback)=>argv.includes(key)?argv[argv.indexOf(key)+1]:fallback;
const output=resolve(opt('--output','.throughput-latest.json'));
const baselinePath=resolve(opt('--baseline','docs/evidence/throughput/results.json'));
assert.ok(output!==baselinePath||argv.includes('--record'),'never overwrite the comparison baseline');
const baseline=argv.includes('--record')?null:JSON.parse(readFileSync(baselinePath,'utf8'));
assert.ok(!argv.includes('--record')||!existsSync(output),'record output already exists; preserve prior evidence');
const jobs=opt('--job','roof,pit,haul').split(','),modes=opt('--mode','required,optional').split(',');
const latencies=opt('--latency','0,50,150').split(',').map(Number);
assert.ok(jobs.every(x=>['roof','pit','haul'].includes(x))&&modes.every(x=>['required','optional'].includes(x))&&latencies.every(x=>[0,50,150].includes(x)),'invalid selection');
assertDisposable(process.env);
const config=JSON.parse(readFileSync(resolve(root,'driver/conformance/config.demo.json'),'utf8'));
const endpoint=endpointConfig(config);
assert.ok(['127.0.0.1','localhost','[::1]'].includes(new URL(endpoint.url).hostname),'loopback adapter only');
assert.ok(['127.0.0.1','localhost','::1'].includes(process.env.MC_HOST??'127.0.0.1'),'loopback fixture only');
const report={version:1,status:'running',sourceCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),
  startedAt:new Date().toISOString(),runtime:{node:process.version,platform:process.platform,arch:process.arch},
  scope:'PROVISIONAL EVIDENCE: disposable reference fixture, scripted/recorded replies only; zero model calls. Not a launch gate.',
  latency:'Added RTT: half delayed upstream, half downstream with FaultProxy; application frames only; no loss/retry.',
  timing:'First action admission through final receipt, including negotiated pacing and network; excludes setup and independent grading.',
  rows:[]};
mkdirSync(dirname(output),{recursive:true});
const save=()=>writeFileSync(output,JSON.stringify(report,null,2)+'\n');
save();
async function chest(f,p,count) {
  await f.r.run(`setblock ${xyz(p)} air`);await f.r.run(`setblock ${xyz(p)} chest`);
  const items=[];for(let i=0;count>0;i++){const n=Math.min(count,64);items.push(`{Slot:${i}b,id:"${dirt}",count:${n}}`);count-=n;}
  await f.r.run(`data merge block ${xyz(p)} {Items:[${items.join(',')}]}`);
  await blockViews(f,p,'minecraft:chest');
}
async function checkChest(f,p,count) {
  const expected=[];
  for(let i=0;i<27;i++) {
    const text=await f.r.run(`data get block ${xyz(p)} Items[{Slot:${i}b}]`);
    if(/Found no elements|No elements/.test(text))continue;
    const item=text.match(/id: "([^"]+)"/)?.[1],n=Number(text.match(/count: (\d+)/)?.[1]);
    assert.equal(item,dirt);assert.ok(n>0&&n<=64);expected.push({slot:i,item,count:n});
  }
  assert.equal(expected.reduce((n,x)=>n+x.count,0),count);
  const bot=f.o.bot,controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),10000);
  try {await Promise.all([once(bot,'forcedMove',{signal:controller.signal}),f.r.run(`tp Owner ${p.x} ${p.y} -2`)]);}
  finally {clearTimeout(timer);controller.abort();}
  const Vec=bot.entity.position.constructor;
  const win=await bot.openContainer(bot.blockAt(new Vec(p.x,p.y,p.z)));
  const actual=()=>win.containerItems().map(i=>({slot:i.slot,item:`minecraft:${i.name}`,count:i.count})).sort((a,b)=>a.slot-b.slot);
  try {await until(()=>isDeepStrictEqual(actual(),expected));} finally {await win.close();}
}
async function one(job,mode,latencyMs) {
  const cleanup=[],trace=[];let f,proxy;
  try {
    proxy=await new FaultProxy({upstream:endpoint.url,rules:['up','down'].map(direction=>({direction,action:'delay',ms:latencyMs/2,repeat:true}))}).start();
    f=await fixture({after:fn=>cleanup.push(fn)},{url:proxy.url,pace:true});
    for(const op of ['mc.fill_area','mc.clear_area'])assert.ok(f.data.capabilities.ops.includes(op),'start fixture with CRAFTMAX_FILL_AREA=true CRAFTMAX_CLEAR_AREA=true');
    await f.r.run('gamerule doMobSpawning false');await f.r.run('kill @e[type=item]');
    assert.equal((await f.c.act('mc.goto',f.body,{x:job==='roof'?6:0,y:84,z:0,r:1},{deadline_s:60})).result.status,'done');
    const stock=job==='roof'?{...source,y:83}:source;
    await chest(f,stock,job==='roof'?200:job==='haul'?640:0);
    if(job==='haul')await chest(f,destination,0);
    if(job==='roof') {
      await f.r.run('fill -7 80 -7 7 80 6 stone');
      for(const p of roofPatches().flatMap(cells))await blockViews(f,p,'minecraft:air');
    }
    if(job==='pit') {
      await f.r.run('fill 1 78 -2 5 80 2 dirt');
      for(const p of pitPatches().flatMap(cells))await blockViews(f,p,dirt);
    }
    for(const {pos,block} of scene(job))await blockViews(f,pos,block);
    const start=performance.now();
    const act=async(op,args)=>{
      const at=performance.now()-start;
      const response=await f.c.act(op,f.body,args,{deadline_s:60});
      trace.push({op,args,atMs:at,endMs:performance.now()-start,result:response.result});
      assert.equal(response.result?.status,'done',JSON.stringify({op,args,response}));
      if(op==='mc.take'||op==='mc.store')assert.equal(response.result.evidence.count,args.count,'partial transfer');
      return response.result;
    };
    const done=await runJob(job,mode,act),wallMs=performance.now()-start;
    // All grading is outside the timing window; actual block packets and RCON
    // predicates independently match wire success, as do hand/container counts.
    if(job!=='haul')for(const p of (job==='roof'?roofPatches():pitPatches()).flatMap(cells))
      await blockViews(f,p,job==='roof'?dirt:'minecraft:air');
    const finalScene=scene(job,true);
    for(const {pos,block} of finalScene)await blockViews(f,pos,block);
    await inventory(f,[]);
    await checkChest(f,stock,job==='pit'?75:0);
    if(job==='haul')await checkChest(f,destination,640);
    await until(()=>f.o.entities('item').length===0);
    assert.match(await f.r.run('execute if entity @e[type=item]'),/Test failed/);
    assert.deepEqual(f.c.violations,[]);
    return {...metrics({job,mode,latencyMs,wallMs,actions:trace.length,...done}),
      verified:true,sceneCells:finalScene.length,worldDigest:createHash('sha256').update(JSON.stringify(finalScene)).digest('hex'),
      limits:f.c.hello.limits,proxyDelayedFrames:proxy.events.length,trace};
  } catch(error) {
    report.failure={job,mode,latencyMs,message:error.message,trace};throw error;
  } finally {
    for(const fn of cleanup.reverse())await fn();
    await proxy?.close();
  }
}
try {
  for(const latency of latencies)for(const job of jobs)for(const mode of modes) {
    const row=await one(job,mode,latency);
    const paired=report.rows.find(r=>r.job===job&&r.addedRttMs===latency&&r.mode!==mode);
    if(paired)assert.equal(row.worldDigest,paired.worldDigest,'native/required padded scene differs');
    report.rows.push(row);save();
    console.log(`${job} ${mode} RTT=${latency}: ${row.units}/${row.unit}, ${row.wallMs.toFixed(1)}ms, ${row.actions} actions, ${row.trips} loaded trips, ${row.unitsPerMinute.toFixed(2)}/min`);
  }
  if(baseline) {
    report.comparison=compareReports(report.rows,baseline);
    console.log(`T-JOB-throughput: ${report.comparison.length} cases within 10% of committed baseline`);
  }
  report.status='complete';report.completedAt=new Date().toISOString();save();
  console.table(report.rows.map(({trace,limits,...row})=>row));
  console.log(`T-JOB-throughput: ${report.rows.length}/${jobs.length*modes.length*latencies.length} verified; JSON ${output}`);
} catch(error) {report.status='failed';report.failure??={message:error.message};save();console.error(error);process.exitCode=1;}
