import test from 'node:test';
import assert from 'node:assert/strict';
import {access,mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setImmediate} from 'node:timers/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {launchPaper,ownPaperFixture,setupPaperFixture,until} from '../paper-lifecycle.mjs';

test('setup abort closes an owned process during a hanging chunk load', {timeout:10000}, async t=>{
 const root=await mkdtemp(join(tmpdir(),'bq-lifecycle-test-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const worldId=join(root,'world');
 await mkdir(worldId);
 await mkdir(join(root,'demo'));
 // A shell stand-in for the launcher and JVM. The launcher exits successfully
 // while its child stays alive and holds shutdown until the test releases it.
 await writeFile(join(root,'demo/server.sh'),`#!/usr/bin/env bash
(
 trap 'touch "$CRAFTMAX_STATE/stopping"; while [ ! -e "$CRAFTMAX_STATE/release" ]; do sleep .01; done; exit 0' TERM
 touch "$CRAFTMAX_STATE/launched"
 while :; do sleep .01; done
) &
while [ ! -e "$CRAFTMAX_STATE/launched" ]; do sleep .01; done
`);
 const controller=new AbortController();
 const chunkLoad=Promise.withResolvers(),chunkStarted=Promise.withResolvers();
 let quits=0;
 const f={worldId,owner:{quit(){quits++;}}};
 const close=ownPaperFixture(f);
 const setup=setupPaperFixture(async()=>{
  f.launch=launchPaper(root,{...process.env,CRAFTMAX_STATE:worldId});
  await f.launch.ready;
  chunkStarted.resolve();
  await chunkLoad.promise;
 },close,controller.signal);
 const failed=assert.rejects(setup,/setup expired/);
 try{
  await Promise.race([chunkStarted.promise,setup]);
  controller.abort(Error('setup expired'));
  await until(()=>access(join(worldId,'stopping')).then(()=>true,error=>{
   if(error.code==='ENOENT')return false;
   throw error;
  }),undefined,3000);
  const closing=close();
  assert.strictEqual(close(),closing);
  await access(worldId);
  assert.equal(quits,1);
  await writeFile(join(worldId,'release'),'');
  await failed;
  await closing;
  await assert.rejects(access(worldId),{code:'ENOENT'});
  assert.strictEqual(close(),closing);
  // Mineflayer can reject its original wait after the owner has disconnected.
  chunkLoad.reject(Error('late chunk load failure'));
  await setImmediate();
 }finally{
  controller.abort(Error('setup expired'));
  await writeFile(join(worldId,'release'),'').catch(error=>{if(error.code!=='ENOENT')throw error;});
  await close();
 }
});

test('SIGINT/SIGTERM drain detached Paper both during startup and after readiness',{timeout:20000},async t=>{
 for(const phase of ['startup','ready'])for(const signal of ['SIGINT','SIGTERM']){
  const root=await mkdtemp(join(tmpdir(),'bq-interrupt-test-')),worldId=join(root,'world');
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(worldId);await mkdir(join(root,'demo'));
  await writeFile(join(root,'demo/server.sh'),`#!/usr/bin/env bash
(
 trap 'touch "$CRAFTMAX_STOPPED"; exit 0' TERM
 touch "$CRAFTMAX_STATE/launched"
 while :; do sleep .01; done
) &
while [ ! -e "$CRAFTMAX_STATE/launched" ]; do sleep .01; done
${phase==='startup'?'while :; do sleep .01; done':''}
`);
  const module=new URL('../paper-lifecycle.mjs',import.meta.url).href;
  const child=spawn(process.execPath,['--input-type=module','-e',`
   import {launchPaper,ownPaperFixture,until} from ${JSON.stringify(module)};
   import {access} from 'node:fs/promises';
   const f={worldId:${JSON.stringify(worldId)}};
   f.close=ownPaperFixture(f);
   f.launch=launchPaper(${JSON.stringify(root)},{...process.env,CRAFTMAX_STATE:f.worldId,CRAFTMAX_STOPPED:${JSON.stringify(join(root,'stopped'))}});
   f.launch.ready.catch(()=>{});
   await until(()=>access(f.worldId+'/launched').then(()=>true,()=>false));
   ${phase==='ready'?'await f.launch.ready;':''}
   process.send('ready');setInterval(()=>{},1000);
  `],{stdio:['ignore','ignore','inherit','ipc']});
  t.after(()=>{if(child.exitCode===null)child.kill('SIGKILL');});
  await once(child,'message');
  const exited=once(child,'exit');child.kill(signal);
  const [code,exitSignal]=await exited;
  assert.equal(code,signal==='SIGINT'?130:143);assert.equal(exitSignal,null);
  await access(join(root,'stopped'));
  await assert.rejects(access(worldId),{code:'ENOENT'});
 }
});

test('failed shutdown retains private state and repeated close shares the failure',async t=>{
 const worldId=await mkdtemp(join(tmpdir(),'bq-lifecycle-test-'));
 t.after(()=>rm(worldId,{recursive:true,force:true}));
 let attempts=0;
 const close=ownPaperFixture({worldId,launch:{pid:1}},async()=>{
  attempts++;
  throw Error('shutdown unconfirmed');
 });
 const closing=close();
 assert.strictEqual(close(),closing);
 await assert.rejects(closing,/shutdown unconfirmed/);
 await access(worldId);
 assert.equal(attempts,1);
});
