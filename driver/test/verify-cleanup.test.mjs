import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanupStack} from '../../demo/verify-cleanup.mjs';
test('non-settling Deck close cannot prevent fixture shutdown or a failed result',async()=>{
 const attempted=[];const start=Date.now();
 const failures=await cleanupStack([
  {name:'Deck',run:()=>{attempted.push('Deck');return new Promise(()=>{});}},
  {name:'owner',run:()=>{attempted.push('owner');throw Error('owner close failed');}},
  {name:'RCON',run:()=>attempted.push('RCON')},
  {name:'fixture',run:()=>attempted.push('fixture')},
 ],{timeout:30});
 assert.deepEqual(attempted,['Deck','owner','RCON','fixture']);
 assert.equal(failures.length,2);assert.match(failures[0].message,/Deck cleanup timed out/);
 assert.match(failures[1].message,/owner close failed/);assert(Date.now()-start<1000);
});
test('successful cleanup clears deadline timers and returns no failures',async()=>{
 assert.deepEqual(await cleanupStack([{name:'fixture',run:()=>{}}],{timeout:30}),[]);
});
