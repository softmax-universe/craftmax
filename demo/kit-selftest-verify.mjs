import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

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
  const report=name=>JSON.parse(readFileSync(join(dir,name,'report.json')));
  const inventory=readFileSync(join(dir,'checks.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  const result=verify(report('reference'),report('version-check-disabled'),inventory,['reference','version-check-disabled'].map(n=>Number(readFileSync(join(dir,n+'.exit'),'utf8'))));
  writeFileSync(join(dir,'qualification.json'),JSON.stringify(result,null,2)+'\n');
  console.log('T-KIT-selftest PASS '+JSON.stringify(result));
}
