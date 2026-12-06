import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verify} from '../../demo/kit-selftest-verify.mjs';
const failedName='an unsupported version is refused and the adapter closes 4002';
function inputs() {
  const inventory=[{suite:'connection',check:failedName},{suite:'bodies',check:'body check'}];
  const reference={status:'pass',suites:inventory.map(c=>({name:c.suite,status:'pass',checks:[{name:c.check,status:'pass'}]}))};
  const mutant=structuredClone(reference);mutant.status='fail';
  Object.assign(mutant.suites[0],{status:'fail',wire:'{"method":"hello"}'});
  mutant.suites[0].checks[0].status='fail';
  return [reference,mutant,inventory,[0,1]];
}
test('qualification requires complete reference pass and exact single-rule mutant failure',()=>{
  const result=verify(...inputs());assert.deepEqual(result.reference,{suites:2,passed:2,failed:0,skipped:0});
  assert.deepEqual(result.mutant,{suites:2,passed:1,failed:1,skipped:0});
});
for(const [name,change] of [
  ['missing suite',a=>a[1].suites.pop()],
  ['missing check',a=>a[1].suites[1].checks=[]],
  ['skipped check',a=>a[1].suites[1].checks[0].status='skipped'],
  ['extra failing suite',a=>{a[1].suites[1].status='fail';a[1].suites[1].checks[0].status='fail';}],
  ['wrong failure',a=>{a[1].suites[0].checks[0].name='another rule';}],
  ['reference failure',a=>a[0].suites[1].checks[0].status='fail'],
  ['unexpected exit',a=>a[3]=[0,0]],
  ['no wire evidence',a=>delete a[1].suites[0].wire],
  ['empty inventory',a=>a[2]=[]],
]) test(`qualification rejects ${name}`,()=>{const a=inputs();change(a);assert.throws(()=>verify(...a));});

test('missing extracted mesh fixture is a qualification failure, not an allowed mutant difference',()=>{
  const a=inputs();
  a[2].push({suite:'border',check:'real mesh crossing'});
  for(const report of a.slice(0,2)) {
    report.status='fail';
    report.suites.push({name:'border',status:'fail',checks:[{
      name:'real mesh crossing',status:'fail',error:'mesh startup: demo/server.sh: No such file or directory',
    }]});
  }
  a[3]=[1,1];
  assert.throws(()=>verify(...a),/reference must pass and mutant must fail/);
  // Even if a launcher accidentally reports exit 0, the failed check must fail.
  a[3]=[0,1];
  assert.throws(()=>verify(...a));
});
