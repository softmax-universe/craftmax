import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runPhase,PHASE_TIMEOUT_MS} from '../stories/claims-mutation.mjs';

const results=[{id:'US-NBR-01',status:'passed'}];
const summary={stories:1,passed:1,failed:0,skipped:0};
const output=(rows=results,total=summary)=>rows.map(r=>JSON.stringify(r)).concat(JSON.stringify({summary:total})).join('\n');
test('mutation phase watchdog covers a catalog, not one 180-second story',async()=>{
  const env={fixture:'isolated'};
  const result=runPhase('baseline',env,(cmd,args,opts)=>{
    assert.equal(cmd,process.execPath);
    assert.deepEqual(args,['evals/stories/run.mjs']); // never sample only the claims ID
    assert.equal(opts.env,env);
    assert.equal(opts.timeout,600000);
    assert.equal(opts.timeout,PHASE_TIMEOUT_MS);
    return {status:0,stdout:output(),stderr:''};
  });
  assert.deepEqual(result,{results,summary});
  const workflow=await readFile(new URL('../../.github/workflows/paper-soak.yml',import.meta.url),'utf8');
  const job=workflow.split('  paper-stories-and-soak:')[1].split('\n  demo:')[0];
  assert.match(job,/timeout-minutes: \$\{\{ matrix.group == 'mutation' && 35 \|\| matrix.group == 'stories' && 25 \|\| 15 \}\}/);
  assert.ok(3*PHASE_TIMEOUT_MS+5*60000<=35*60000,'reserve builds, startup and cleanup');
});
test('phase timeout preserves phase, error and partial stdout/stderr diagnostics',()=>{
  assert.throws(()=>runPhase('restored',{},()=>({status:null,error:new Error('ETIMEDOUT'),stdout:'last completed story',stderr:'child diagnostic'})),e=>{
    for(const text of ['restored','ETIMEDOUT','last completed story','child diagnostic'])assert.ok(e.message.includes(text));
    return true;
  });
});
test('phase exit and summary validation remain fail closed',()=>{
  for(const phase of ['baseline','restored'])assert.throws(()=>runPhase(phase,{},()=>({status:1,stdout:output(),stderr:''})));
  assert.throws(()=>runPhase('claims-off',{},()=>({status:0,stdout:output(),stderr:''})));
  assert.deepEqual(runPhase('claims-off',{},()=>({status:1,stdout:output(),stderr:''})),{results,summary});
  for(const stdout of [output(results,{...summary,stories:2}),output()+'\n'+JSON.stringify({summary}),'not JSON',JSON.stringify(results[0])]){
    assert.throws(()=>runPhase('baseline',{},()=>({status:0,stdout,stderr:''})));
  }
});
