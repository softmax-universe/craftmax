import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {SHARDS, VARIANTS, selection} from './kit-shards.mjs';

const failedCheck='an unsupported version is refused and the adapter closes 4002';
export function verifyShard(report, inventory, exit, group, variant) {
  const selected=selection(group,variant);
  const suites=[...new Set(inventory.map(c=>c.suite))];
  assert.deepEqual(report.suites.map(s=>s.name),suites,'full suite inventory/order');
  assert.ok(selected.every(s=>suites.includes(s)),'unknown selected suite');
  const failed=variant!=='reference' && selected.includes('connection');
  assert.equal(exit,failed?1:0,'unexpected shard exit');
  assert.equal(report.status,failed?'fail':'pass','incomplete shard');
  for(const suite of report.suites) {
    if(!selected.includes(suite.name)) {
      assert.equal(suite.status,'skipped');assert.deepEqual(suite.checks,[]);
      continue;
    }
    assert.deepEqual(suite.checks.map(c=>c.name),inventory.filter(c=>c.suite===suite.name).map(c=>c.check),'check coverage/order');
    const bad=failed && suite.name==='connection';
    assert.equal(suite.status,bad?'fail':'pass');
    for(const check of suite.checks) assert.equal(check.status,bad && check.name===failedCheck?'fail':'pass','unexpected failure/skip');
    if(bad) {
      assert.ok(suite.checks.some(c=>c.name===failedCheck && c.status==='fail'));
      assert.ok(suite.wire?.includes('hello'),'missing actual failure wire');
    }
  }
  return {status:'pass',group,variant};
}

export function aggregateShards(load) {
  let inventory,manifest;
  const reports=Object.fromEntries(VARIANTS.map(v=>[v,{status:v==='reference'?'pass':'fail',suites:[]}]));
  for(const variant of VARIANTS) for(const group of Object.keys(SHARDS)) {
    const shard=load(group,variant);
    inventory??=shard.inventory;manifest??=shard.manifest;
    assert.deepEqual(shard.inventory,inventory,'inventory differs across shards');
    assert.deepEqual(shard.manifest,manifest,'archive manifest differs across shards');
    verifyShard(shard.report,shard.inventory,shard.exit,group,variant);
    reports[variant].suites.push(...shard.report.suites.filter(s=>SHARDS[group].includes(s.name)));
  }
  const suites=[...new Set(inventory.map(c=>c.suite))];
  assert.deepEqual(Object.values(SHARDS).flat().slice().sort(),suites.slice().sort(),'shard catalog parity');
  for(const report of Object.values(reports)) report.suites.sort((a,b)=>suites.indexOf(a.name)-suites.indexOf(b.name));
  return verify(reports.reference,reports['version-check-disabled'],inventory,[0,1]);
}

export function verify(reference, mutant, inventory, exits) {
  const suites=[...new Set(inventory.map(c=>c.suite))];
  assert.ok(suites.length>0,'empty inventory');
  for(const report of [reference,mutant]) {
    assert.deepEqual(report.suites.map(s=>s.name),suites,'suite coverage/order');
    for(const suite of report.suites) {
      assert.deepEqual(suite.checks.map(c=>c.name),inventory.filter(c=>c.suite===suite.name).map(c=>c.check),'check coverage/order');
      assert.ok(suite.checks.every(c=>['pass','fail'].includes(c.status)),'skipped or unknown check');
    }
  }
  assert.deepEqual(exits,[0,1],'reference must pass and mutant must fail');
  assert.equal(reference.status,'pass');
  assert.ok(reference.suites.every(s=>s.status==='pass' && s.checks.every(c=>c.status==='pass')));
  assert.equal(mutant.status,'fail');
  assert.deepEqual(mutant.suites.filter(s=>s.status!=='pass').map(s=>s.name),['connection']);
  const failures=mutant.suites.flatMap(s=>s.checks.filter(c=>c.status==='fail').map(c=>c.name));
  assert.deepEqual(failures,['an unsupported version is refused and the adapter closes 4002']);
  assert.ok(mutant.suites.find(s=>s.name==='connection').wire?.includes('hello'),'missing actual failure wire');
  const count=r=>({suites:r.suites.length,passed:r.suites.flatMap(s=>s.checks).filter(c=>c.status==='pass').length,failed:r.suites.flatMap(s=>s.checks).filter(c=>c.status==='fail').length,skipped:0});
  return {status:'pass',reference:count(reference),mutant:count(mutant),disabledRule:'unsupported-version rejection',failedSuites:['connection'],failedChecks:failures};
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const dir=process.argv[2];
  if(process.argv[3]==='--aggregate') {
    const result=aggregateShards((group,variant)=>{
      const base=join(dir,`kit-${group}-${variant}`);
      return {
        inventory:readFileSync(join(base,'checks.jsonl'),'utf8').trim().split('\n').map(JSON.parse),
        manifest:JSON.parse(readFileSync(join(base,'MANIFEST.json'))),
        report:JSON.parse(readFileSync(join(base,variant,'report.json'))),
        exit:Number(readFileSync(join(base,variant+'.exit'),'utf8')),
      };
    });
    writeFileSync(join(dir,'qualification.json'),JSON.stringify(result,null,2)+'\n');
    console.log('T-KIT-selftest PASS '+JSON.stringify(result));
  } else {
  const report=name=>JSON.parse(readFileSync(join(dir,name,'report.json')));
  const inventory=readFileSync(join(dir,'checks.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  const group=process.argv[3]??'all',variant=process.argv[4]??'all';
  const result=group==='all' && variant==='all'
    ? verify(report('reference'),report('version-check-disabled'),inventory,['reference','version-check-disabled'].map(n=>Number(readFileSync(join(dir,n+'.exit'),'utf8'))))
    : verifyShard(report(variant),inventory,Number(readFileSync(join(dir,variant+'.exit'),'utf8')),group,variant);
  writeFileSync(join(dir,'qualification.json'),JSON.stringify(result,null,2)+'\n');
  console.log('T-KIT-selftest PASS '+JSON.stringify(result));
  }
}
