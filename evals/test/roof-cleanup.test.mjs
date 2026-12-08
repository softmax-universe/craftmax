import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {closeRoofResources} from '../stories/product-roof.mjs';
test('roof cap failure closes real proxy listener and child exits without forced shutdown',()=>{
 const child=spawnSync(process.execPath,['--input-type=module','-e',`
 import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
 import {FaultProxy} from './driver/src/faultproxy.mjs';
 import {rotateStoryWireTrace} from './evals/stories/story-wire-trace.mjs';
 import {closeRoofResources} from './evals/stories/product-roof.mjs';
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'roof-cleanup-')),file=path.join(dir,'wire.jsonl');
 const proxy=await new FaultProxy({upstream:'ws://127.0.0.1:9'}).start();
 const rotation=rotateStoryWireTrace(file);fs.writeFileSync(file,'x'.repeat(4*1024*1024));
 let failure;try{await closeRoofResources([()=>proxy.close(),()=>rotation.close()]);}catch(e){failure=e;}
 fs.rmSync(dir,{recursive:true,force:true});
 console.log(JSON.stringify({failure:failure?.message,errors:failure?.errors?.map(e=>e.message),listening:proxy.server.address()!==null}));
 `],{cwd:new URL('../../',import.meta.url),encoding:'utf8',timeout:5000});
 assert.equal(child.error,undefined,child.stderr);assert.equal(child.status,0,child.stderr);
 const out=JSON.parse(child.stdout);assert.equal(out.listening,false);assert.match(out.errors.join(' '),/SDK cap; evidence is incomplete/);
});
test('roof finalizers all run in reverse order and preserve every failure',async()=>{
 const ran=[];
 await assert.rejects(closeRoofResources([()=>{ran.push(1);throw Error('one');},()=>{ran.push(2);throw Error('two');},()=>{ran.push(3);}]),e=>{
  assert.deepEqual(e.errors.map(e=>e.message),['two','one']);return true;
 });
 assert.deepEqual(ran,[3,2,1]);
});
