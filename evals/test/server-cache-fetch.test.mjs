import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';

// Exercise the real fetch function, without starting Paper or downloading jars.
// Separate bash processes model shards sharing a cold cache. The curl stand-in
// holds every download after writing its temporary file, guaranteeing overlap.
test('concurrent cold-cache fetches publish verified jars without sharing temporary files', {timeout:15000}, async()=>{
  const dir=await mkdtemp(join(tmpdir(),'craftmax-cache-fetch-'));
  const children=[];
  try {
    const source=await readFile(new URL('../../demo/server.sh',import.meta.url),'utf8');
    const fetch=source.match(/^fetch\(\) \{[\s\S]*?^\}/m)?.[0];
    assert.ok(fetch,'server.sh fetch function must remain testable');
    const payload='fixture jar bytes\n';
    const digest=createHash('sha256').update(payload).digest('hex');
    const input=join(dir,'input.jar'),target=join(dir,'cached.jar');
    await writeFile(input,payload);
    const harness=join(dir,'fetch.sh');
    await writeFile(harness,`set -euo pipefail
sha() { sha256sum "$1" | cut -d' ' -f1; }
die() { echo "$*" >&2; exit 1; }
curl() {
  cp "$INPUT" "$3"
  touch "$BARRIER/ready.$$"
  for ((i=0;i<500;i++)); do
    if [ -f "$BARRIER/release" ]; then return 0; fi
    sleep 0.01
  done
  return 1
}
${fetch}
fetch "$TARGET" unused "$DIGEST" fixture
`);
    const results=[];
    for(let i=0;i<6;i++){
      const child=spawn('bash',[harness],{env:{...process.env,INPUT:input,TARGET:target,DIGEST:digest,BARRIER:dir},stdio:['ignore','pipe','pipe']});
      children.push(child);
      results.push(new Promise((resolve,reject)=>{
        let output='';
        child.stdout.on('data',data=>output+=data);
        child.stderr.on('data',data=>output+=data);
        child.on('error',reject);
        child.on('close',(code,signal)=>resolve({code,signal,output}));
      }));
    }
    let ready=0;
    for(let i=0;i<400;i++){
      ready=(await readdir(dir)).filter(name=>name.startsWith('ready.')).length;
      if(ready===6)break;
      await delay(10);
    }
    assert.equal(ready,6,'all six downloads must overlap before publication');
    await writeFile(join(dir,'release'),'');
    for(const result of await Promise.all(results))assert.equal(result.code,0,JSON.stringify(result));
    assert.equal(await readFile(target,'utf8'),payload);
    assert.deepEqual((await readdir(dir)).filter(name=>name.includes('.part')),[]);
  } finally {
    for(const child of children)if(child.exitCode===null && child.signalCode===null)child.kill('SIGTERM');
    await rm(dir,{recursive:true,force:true});
  }
});
