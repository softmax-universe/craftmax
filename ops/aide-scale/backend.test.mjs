import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
const harness=process.env.AIDE_SCALE_HARNESS;
async function run(killBackend=false){
  const work=mkdtempSync(join(process.env.TMPDIR,'aide-scale-test-')),out=join(work,'result.json');
  const child=spawn(process.execPath,[new URL('./run.mjs',import.meta.url).pathname,`--harness=${resolve(harness)}`,'--populations=2','--rounds=2','--period-ms=500',`--work=${work}`,`--out=${out}`],{stdio:['ignore','pipe','pipe']});
  let output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
  const done=once(child,'exit');
  if(killBackend){
    let killed=false;
    for(let i=0;i<1000;i++){
      for(const name of readdirSync(work).filter(n=>n.startsWith('aide-scale-'))){
        const root=join(work,name),log=join(root,'state/data/general/logs/scale.log');
        // Kill in the final drain, after all four successful child exits, not during a job.
        if(existsSync(log)&&(readFileSync(log,'utf8').match(/exit code 0/g)??[]).length===4){
          process.kill(Number(readFileSync(join(root,'backend.pid'),'utf8')),'SIGKILL');killed=true;break;
        }
      }
      if(killed)break;
      if(child.exitCode!==null)throw new Error(output);
      await sleep(5);
    }
    assert.ok(killed,'test reached backend-kill boundary');
  }
  const [code]=await done;
  assert.ok(existsSync(out),output);return {code,result:JSON.parse(readFileSync(out,'utf8')),output};
}
test('real backend: 2 minds x 2 jobs, canonical sandbox, durable state and clean exits',{skip:!harness,timeout:45000},async()=>{
  const {code,result,output}=await run();assert.equal(code,0,output);assert.equal(result.status,'complete');assert.equal(result.raw.length,4);
  assert.equal(result.runs[0].verifiedZeroExits,4);assert.equal(result.runs[0].steps,24);assert.deepEqual(result.unfinished,[]);
});
test('real backend: death after successful jobs cannot produce passing evidence',{skip:!harness,timeout:45000},async()=>{
  const {code,result}=await run(true);assert.notEqual(code,0);assert.equal(result.status,'failed');assert.match(result.error,/backend exited.*SIGKILL|backend is no longer running/);assert.equal(result.runs.length,0);
});
