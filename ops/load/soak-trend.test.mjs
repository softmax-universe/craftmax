import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,truncate} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {analyzeCapture,parseCapture,parseArgs,MAX_BYTES,MAX_SAMPLES,METRICS} from './soak-trend.mjs';
const options={warmupMs:0,minDurationMs:3600000,maxGapMs:3600000,minCoverage:1,
  maxSlopes:{rss:10,heapUsed:10,openFds:1,logBytes:10}};
const sample=(elapsedMs,n=100)=>({elapsedMs,rss:n,heapUsed:n,openFds:10,logBytes:n});
const capture=(samples)=>({samples});
const analyze=(samples,opts={})=>analyzeCapture(capture(samples),{...options,...opts});
const cli=fileURLToPath(new URL('./soak-trend.mjs',import.meta.url));
const args=(input)=>['--input',input,'--warmup-ms','0','--min-duration-ms','3600000',
  '--max-gap-ms','3600000','--min-coverage','1','--max-rss-per-hour','10',
  '--max-heap-per-hour','10','--max-fds-per-hour','1','--max-log-bytes-per-hour','10'];

test('flat capture passes caller thresholds only, never soak or physical clearance',()=>{
  const r=analyze([sample(0),sample(3600000),sample(7200000)]);
  assert.equal(r.status,'within-thresholds');assert.equal(r.exitCode,0);
  for(const k of METRICS){assert.equal(r.metrics[k].slopePerHour,0);assert.equal(r.metrics[k].coverage,1);}
  assert.equal(r.acceptance['T-SOAK-24h'],'not-qualified');
  assert.equal(r.acceptance.continuous24hObserved,'not-observed');
  assert.ok(r.unknowns.includes('capture-provenance-not-verified'));
});
test('growing inputs exceed explicit slopes, including FD and log bytes',()=>{
  const r=analyze([sample(0),{...sample(3600000,200),openFds:20}]);
  assert.equal(r.exitCode,1);
  for(const k of METRICS)assert.equal(r.metrics[k].status,'exceeds-threshold');
  assert.equal(r.metrics.rss.slopePerHour,100);
  const boundary=analyze([sample(0),sample(3600000,110)]);
  assert.equal(boundary.metrics.rss.status,'within-threshold');
});
test('exact slope limits tolerate floating-point roundoff but not meaningful exceedance',()=>{
  const points=Array.from({length:5},(_,i)=>({elapsedMs:i*60000,
    rss:100+i,heapUsed:80+i,openFds:10+i,logBytes:i}));
  const config={minDurationMs:240000,maxGapMs:60000,
    maxSlopes:Object.fromEntries(METRICS.map(k=>[k,60]))};
  assert.equal(analyze(points,config).exitCode,0);
  for(const k of METRICS){
    const r=analyze(points,{...config,maxSlopes:{...config.maxSlopes,[k]:60-1e-9}});
    assert.equal(r.metrics[k].status,'exceeds-threshold');assert.equal(r.exitCode,1);
  }
  // A zero limit must still detect small nonzero growth (no absolute epsilon).
  const tiny=[{...sample(0,0)},{...sample(3600000,1e-12)}];
  assert.equal(analyze(tiny,{maxSlopes:{rss:0,heapUsed:0,openFds:0,logBytes:0}}).exitCode,1);
});
test('warmup excludes initial allocation; warmup-only and short inputs are unknown',()=>{
  const points=[sample(5000,0),sample(3605000),sample(7205000)];
  const r=analyze(points,{warmupMs:3600000});
  assert.equal(r.exitCode,0);assert.equal(r.excludedWarmupCount,1);
  assert.equal(r.postWarmupDurationMs,3600000);assert.equal(r.metrics.rss.slopePerHour,0);
  for(const ms of [7200000,9000000])assert.equal(analyze(points,{warmupMs:ms}).exitCode,3);
  assert.equal(analyze([sample(0),sample(1)]).exitCode,3);
  assert.equal(analyze([]).exitCode,3);assert.equal(analyze([sample(0)]).exitCode,3);
});
test('OLS uses irregular timestamps and reports gap coverage without interpolation',()=>{
  const r=analyze([sample(0,0),sample(900000,25),sample(3600000,100)]);
  assert.ok(Math.abs(r.metrics.rss.slopePerHour-100)<1e-10);
  const gaps=analyze([sample(0),sample(900000),sample(3600000)],{maxGapMs:1000000});
  assert.equal(gaps.metrics.rss.coveredMs,900000);assert.equal(gaps.metrics.rss.coverage,.25);
  assert.equal(gaps.metrics.rss.maxObservedGapMs,2700000);assert.equal(gaps.exitCode,3);
  const delayed=analyze([sample(0),sample(1800000),sample(3600000)],{warmupMs:900000});
  assert.equal(delayed.metrics.rss.coverage,2/3);assert.equal(delayed.exitCode,3);
});
test('missing metrics and counter reset remain explicit unknowns, not zero',()=>{
  const points=[sample(0),{...sample(1800000),openFds:null},sample(3600000)];
  const r=analyze(points);
  assert.equal(r.exitCode,3);assert.equal(r.metrics.openFds.missingCount,1);
  assert.equal(r.metrics.openFds.coverage,0);assert.equal(r.metrics.rss.coverage,1);
  const absent=points.map(({logBytes,...s})=>s);
  const a=analyze(absent);assert.equal(a.metrics.logBytes.slopePerHour,null);
  assert.equal(a.metrics.logBytes.status,'unknown');
  const reset=analyze([sample(0),sample(3600000,0)]);
  assert.ok(reset.metrics.logBytes.unknowns.includes('log-counter-decreased'));
  assert.equal(reset.exitCode,3);
});
test('truncated/failed capture cannot pass, even with a day of flat timestamps',()=>{
  const points=Array.from({length:25},(_,i)=>sample(i*3600000));
  const r=analyzeCapture({samples:points,truncated:true},options);
  assert.equal(r.exitCode,3);assert.equal(r.acceptance['T-SOAK-24h'],'not-qualified');
  assert.equal(r.acceptance.continuous24hObserved,'timestamps-span-only-not-continuity-proof');
  assert.equal(analyzeCapture({samples:points,status:'failed'},options).exitCode,3);
  assert.equal(analyze(points).acceptance['T-SOAK-24h'],'not-qualified');
});
test('malformed, oversized, nonmonotonic and invalid numeric inputs refuse',()=>{
  for(const s of ['', '{"samples":[', 'null', '[]']){
    assert.throws(()=>analyzeCapture(parseCapture(s),options));
  }
  assert.throws(()=>parseCapture(' '.repeat(MAX_BYTES+1)));
  for(const samples of [[sample(1),sample(1)],[sample(2),sample(1)],
    [sample(-1)],[{...sample(0),rss:'123'}],[{...sample(0),heapUsed:Infinity}],
    [{...sample(0),logBytes:-1}],[{...sample(0),openFds:1.5}],[{elapsedMs:null}]]){
    assert.throws(()=>analyze(samples));
  }
  assert.throws(()=>analyzeCapture({samples:Array(MAX_SAMPLES+1).fill(sample(0))},options));
  assert.throws(()=>analyzeCapture({samples:[],truncated:'false'},options));
  for(const opts of [{minCoverage:0},{maxGapMs:0},{warmupMs:-1},{minDurationMs:0},
    {maxSlopes:{rss:0}},{maxSlopes:{...options.maxSlopes,rss:NaN}}])assert.throws(()=>analyze([] ,opts));
});
test('arguments require every caller threshold and reject duplicates/inherited options',()=>{
  assert.deepEqual(parseArgs(args('input.json')).options,options);
  for(const a of [[],args('x').slice(0,-2),[...args('x'),'--warmup-ms','0'],
    [...args('x'),'toString','1'],['--soak','24h'],args('x').map(s=>s==='3600000'?'Infinity':s)]){
    assert.throws(()=>parseArgs(a));
  }
});
test('CLI integration: 0 threshold-only, 1 growth, 3 unknown, 2 invalid/unreadable; no reflection',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'soak-trend-'));
  try {
    const file=join(dir,'capture.json');
    const run=()=>spawnSync(process.execPath,[cli,...args(file)],{encoding:'utf8',timeout:10000});
    for(const [body,code] of [[capture([sample(0),sample(3600000)]),0],
      [capture([sample(0),sample(3600000,200)]),1],
      [capture([sample(0),sample(1)]),3]]){
      await writeFile(file,JSON.stringify(body));const p=run();
      assert.equal(p.status,code,p.stderr);assert.equal(p.stderr,'');
      assert.equal(JSON.parse(p.stdout).exitCode,code);
      assert.equal(JSON.parse(p.stdout).acceptance['T-SOAK-24h'],'not-qualified');
    }
    for(const raw of ['{"samples":[','{"samples":[{"elapsedMs":0,"rss":"secret-fixture-token"}]}']){
      await writeFile(file,raw);const p=run();assert.equal(p.status,2);
      assert.equal(p.stdout,'');assert.doesNotMatch(p.stderr,/secret-fixture-token|capture.json|SyntaxError/);
    }
    await writeFile(file,JSON.stringify(capture([sample(1),sample(0)])));assert.equal(run().status,2);
    if(process.platform!=='win32'){
      const fifo=join(dir,'pipe');
      assert.equal(spawnSync('mkfifo',[fifo]).status,0);
      assert.equal(spawnSync(process.execPath,[cli,...args(fifo)],{encoding:'utf8',timeout:2000}).status,2);
    }
    await truncate(file,MAX_BYTES+1);assert.equal(run().status,2);
    await writeFile(file,Buffer.from([0xff,0xfe]));assert.equal(run().status,2);
    await rm(file);assert.equal(run().status,2);
    assert.equal(spawnSync(process.execPath,[cli,...args(dir)],{encoding:'utf8',timeout:10000}).status,2);
  } finally {await rm(dir,{recursive:true,force:true});}
});
