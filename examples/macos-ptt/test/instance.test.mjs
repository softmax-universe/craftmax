import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile,readdir,rm,mkdir,writeFile,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const moduleURL=new URL('../instance.mjs',import.meta.url).href;
const launchPath=fileURLToPath(new URL('../launch.sh',import.meta.url));
const worker=`
import {acquireInstance} from ${JSON.stringify(moduleURL)};
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {appendFileSync} from 'node:fs';
const log=(event)=>appendFileSync(process.env.EVENTS,JSON.stringify({event,pid:process.pid})+'\\n');
let native,stopping=false,boot;
async function stop() {
  if(stopping)return;stopping=true;
  await boot;
  if(native){native.stdin.end();await once(native,'exit');}
  log('stopped');
  if(process.env.LATE_EXIT){instance.release();await new Promise(ok=>setTimeout(ok,500));instance.release();}
  process.exit(0);
}
process.on('SIGTERM',()=>void stop());
if(process.env.BARRIER){process.send({barrier:true});await once(process,'message');}
const instance=await acquireInstance({lockPath:process.env.LOCK,timeoutMs:Number(process.env.TIMEOUT || 8000),
  nativeExecutable:process.env.RESOURCE_COMMAND,
  onTakeover:process.env.IGNORE_STOP?()=>{}:()=>void stop()});
log('acquired');
if(process.env.NO_NATIVE)boot=Promise.resolve();
else {
  native=spawn(process.execPath,['-e',\`
    const {appendFileSync}=require('node:fs');
    if(process.env.RESOURCE_COMMAND)process.title=process.env.RESOURCE_COMMAND;
    const log=event=>appendFileSync(process.env.EVENTS,JSON.stringify({event,pid:process.pid})+'\\\\n');
    log('native-start');process.send('ready');process.stdin.resume();
    process.stdin.once('end',()=>setTimeout(()=>{log('native-stop');process.exit(0);},Number(process.env.EOF_DELAY || 80)));
  \`],{stdio:['pipe','ignore','inherit','ipc']});
  boot=once(native,'message');await boot;
}
process.send({ready:true,nativePid:native?.pid});
process.on('message',message=>{if(message==='stop')void stop();if(message==='fatal')process.exit(2);});
`;
async function sandbox(t) {
  const dir=await mkdtemp(join(tmpdir(),'cptt-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return {dir,lock:join(dir,'craftmax-ptt.pid'),events:join(dir,'events')};
}
function start(t,box,extra={}) {
  const child=spawn(process.execPath,['--input-type=module','-e',worker],{
    env:{...process.env,LOCK:box.lock,EVENTS:box.events,...extra},stdio:['ignore','pipe','pipe','ipc']});
  child.errors='';child.stderr.on('data',chunk=>{child.errors+=chunk;});
  child.done=new Promise(ok=>child.once('exit',(code,signal)=>ok({code,signal})));
  child.barrier=new Promise(ok=>child.on('message',message=>{if(message.barrier)ok();}));
  child.ready=new Promise((ok,fail)=>{
    child.on('message',message=>{if(message.ready)ok(message);});
    child.once('exit',code=>fail(Error(`worker exited ${code}: ${child.errors}`)));
  });
  // A contender can be superseded before readiness; avoid unhandled rejections.
  child.ready.catch(()=>{});
  t.after(async()=>{
    if(child.exitCode===null && child.signalCode===null){child.kill('SIGKILL');await child.done;}
  });
  return child;
}
async function until(fn,ms=12000) {
  const end=Date.now()+ms;
  while(Date.now()<end){const result=await fn();if(result)return result;await delay(20);}
  throw Error('timed out');
}
async function records(box) {
  try {return (await readFile(box.events,'utf8')).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));}
  catch(error){if(error.code==='ENOENT')return [];throw error;}
}
async function stop(child) {
  if(child.exitCode===null && child.signalCode===null)child.send('stop');
  return child.done;
}
function assertSerial(events) {
  let active=0,starts=0;
  for(const {event} of events) {
    if(event==='native-start'){active++;starts++;assert.equal(active,1,'two native drivers were active');}
    if(event==='native-stop'){active--;assert.equal(active,0,'native cleanup must precede replacement');}
  }
  assert.equal(active,0);return starts;
}

test('takeover waits for the real native child to exit; old EXIT cannot erase successor',async t=>{
  const box=await sandbox(t),first=start(t,box,{LATE_EXIT:'1'});await first.ready;
  const second=start(t,box);await second.ready;
  assert.equal((await first.done).code,0,first.errors);
  const names=await readdir(box.lock);assert.equal(names.length,1);
  const owner=JSON.parse(await readFile(join(box.lock,names[0]),'utf8'));
  assert.equal(owner.pid,second.pid);
  assert.equal((await stop(second)).code,0,second.errors);
  assert.equal(assertSerial(await records(box)),2);
  await assert.rejects(readdir(box.lock),{code:'ENOENT'});
});

