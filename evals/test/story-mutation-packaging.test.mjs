import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {copyMutantSource,claimsOff} from '../stories/claims-mutation.mjs';

test('claims mutant stages canonical placement palette and schemas with only the claim gate changed',async()=>{
  const copy=await mkdtemp(join(tmpdir(),'claims-packaging-test-'));
  try {
    await copyMutantSource(copy);
    for(const name of ['minds/core/build-palette.json','spec/v0.1/hello/params.json']) {
      assert.deepEqual(await readFile(join(copy,name)),await readFile(new URL(`../../${name}`,import.meta.url)));
    }
    const java='adapter/src/main/java/com/softmax/craftmax/adapter/paper/BlockWorld.java';
    assert.equal(await readFile(join(copy,java),'utf8'),claimsOff(await readFile(new URL(`../../${java}`,import.meta.url),'utf8')));
    for(const excluded of ['adapter/build','adapter/.gradle','minds/core/build.js'])
      await assert.rejects(access(join(copy,excluded)),{code:'ENOENT'});
  } finally {await rm(copy,{recursive:true,force:true});}
});
