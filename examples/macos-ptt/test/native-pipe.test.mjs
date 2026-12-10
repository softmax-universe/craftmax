import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const binary=process.env.CRAFTMAX_PTT_CHECK_NATIVE;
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
