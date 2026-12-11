import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
const running=pid=>{try {process.kill(pid,0);return !/^.*\) Z /.test(readFileSync(`/proc/${pid}/stat`,'utf8'));}catch(e){if(['ESRCH','ENOENT'].includes(e.code))return false;throw e;}};
async function until(label,check,ms=10000) {const end=Date.now()+ms;while(Date.now()<end){if(check())return;await sleep(10);}assert.fail(`bounded observation expired: ${label}`);}
test('parent disappearance reaps stalled worker descendants and exact fixture, not unrelated fixture',{timeout:30000},async t=>{
 const dir=mkdtempSync(join(tmpdir(),'verify-parent-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const pids=[];t.after(()=>{for(const pid of pids)if(running(pid))process.kill(pid,'SIGKILL');});
 const own=spawn(process.execPath,['-e',"process.on('SIGTERM',()=>{});setInterval(()=>{},100);"],{detached:true,stdio:'ignore'});pids.push(own.pid);
 const other=spawn(process.execPath,['-e','setInterval(()=>{},100);'],{detached:true,stdio:'ignore'});pids.push(other.pid);
 const descendant=join(dir,'descendant'),ready=join(dir,'ready'),down=join(dir,'down');
 const child=`process.on('SIGTERM',()=>{});require('node:fs').writeFileSync(${JSON.stringify(descendant)},String(process.pid));setInterval(()=>{},100);`;
 const worker=`require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(child)}],{stdio:'ignore'});require('node:fs').writeFileSync(${JSON.stringify(ready)},String(process.pid));setInterval(()=>{},100);`;
 const stop=`process.kill(${own.pid},'SIGTERM');setTimeout(()=>{process.kill(${own.pid},'SIGKILL');require('node:fs').writeFileSync(${JSON.stringify(down)},'stopped');},50);`;
 const module=pathToFileURL(join(root,process.env.VERIFY_DIRECT?'demo/verify-supervisor.mjs':'demo/verify-parent.mjs')).href;
 const exported=process.env.VERIFY_DIRECT?'supervise':'superviseAttached';
 const config={worker:{file:process.execPath,args:['-e',worker]},shutdown:{file:process.execPath,args:['-e',stop]},timeout:10000,grace:50};
 const source=`import {${exported} as superviseAttached} from ${JSON.stringify(module)};await superviseAttached({...${JSON.stringify(config)},env:process.env});`;
 const parent=spawn(process.execPath,['--input-type=module','-e',source],{stdio:'ignore'});pids.push(parent.pid);
 // Full driver CI starts many Node processes in parallel; startup is not teardown.
 await until('worker and descendant startup',()=>existsSync(ready)&&existsSync(descendant),15000);
 pids.push(Number(readFileSync(ready)),Number(readFileSync(descendant)));
 parent.kill('SIGKILL');
 await until('owned fixture and worker teardown',()=>existsSync(down)&&pids.slice(-2).every(pid=>!running(pid))&&!running(own.pid));
 assert(running(other.pid),'unrelated fixture must not be stopped');
});
