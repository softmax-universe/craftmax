import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createInterface} from 'node:readline';
const binary=process.env.CRAFTMAX_PTT_CHECK_NATIVE;
test('native startup owns one bounded command reader before permission waits',async()=>{
  const source=await readFile(new URL('../native.swift',import.meta.url),'utf8');
  const install=source.slice(source.indexOf('    func installSignalHandlers()'),source.indexOf('    func run()'));
  const run=source.slice(source.indexOf('    func run()'),source.indexOf('    var signals:'));
  assert.equal((source.match(/Darwin\.read\(/g)??[]).length,1);
  assert.doesNotMatch(source,/FileHandle\.standardInput/);
  assert.equal((install.match(/try readCommands/g)??[]).length,1);
  assert.match(install,/DispatchQueue\.main\.sync \{ self\.playback\(value\) \}/);
  assert.match(install,/self\.shutdown\(1\)/);
  assert.match(install,/self\.shutdown\(\)/);
  assert.doesNotMatch(run,/readCommands|makeSignalSource/);
  assert.ok(source.indexOf('driver.installSignalHandlers()')<source.indexOf('let permission ='));
  assert.match(source,/while !settled \{ RunLoop\.current\.run/);
});

// This is the production startup reader, not the parser-only --check-pipe path.
// In this mode active stays false, so commands must be rejected without audio.
async function signalCheck(t) {
  const child=spawn(binary,['--signal-check'],{stdio:['pipe','pipe','pipe']});
  const closed=once(child,'close');
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const watchdog=setTimeout(()=>child.kill('SIGKILL'),4000);
  t.after(()=>{clearTimeout(watchdog);child.kill('SIGKILL');});
  child.stdin.on('error',()=>{});
  const [ready]=await once(child.stderr,'data');
  assert.match(ready.toString(),/Native signal handlers ready/);
  return {child,closed,lines};
}
test('early production reader handles commands with stdin open then cleans up on EOF',{skip:!binary,timeout:5000},async t=>{
  const {child,closed,lines}=await signalCheck(t);
  child.stdin.write('{"type":"pcm.');
  child.stdin.write('start","id":7,"gate":0}\n{"type":"pcm.start","id":8,"gate":0}\n');
  for(const id of [7,8])assert.deepEqual(JSON.parse((await lines.next()).value),{type:'pcm.error',id});
  assert.equal(child.stdin.writableEnded,false);
  child.stdin.end();assert.deepEqual(await closed,[0,null]);
});
test('early production reader rejects malformed and oversized commands',{skip:!binary,timeout:15000},async t=>{
  for(const data of ['invalid\n','x'.repeat(8193)]) {
    const {child,closed}=await signalCheck(t);
    child.stdin.write(data);assert.deepEqual(await closed,[1,null]);
  }
});
test('early production reader keeps dispatch signal cleanup responsive with stdin open',{skip:!binary,timeout:15000},async t=>{
  for(const signal of ['SIGTERM','SIGINT','SIGHUP']) {
    const {child,closed,lines}=await signalCheck(t);
    child.stdin.write('{"type":"pcm.start","id":9,"gate":0}\n');
    assert.deepEqual(JSON.parse((await lines.next()).value),{type:'pcm.error',id:9});
    child.kill(signal);assert.deepEqual(await closed,[0,null]);
  }
});
test('native pipe parses a short command promptly with stdin still open, split frames and EOF',{skip:!binary,timeout:5000},async t=>{
  const child=spawn(binary,['--check-pipe'],{stdio:['pipe','pipe','inherit']});
  t.after(()=>child.kill());
  const closed=once(child,'close');let pending='';const lines=[];let wake;
  child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{
    pending+=chunk;let end;while((end=pending.indexOf('\n'))>=0){lines.push(JSON.parse(pending.slice(0,end)));pending=pending.slice(end+1);wake?.();}
  });
  const wait=async count=>{while(lines.length<count)await new Promise(resolve=>wake=resolve);};
  child.stdin.write('{"type":"pcm.start","id":1,"gate":0}\n');
  await wait(1); // A fill-to-8192 read deadlocks here: stdin intentionally stays open.
  assert.deepEqual(lines[0],{type:'pcm.start',id:1,gate:0});assert.equal(child.stdin.writableEnded,false);
  child.stdin.write('{"type":"pcm.');
  child.stdin.write('stop","id":1}\n{"type":"pcm.stop","id":2}\n');
  await wait(3);assert.deepEqual(lines.slice(1),[{type:'pcm.stop',id:1},{type:'pcm.stop',id:2}]);
  child.stdin.end();assert.equal((await closed)[0],0);
});
test('native pipe bounds malformed and oversized commands without device access',{skip:!binary,timeout:5000},async t=>{
  for(const data of ['invalid\n','x'.repeat(8193)]) {
    const child=spawn(binary,['--check-pipe'],{stdio:['pipe','pipe','inherit']});t.after(()=>child.kill());
    const closed=once(child,'close');child.stdin.on('error',()=>{});child.stdin.write(data);
    assert.equal((await closed)[0],1);
  }
});
