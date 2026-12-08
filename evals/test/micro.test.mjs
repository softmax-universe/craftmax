import '../../minds/test-support/no-network.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import {fixtureIds,loadFixtures,runFixture,runMicroSuite,validateFixture} from '../micro/run.mjs';
const fixtures=await loadFixtures();

for (const fixture of fixtures) test(`micro ${fixture.id}: invariant and ${fixture.negative} negative control`,()=>{
  const row=runFixture(fixture);
  assert.equal(row.negativeKilled,true);
  assert.deepEqual(row.positive,fixture.invariant.expected);
  assert.notDeepEqual(row.negative,fixture.invariant.expected);
});

test('micro positive drift fails the named invariant instead of blessing a changed observation',()=>{
  for (const fixture of fixtures) {
    const f=structuredClone(fixture);f.invariant.expected={wrong:'snapshot'};
    assert.throws(()=>runFixture(f),error=>error.code==='ERR_ASSERTION' && error.message.includes(`${f.id}: ${f.invariant.description}`));
  }
});

test('micro runner rejects surviving, crashing and nondeterministic negative policies',()=>{
  const f=fixtures[0];
  assert.throws(()=>runFixture(f,{implementation:()=>structuredClone(f.invariant.expected)}),/negative policy survived/);
  assert.throws(()=>runFixture(f,{implementation:(_,broken)=>{if(broken)throw Error('crashed, not killed');return structuredClone(f.invariant.expected);}}),/crashed, not killed/);
  let n=0;
  assert.throws(()=>runFixture(f,{implementation:(_,broken)=>broken?{counter:++n}:structuredClone(f.invariant.expected)}),/nondeterministic negative/);
});

test('micro fixtures reject unknown versions, scenarios, mutations and malformed scenes',()=>{
  for(const change of [f=>f.version=2,f=>f.extra=true,f=>f.scenario='__proto__',f=>f.negative='typo',
    f=>f.invariant.description='',f=>f.scene.blocks.push(f.scene.blocks[0]),f=>f.scene.root.x=NaN]) {
    const f=structuredClone(fixtures[0]);change(f);assert.throws(()=>validateFixture(f));
  }
  const capacity=fixtures.find(f=>f.id==='capacity_fallback');
  for(const change of [f=>f.scene.chests[0].fill.count=65,f=>f.scene.stackLimits[f.scene.item]=16,
    f=>f.scene.chests[0].items.push(f.scene.chests[0].items[0])]) {
    const f=structuredClone(capacity);change(f);assert.throws(()=>validateFixture(f));
  }
  for (const fixture of fixtures) {
    const f=structuredClone(fixture);f.scene.extra=true;assert.throws(()=>validateFixture(f));
  }
});

test('micro pack membership cannot silently shrink, replace, or mismatch filenames',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'micro-fixtures-')),url=pathToFileURL(dir+'/');
  try {
    await assert.rejects(loadFixtures(url),/empty/);
    await writeFile(join(dir,fixtures[0].id+'.json'),JSON.stringify(fixtures[0]));
    await assert.rejects(loadFixtures(url),/membership/);
    const changed=structuredClone(fixtures[0]);changed.id='replacement';
    await writeFile(join(dir,fixtures[0].id+'.json'),JSON.stringify(changed));
    await assert.rejects(loadFixtures(url),/filename\/id/);
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('micro suite is deterministic, offline and below 5 seconds including cold process startup',async()=>{
  assert.deepEqual((await runMicroSuite()).map(r=>r.id),fixtureIds);
  const root=fileURLToPath(new URL('../../',import.meta.url)),started=performance.now();
  const run=()=>spawnSync(process.execPath,['--require','./minds/test-support/no-network.cjs','evals/micro/run.mjs'],
    {cwd:root,encoding:'utf8',timeout:5000,env:{...process.env,NODE_OPTIONS:'',CRAFTMAX_MODEL_BACKEND:'live',CRAFTMAX_MODEL_ADAPTER:'/must-not-import.mjs'}});
  const a=run();assert.equal(a.status,0,a.error?.message??a.stderr);
  const elapsed=performance.now()-started;assert(elapsed<5000,`micro suite took ${elapsed}ms`);
  const b=run();assert.equal(b.status,0,b.error?.message??b.stderr);assert.equal(a.stdout,b.stdout);
  const report=JSON.parse(a.stdout);assert.equal(report.fixtures,6);assert.equal(report.negativeKilled,6);
  console.log(`micro cold-process elapsedMs=${Math.round(elapsed)} fixtures=6 negatives=6`);
});
