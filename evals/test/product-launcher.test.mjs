import test from 'node:test';
import assert from 'node:assert/strict';
import {runProductLauncher} from '../stories/product-launcher.mjs';
const run=(code,options={})=>runProductLauncher(process.execPath,['-e',code],{timeout:300,killGraceMs:100,...options});
test('launcher returns successful output and rejects failed exit',async()=>{
 assert.equal(await run('console.log("ready")'),'ready\n');
 await assert.rejects(run('process.exit(3)'),/exit 3/);
});
test('deadline escalates when launcher ignores TERM',async()=>{
 const start=Date.now();
 await assert.rejects(run('process.on("SIGTERM",()=>{});setInterval(()=>{},10)'),/deadline/);
 assert.ok(Date.now()-start<2500);
});
test('output budget terminates uncooperative producer without retaining more',async()=>{
 const start=Date.now();
 await assert.rejects(run('process.on("SIGTERM",()=>{});setInterval(()=>process.stdout.write("x".repeat(16384)),1)',{maxOutput:1024,timeout:2000}),/output budget/);
 assert.ok(Date.now()-start<2500);
});
test('abort terminates an ignored TERM and pre-abort never starts a child',async()=>{
 const ac=new AbortController(),start=Date.now();
 const pending=run('process.on("SIGTERM",()=>{});setInterval(()=>{},10)',{signal:ac.signal,timeout:2000});
 setTimeout(()=>ac.abort(Error('cancelled by test')),100);
 await assert.rejects(pending,/cancelled by test/);assert.ok(Date.now()-start<2500);
 await assert.rejects(run('process.exit(0)',{signal:AbortSignal.abort(Error('already cancelled'))}),/already cancelled/);
});