test('simultaneous contenders serialize real native processes and leave one owner',async t=>{
  const box=await sandbox(t),workers=Array.from({length:6},()=>start(t,box,{BARRIER:'1'}));
  // Let every worker install its IPC listener before opening the barrier.
  await Promise.all(workers.map(child=>child.barrier));for(const child of workers)child.send('go');
  const survivor=await until(async()=>{
    const live=workers.filter(child=>child.exitCode===null && child.signalCode===null);
    return live.length===1 && (await records(box)).filter(row=>row.event==='acquired').length===workers.length?live[0]:null;
  });
  await survivor.ready;
  assert.equal((await stop(survivor)).code,0,survivor.errors);
  for(const child of workers)assert.equal((await child.done).code,0,child.errors);
  assert.equal(assertSerial(await records(box)),workers.length);
  await assert.rejects(readdir(box.lock),{code:'ENOENT'});
});

test('a crashed owner is recovered without signalling a PID from disk',async t=>{
  const box=await sandbox(t),first=start(t,box,{NO_NATIVE:'1'});await first.ready;
  first.kill('SIGKILL');await first.done;
  assert.equal((await readdir(box.lock)).length,1);
  const second=start(t,box);await second.ready;
  assert.equal((await stop(second)).code,0,second.errors);
});

test('after a force kill, takeover waits for the orphan native EOF shutdown',async t=>{
  const box=await sandbox(t),first=start(t,box,{RESOURCE_COMMAND:join(box.dir,'unique-native'),EOF_DELAY:'1000'});
  await first.ready;first.kill('SIGKILL');await first.done;
  const second=start(t,box);await second.ready;
  assert.equal((await stop(second)).code,0,second.errors);
  assert.equal(assertSerial(await records(box)),2);
});

test('unexpected JS exit retains the record until the orphan native finishes',async t=>{
  const box=await sandbox(t),first=start(t,box,{RESOURCE_COMMAND:join(box.dir,'unique-native'),EOF_DELAY:'1000'});
  await first.ready;first.send('fatal');assert.equal((await first.done).code,2);
  assert.equal((await readdir(box.lock)).length,1);
  const second=start(t,box);await second.ready;
  assert.equal((await stop(second)).code,0,second.errors);
  assert.equal(assertSerial(await records(box)),2);
});

test('simultaneous stale-record cleaners cannot delete a newly published owner',async t=>{
  const box=await sandbox(t),first=start(t,box,{NO_NATIVE:'1'});await first.ready;
  first.kill('SIGKILL');await first.done;
  const workers=Array.from({length:6},()=>start(t,box,{BARRIER:'1'}));
  await Promise.all(workers.map(child=>child.barrier));for(const child of workers)child.send('go');
  const survivor=await until(async()=>{
    const live=workers.filter(child=>child.exitCode===null && child.signalCode===null);
    return live.length===1 && (await records(box)).filter(row=>row.event==='acquired').length===workers.length+1?live[0]:null;
  });
  await survivor.ready;
  assert.equal((await stop(survivor)).code,0,survivor.errors);
  for(const child of workers)assert.equal((await child.done).code,0,child.errors);
  assert.equal(assertSerial(await records(box)),workers.length);
  assert.ok(!(await readdir(box.dir)).some(name=>name.endsWith('.sock') || name.startsWith('craftmax-ptt.pid')));
});

test('a recycled PID record never kills the unrelated live process',async t=>{
  const box=await sandbox(t);await mkdir(box.lock);
  const token='a'.repeat(32);
  await writeFile(join(box.lock,token+'.json'),JSON.stringify({pid:process.pid,started:'not this process birth',token,
    socket:join(box.dir,`cptt-${token.slice(0,12)}.sock`)}));
  const child=start(t,box);await child.ready;
  assert.equal((await stop(child)).code,0,child.errors);
  // The test runner itself was the unrelated PID; reaching here is the proof.
});

test('an unresponsive live owner fails closed within the takeover budget',async t=>{
  const box=await sandbox(t),first=start(t,box,{IGNORE_STOP:'1'});await first.ready;
  const second=start(t,box,{TIMEOUT:'300'}),started=Date.now();
  assert.equal((await second.done).code,1);assert.match(second.errors,/refusing to start a second/);
  assert.ok(Date.now()-started<5000,'cleanup must be bounded');
  assert.equal((await records(box)).filter(row=>row.event==='native-start').length,1);
  assert.equal((await stop(first)).code,0,first.errors);
});

