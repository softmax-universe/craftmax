import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SHARDS, VARIANTS, selection} from '../../demo/kit-shards.mjs';
import {SUITES} from '../kit/suites.mjs';
import {aggregateShards,verifyShard} from '../../demo/kit-selftest-verify.mjs';
const failedCheck='an unsupported version is refused and the adapter closes 4002';
function fixture() {
  const inventory=SUITES.map(s=>({suite:s,check:s==='connection'?failedCheck:s+' check'}));
  const shards={};
  for(const variant of VARIANTS) for(const group of Object.keys(SHARDS)) {
    const failed=variant!=='reference' && SHARDS[group].includes('connection');
    shards[group+'-'+variant]={manifest:{revision:'fixed',files:{payload:'hash'}},inventory,exit:failed?1:0,report:{status:failed?'fail':'pass',suites:inventory.map(c=>{
      const selected=SHARDS[group].includes(c.suite),bad=failed&&c.suite==='connection';
      return {name:c.suite,status:selected?(bad?'fail':'pass'):'skipped',checks:selected?[{name:c.check,status:bad?'fail':'pass'}]:[],...(bad?{wire:'hello'}:{})};
    })}};
  }
  return structuredClone(shards);
}
const aggregate=shards=>aggregateShards((g,v)=>{assert.ok(shards[g+'-'+v],'missing shard');return shards[g+'-'+v];});
test('fixed shard catalog exactly partitions every packaged suite for both variants',()=>{
  assert.deepEqual(Object.values(SHARDS).flat().sort(),SUITES.slice().sort());
  assert.throws(()=>selection('unknown','reference'));
  assert.throws(()=>selection('core','unknown'));
  const result=aggregate(fixture());
  assert.equal(result.reference.suites,SUITES.length);
  assert.equal(result.mutant.failed,1);
  assert.equal(result.reference.skipped,0);
});
for(const [name,change] of [
  ['missing shard',s=>delete s['tools-reference']],
  ['wrong archive',s=>s['tools-reference'].manifest.revision='other'],
  ['wrong inventory',s=>s['tools-reference'].inventory.pop()],
  ['incomplete report',s=>s['tools-reference'].report.status='incomplete'],
  ['unexpected exit',s=>s['core-version-check-disabled'].exit=0],
  ['missing check',s=>s['core-reference'].report.suites[0].checks=[]],
  ['skip',s=>s['core-reference'].report.suites[0].checks[0].status='skipped'],
  ['extra failure',s=>s['core-version-check-disabled'].report.suites[1].checks[0].status='fail'],
  ['missing wire',s=>delete s['core-version-check-disabled'].report.suites[0].wire],
  ['extra execution',s=>s['tools-reference'].report.suites[0].status='pass'],
]) test('shard aggregate rejects '+name,()=>{const s=fixture();change(s);assert.throws(()=>aggregate(s));});
test('mutant non-connection shards must pass, not just exit nonzero',()=>{
  const s=fixture()['tools-version-check-disabled'];
  verifyShard(s.report,s.inventory,0,'tools','version-check-disabled');
  assert.throws(()=>verifyShard(s.report,s.inventory,1,'tools','version-check-disabled'));
});
