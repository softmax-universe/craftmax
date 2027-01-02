import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

test('native dispatch SIGTERM/SIGINT shutdown exits zero without device access',{
  skip:process.platform!=='darwin',timeout:60000
},async t=>{
  const cwd=fileURLToPath(new URL('..',import.meta.url));
  const dir=await mkdtemp(join(tmpdir(),'cptt-signal-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'craftmax-ptt');
  const compiler=spawn('swiftc',['native.swift','-o',path,'-framework','AppKit','-framework','AVFoundation',
    '-framework','CoreGraphics','-framework','Speech','-Xlinker','-sectcreate','-Xlinker','__TEXT',
    '-Xlinker','__info_plist','-Xlinker','Info.plist'],{cwd,stdio:['ignore','pipe','pipe']});
  let errors='';compiler.stderr.on('data',chunk=>errors+=chunk);
  assert.equal((await once(compiler,'close'))[0],0,errors);
  // behavior: softmax.ptt-right-option
  await t.test('a running Softmax.app gets Right Option only with a live Hub socket or a present Face',async()=>{
    const gate=async(env,commands)=>{
      const child=spawn(path,['--check-face-gate'],{cwd:dir,env:{PATH:process.env.PATH,HOME:dir,...env},stdio:['pipe','pipe','pipe']});
      let output='',errors='';
      child.stdout.on('data',chunk=>output+=chunk);child.stderr.on('data',chunk=>errors+=chunk);
      const closed=once(child,'close');
      child.stdin.end(commands.map(command=>JSON.stringify(command)+'\n').join(''));
      assert.equal((await closed)[0],0,errors);
      return output.trim().split('\n').map(line=>JSON.parse(line).yield);
    };
    const probe={type:'probe'},face=present=>({type:'face',present});
    // Neither socket nor Face, then the companion's explicit presence signal.
    assert.deepEqual(await gate({},[probe,face(true),face(false)]),[false,true,false]);
    // A relative path keeps sockaddr_un short in deep temporary directories.
    const env={COGLET_HUB_DOMAINS_SOCK:'hub.sock'};
    const listen="require('node:net').createServer(s=>s.destroy()).listen('hub.sock',()=>console.log('up'))";
    const hub=spawn(process.execPath,['-e',listen],{cwd:dir,stdio:['ignore','pipe','inherit']});
    t.after(()=>hub.kill('SIGKILL'));
    await once(hub.stdout,'data');
    assert.deepEqual(await gate(env,[probe]),[true]);
    const exited=once(hub,'close');hub.kill('SIGKILL');await exited;
    assert.deepEqual(await gate(env,[probe]),[false],'a leftover socket file is not a live Hub');
  });
  await t.test('Right Option yields to Softmax without changing V',async()=>{
    const child=spawn(path,['--check-yield'],{stdio:['ignore','pipe','pipe']});
    let errors='';child.stderr.on('data',chunk=>errors+=chunk);
    assert.equal((await once(child,'close'))[0],0,errors);
    assert.match(errors,/Softmax key yield checks passed/);
  });
  const gestures=spawn(path,['--check-gestures'],{stdio:['ignore','pipe','pipe']});
  let diagnostics='';gestures.stderr.on('data',chunk=>diagnostics+=chunk);
  assert.equal((await once(gestures,'close'))[0],0,diagnostics);
  assert.match(diagnostics,/Option gesture boundary checks passed/);
  // These are actual CGEvent.timestamp nanoseconds, not callback/dispatch time.
  // CoreAudio can keep both releases queued for hundreds of milliseconds.
  async function replay(events) {
    const child=spawn(path,['--check-gesture-events'],{stdio:['pipe','pipe','pipe']});
    let output='',errors='';
    child.stdout.on('data',chunk=>output+=chunk);child.stderr.on('data',chunk=>errors+=chunk);
    const closed=once(child,'close');
    child.stdin.end(events.map(event=>JSON.stringify(event)).join('\n')+'\n');
    assert.equal((await closed)[0],0,errors);
    return output.trim().split('\n').map(line=>JSON.parse(line));
  }
  const event=(timestamp,down,uptime=100)=>({timestamp,down,uptime});
  const delayed=await replay([
    event(1_000_000_000,true,1),event(1_120_000_000,false,1.420),
    event(1_300_000_000,true,1.600),event(1_420_000_000,false,1.950),
  ]);
  assert.deepEqual(delayed.map(r=>r.time),[1,1.12,1.3,1.42]);
  assert.equal(delayed[1].tap,true);assert.equal(delayed[2].candidate,true);
  assert.equal(delayed[3].cycle,true,'queued releases must not become holds');
  for(const [first,gap,second,expected] of [
    [299_999_999,200_000_000,299_999_999,true],
    [300_000_001,200_000_000,100_000_000,false],
    [100_000_000,449_999_999,100_000_000,true],
    [100_000_000,450_000_001,100_000_000,false],
    [100_000_000,200_000_000,300_000_001,false],
    [100_000_000,200_000_000,900_000_000,false],
  ]) {
    const start=1_000_000_000;
    const result=await replay([event(start,true),event(start+first,false),
      event(start+first+gap,true),event(start+first+gap+second,false)]);
    assert.equal(result[3].cycle,expected,JSON.stringify({first,gap,second}));
  }
  // Exact cutoffs at nonzero uptime must not depend on Double subtraction.
  for(const start of [2_100_000_000,10_000_000_000,86_400_000_000_000,4_320_000_000_000_008,4_320_000_000_000_010,4_319_999_900_000_010]) {
    for(const [first,gap,second,expected] of [
      [300_000_000,200_000_000,100_000_000,false],
      [100_000_000,450_000_000,100_000_000,true],
      [100_000_000,200_000_000,300_000_000,false],
    ]) {
      const result=await replay([event(start,true),event(start+first,false),
        event(start+first+gap,true),event(start+first+gap+second,false)]);
      assert.equal(result[3].cycle,expected,JSON.stringify({start,first,gap,second}));
    }
  }
  const synthetic=await replay([event(0,true,1),event(0,false,1.1),
    event(0,true,1.3),event(0,false,1.4)]);
  assert.equal(synthetic[1].time,1.1);assert.equal(synthetic[3].cycle,true);
  // Base64 of 0xff bytes consists of '/' characters; JSON output must not double them via '\\/'.
  {
    const child=spawn(path,['--check-pipe'],{stdio:['pipe','pipe','pipe']});
    let output='',errors='';
    child.stdout.on('data',chunk=>output+=chunk);child.stderr.on('data',chunk=>errors+=chunk);
    const closed=once(child,'close');
    child.stdin.end(JSON.stringify({type:'pcm',id:1,audio:Buffer.alloc(4800,0xff).toString('base64')})+'\n');
    assert.equal((await closed)[0],0,errors);
    const line=output.trimEnd();
    assert.ok(line.length<=8192,`expected unescaped base64 PCM frame <= 8192 bytes, got ${line.length}`);
    assert.ok(!line.includes('\\/'));
  }
  for(const signal of ['SIGTERM','SIGINT']) {
    const child=spawn(path,['--signal-check'],{stdio:['pipe','pipe','pipe']});
    t.after(()=>child.kill('SIGKILL'));
    const closed=once(child,'close');
    const watchdog=setTimeout(()=>child.kill('SIGKILL'),5000);
    try {
      await once(child.stderr,'data');child.kill(signal);
      assert.deepEqual(await closed,[0,null],`${signal} must run cleanup, not die from the signal`);
    } finally {clearTimeout(watchdog);}
  }
});
