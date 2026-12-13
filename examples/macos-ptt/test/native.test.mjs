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
  const gestures=spawn(path,['--check-gestures'],{stdio:['ignore','pipe','pipe']});
  let diagnostics='';gestures.stderr.on('data',chunk=>diagnostics+=chunk);
  assert.equal((await once(gestures,'close'))[0],0,diagnostics);
  assert.match(diagnostics,/Option gesture boundary checks passed/);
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
