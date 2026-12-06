import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const script=fileURLToPath(new URL('../../docs/evidence/aide-scale/fixed-fixture-measurement/reproduce.sh',import.meta.url));
// Execute the actual shell flow with command stubs, never Paper or AIDE.
for(const [label,run,audit,down,up] of [
  ['success',0,0,0,0],['benchmark failure',17,0,0,0],
  ['audit failure',0,23,0,0],['both fail',17,23,0,0],
  ['shutdown failure',0,0,31,0],['startup failure',0,0,0,41],
]) test(`measurement reproducer: ${label}`,()=>{
  const dir=mkdtempSync(join(tmpdir(),'aide-reproduce-'));const work=join(dir,'run');
  try {
    const result=spawnSync('bash',['-c',`
      function demo/jdk.sh() { printf '/stub/jdk'; }
      function demo/server.sh() {
        printf '%s %s\\n' "$1" "$CRAFTMAX_STATE" >> "$TRACE"
        case "$1" in
          env) printf ':';; up) return "$UP";; down) return "$DOWN";;
        esac
      }
      function taskset() { return "$RUN"; }
      function node() { return "$AUDIT"; }
      source "$0" "$1"
    `,script,work],{encoding:'utf8',env:{...process.env,TRACE:join(dir,'trace'),RUN:String(run),AUDIT:String(audit),DOWN:String(down),UP:String(up)}});
    assert.equal(result.status===0,!(run||audit||down||up),result.stderr);
    const trace=readFileSync(join(dir,'trace'),'utf8');
    if(down||up){
      assert.equal(existsSync(join(work,'300')),false,'never switch state before shutdown');
      assert.match(trace,/down .*100\/world/,'EXIT cleanup targets the owned server');
    } else for(const count of [100,300]) {
      assert.equal(readFileSync(join(work,String(count),'exit-status'),'utf8').trim(),String(run));
      assert.equal(readFileSync(join(work,String(count),'audit-status'),'utf8').trim(),String(audit));
      assert.equal(readFileSync(join(work,String(count),'shutdown-status'),'utf8').trim(),'0');
    }
  } finally {rmSync(dir,{recursive:true,force:true});}
});
