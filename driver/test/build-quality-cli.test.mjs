import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const cli=new URL('../conformance/run.mjs',import.meta.url);
const run=args=>spawnSync(process.execPath,[cli.pathname,...args],{encoding:'utf8'});
test('build-quality is explicit-only owned Paper qualification with an honest plan',()=>{
 const r=run(['--suite','build-quality','--plan']);
 assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/PLAN ONLY.*build-quality/);
 const defaults=run(['--plan']);assert.equal(defaults.status,0,defaults.stderr);
 assert.doesNotMatch(defaults.stdout,/build-quality/);
 for(const args of [['--suite','connection'],['--proxy'],['--transport','tls'],['--config','anything.json'],['--test-name-pattern','cow']]){
  const bad=run(['--suite','build-quality',...args,'--plan']);
  assert.equal(bad.status,2);assert.match(bad.stderr,/run it alone/);
 }
});
