import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {childLifetime} from '../process.mjs';
import {once,EventEmitter} from 'node:events';

test('SIGTERM-ignoring native process is reaped with SIGKILL after bounded grace',async t=>{
  const child=spawn(process.execPath,['-e',"process.on('SIGTERM',()=>{});setInterval(()=>{},1000);process.stdin.resume();console.log('ready');"],{stdio:['pipe','pipe','pipe']});
  t.after(()=>child.kill('SIGKILL'));
  const stop=childLifetime(child,{graceMs:80});
  await once(child.stdout,'data');const started=Date.now();
  const stopping=stop();assert.equal(stop(),stopping);
  await stopping;
  assert.equal(child.signalCode,'SIGKILL');assert.ok(Date.now()-started<2000);
});
test('cooperative child exits cleanly without waiting for escalation',async t=>{
  const child=spawn(process.execPath,['-e',"process.on('SIGTERM',()=>process.exit(0));process.stdin.resume();console.log('ready');"],{stdio:['pipe','pipe','pipe']});
  t.after(()=>child.kill('SIGKILL'));
  const stop=childLifetime(child,{graceMs:1000});
  await once(child.stdout,'data');await stop();assert.equal(child.exitCode,0);assert.equal(child.signalCode,null);
});
test('a missing close event cannot hang shutdown even after SIGKILL',async()=>{
  const child=new EventEmitter(),signals=[];child.kill=sig=>signals.push(sig);
  await childLifetime(child,{graceMs:10})();assert.deepEqual(signals,['SIGTERM','SIGKILL']);
});
test('spawn ENOENT closes without an exit event; teardown still completes',async()=>{
  const child=spawn('/nonexistent-craftmax-ptt-driver',[],{stdio:['pipe','pipe','pipe']});
  const stop=childLifetime(child);let exited=false,error;
  child.on('exit',()=>{exited=true;});
  await new Promise(resolve=>child.once('error',e=>{error=e;resolve();}));
  await stop();assert.equal(error.code,'ENOENT');assert.equal(exited,false);
});
test('teardown handles a running child and a child that already closed',async()=>{
  const child=spawn(process.execPath,['-e','process.stdin.resume()'],{stdio:['pipe','pipe','pipe']});
  const stop=childLifetime(child);child.on('error',()=>{});
  await stop();await stop();assert.ok(child.signalCode || child.exitCode!==null);
});