test('the actual shell launcher integrates takeover, signals and private-build cleanup',async t=>{
  const box=await sandbox(t),app=join(box.dir,'app'),bin=join(box.dir,'bin');
  await mkdir(app);await mkdir(bin);
  await writeFile(join(app,'launch.sh'),await readFile(launchPath));
  await writeFile(join(app,'instance.mjs'),await readFile(new URL('../instance.mjs',import.meta.url)));
  const nativeFixture=join(box.dir,'native-fixture');
  await writeFile(nativeFixture,`#!/usr/bin/env node
    const {appendFileSync}=require('node:fs');
    const log=event=>appendFileSync(process.env.EVENTS,JSON.stringify({event,pid:process.pid})+'\\n');
    log('native-start');console.log('ready');process.stdin.resume();
    process.stdin.once('end',()=>setTimeout(()=>{log('native-stop');process.exit(0);},50));
  `);
  await writeFile(join(app,'companion.mjs'),`
    import {spawn} from 'node:child_process';import {once} from 'node:events';
    const child=spawn(process.env.CRAFTMAX_PTT_NATIVE,[],{stdio:['pipe','pipe','inherit']});
    const exited=once(child,'exit');let closing=false;
    process.on('SIGTERM',async()=>{if(closing)return;closing=true;child.stdin.end();await exited;process.exit(0);});
    await once(child.stdout,'data');
  `);
  const scripts={uname:'#!/bin/sh\nprintf "Darwin\\n"\n',
    swiftc:'#!/bin/sh\nwhile [ "$1" != "-o" ]; do shift; done\nshift\ncp "$NATIVE_FIXTURE" "$1"\nchmod +x "$1"\n'};
  for(const [name,script] of Object.entries(scripts)){await writeFile(join(bin,name),script);await chmod(join(bin,name),0o755);}
  function launch() {
    const child=spawn('bash',[join(app,'launch.sh')],{env:{...process.env,TMPDIR:box.dir,EVENTS:box.events,
      NATIVE_FIXTURE:nativeFixture,PATH:bin+':'+process.env.PATH},stdio:['ignore','pipe','pipe']});
    child.errors='';child.stderr.on('data',chunk=>{child.errors+=chunk;});
    child.done=new Promise(ok=>child.once('exit',(code,signal)=>ok({code,signal})));
    t.after(async()=>{if(child.exitCode===null && child.signalCode===null){child.kill('SIGTERM');await child.done;}});
    return child;
  }
  const first=launch();
  await until(async()=>(await records(box)).filter(row=>row.event==='native-start').length===1);
  const second=launch();
  await until(async()=>(await records(box)).filter(row=>row.event==='native-start').length===2);
  assert.equal((await first.done).code,0,first.errors);
  assert.equal((await readdir(box.dir)).filter(name=>name.startsWith('craftmax-ptt-build.')).length,1);
  second.kill('SIGTERM');assert.equal((await second.done).code,143,second.errors);
  assert.equal(assertSerial(await records(box)),2);
  assert.ok(!(await readdir(box.dir)).some(name=>name.startsWith('craftmax-ptt-build.') || name==='craftmax-ptt.pid'));
});

test('--check compiles privately, removes its build and never takes over the production lock',async t=>{
  const box=await sandbox(t),first=start(t,box);await first.ready;
  const before=await readdir(box.lock),bin=join(box.dir,'bin');await mkdir(bin);
  const scripts={
    uname:'#!/bin/sh\nprintf "Darwin\\n"\n',
    swiftc:`#!/bin/sh\nwhile [ "$1" != "-o" ]; do shift; done\nshift\nprintf '#!/bin/sh\\nprintf "checked\\\\n"\\n' > "$1"\nchmod +x "$1"\n`
  };
  for(const [name,script] of Object.entries(scripts)){await writeFile(join(bin,name),script);await chmod(join(bin,name),0o755);}
  const child=spawn('bash',[launchPath,'--check'],{env:{...process.env,TMPDIR:box.dir,PATH:bin+':'+process.env.PATH},stdio:['ignore','pipe','pipe']});
  let output='',errors='';child.stdout.on('data',chunk=>{output+=chunk;});child.stderr.on('data',chunk=>{errors+=chunk;});
  const [code]=await once(child,'exit');assert.equal(code,0,errors);assert.match(output,/checked/);
  assert.deepEqual(await readdir(box.lock),before);
  assert.equal(first.exitCode,null);
  assert.ok(!(await readdir(box.dir)).some(name=>name.startsWith('craftmax-ptt-build.')));
  assert.equal((await stop(first)).code,0,first.errors);
});
