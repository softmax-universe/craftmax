import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const runner=new URL('../jobs/run.mjs',import.meta.url).href;
// Execute the actual CLI module; intercept only its child-process boundary.
// These are dispatch unit checks, not Paper evidence.
for(const [only,file,small,haul] of [
  ['owner-team','owner-team-paper.test.mjs',null,null],
  ['golem','golem-paper.test.mjs',null,null],
  ['basement-owner','basement-owner-paper.test.mjs',null,null],
  ['basement','basement-paper.test.mjs',null,null],
  ['walk-haul','walk-haul-paper.test.mjs',null,null],
  ['walk-mine','walk-mine-paper.test.mjs',null,null],
  ['guard','guard-paper.test.mjs',null,null],
  ['team','team-paper.test.mjs',null,null],
  ['memory','memory.test.js',null,null],
  ['haul','haul.test.mjs',null,'haul'],
  ['conservation','haul.test.mjs',null,'conservation'],
  ['follow','small-jobs.paper.mjs','follow',null],
  ['collect','small-jobs.paper.mjs','collect',null],
  ['small-jobs','small-jobs.paper.mjs',null,null],
]) test(`saved-job CLI preserves --only ${only} dispatch and clears stale selectors`,()=>{
  const script=`import cp from 'node:child_process';
    import {syncBuiltinESMExports} from 'node:module';
    cp.spawnSync=(exe,args,options)=>{console.log(JSON.stringify({args,small:options.env.CRAFTMAX_SMALL_JOB??null,haul:options.env.CRAFTMAX_HAUL_ONLY??null,guard:options.env.CRAFTMAX_GUARD_PAPER??null,team:options.env.CRAFTMAX_TEAM_PAPER??null,walk:options.env.CRAFTMAX_WALK_MINE_PAPER??null,walkHaul:options.env.CRAFTMAX_WALK_HAUL_PAPER??null,golem:options.env.CRAFTMAX_GOLEM_PAPER??null,mesh:options.env.CRAFTMAX_BASEMENT_MESH_PAPER??null,basement:options.env.CRAFTMAX_BASEMENT_PAPER??null,owner:options.env.CRAFTMAX_BASEMENT_OWNER_PAPER??null,ownerTeam:options.env.CRAFTMAX_OWNER_TEAM_PAPER??null,timeout:options.timeout}));return {status:7};};
    syncBuiltinESMExports();process.argv=['node','run.mjs','--only',${JSON.stringify(only)}];
    await import(${JSON.stringify(runner)});`;
  const result=spawnSync(process.execPath,['--input-type=module','-e',script],{
    encoding:'utf8',env:{...process.env,CRAFTMAX_OWNER_TEAM_PAPER:'stale',CRAFTMAX_SMALL_JOB:'stale',CRAFTMAX_HAUL_ONLY:'stale',CRAFTMAX_GUARD_PAPER:'stale',CRAFTMAX_TEAM_PAPER:'stale',CRAFTMAX_WALK_MINE_PAPER:'stale',CRAFTMAX_WALK_HAUL_PAPER:'stale',CRAFTMAX_GOLEM_PAPER:'stale',CRAFTMAX_BASEMENT_MESH_PAPER:'stale',CRAFTMAX_BASEMENT_PAPER:'stale',CRAFTMAX_BASEMENT_OWNER_PAPER:'stale'},timeout:10000,
  });
  assert.equal(result.status,7,result.stderr);
  const dispatched=JSON.parse(result.stdout);
  assert.deepEqual(dispatched.args.slice(0,2),['--test','--test-concurrency=1']);
  assert.ok(dispatched.args[2].endsWith(file));
  assert.equal(dispatched.small,small);assert.equal(dispatched.haul,haul);
  assert.equal(dispatched.guard,['guard','team'].includes(only)?'1':null);
  if(only==='team')assert.ok(dispatched.args[3].endsWith('guard-paper.test.mjs'));
  assert.equal(dispatched.team,only==='team'?'1':null);
  assert.equal(dispatched.walk,only==='walk-mine'?'1':null);
  assert.equal(dispatched.walkHaul,only==='walk-haul'?'1':null);
  assert.equal(dispatched.golem,only==='golem'?'1':null);assert.equal(dispatched.mesh,only==='golem'?'1':null);
  assert.equal(dispatched.basement,only==='basement'?'1':null);assert.equal(dispatched.owner,only==='basement-owner'?'1':null);
  if(only==='golem')assert.ok(dispatched.args[3].endsWith('basement-mesh-paper.test.mjs'));
  assert.equal(dispatched.ownerTeam,only==='owner-team'?'1':null);
  assert.equal(dispatched.timeout,1200000);
});
test('unimplemented give and unknown selectors fail closed',()=>{
  for(const only of ['give','unknown']) {
    const result=spawnSync(process.execPath,[new URL('../jobs/run.mjs',import.meta.url).pathname,'--only',only],{encoding:'utf8',timeout:10000});
    assert.equal(result.status,2);assert.equal(result.stdout,'');
    assert.match(result.stderr,only==='give'?/pending owner-transfer primitive #180/:/Usage:/);
  }
});
