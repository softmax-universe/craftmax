import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {childLifetime} from '../process.mjs';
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
