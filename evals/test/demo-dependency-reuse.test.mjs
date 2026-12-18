import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parse} from 'yaml';

const {jobs}=parse(readFileSync(new URL('../../.github/workflows/demo.yml',import.meta.url),'utf8'));
Object.assign(jobs,parse(readFileSync(new URL('../../.github/workflows/paper-soak.yml',import.meta.url),'utf8')).jobs);
const install='npm --prefix minds ci --ignore-scripts --no-audit --no-fund';

test('same-job minds dependencies are installed once before their first consumer',()=>{
  for(const [name,consumer] of [
    ['driver-unit','npm --prefix driver test'],
    ['paper-smoke','CRAFTMAX_REPLY_PAPER=1'],
    ['paper-stories-and-soak','CRAFTMAX_REPLY_PAPER=1'],
  ]) {
    const steps=jobs[name].steps;
    const installs=steps.flatMap((step,index)=>(step.run??'').includes(install)?[index]:[]);
    assert.equal(installs.length,1,`${name}: avoid destructive same-job reinstalls`);
    const cond=steps[installs[0]].if;
    assert.ok(cond===undefined||cond==="steps.filter.outputs.run == 'true'",`${name}: install for every consumer (got ${cond})`);
    assert.ok(installs[0]<=steps.findIndex(step=>(step.run??'').includes(consumer)),name);
  }
});

test('minds network-disabled installation remains an explicit correctness check',()=>{
  const run=jobs['minds-unit'].steps.map(step=>step.run??'').join('\n');
  assert.ok(run.includes(install));
  assert.match(run,/NODE_OPTIONS=.*no-network\.cjs/);
  assert.match(run,/npm --prefix minds ci --offline --ignore-scripts --no-audit --no-fund/);
  assert.match(run,/npm --prefix minds test/);
});
