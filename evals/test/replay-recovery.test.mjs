import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {recoveryCapture} from '../replay/recovery-capture.mjs';
import {canonical,readTape,replayMind} from '../replay/mind.mjs';
const relay=new URL('../replay/recovery-capture.mjs',import.meta.url).href;
const reducer=new URL('../../driver/src/recoverable-build-transition.mjs',import.meta.url).href;
function setup(t){const dir=fs.mkdtempSync(path.join(tmpdir(),"recovery ' $(-) "));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return path.join(dir,'tape.jsonl');}
function captured(t,file){const capture=recoveryCapture(file);t.after(()=>{try{capture.finish();}catch{}});return capture;}
const code=`import {recoveryChildObserver} from ${JSON.stringify(relay)};
import {recoverableBuildStep} from ${JSON.stringify(reducer)};
let memory={body:'helper-recovery'};
const observe=recoveryChildObserver(process.argv[1]);
for(const event of [
 {kind:'recovery.initialize',body:memory.body,payload:{session:process.argv[2]}},
 {kind:'build.context',body:memory.body,payload:{createdAtMs:123,claimRevision:'test'}},
 {kind:'job.start',body:memory.body,payload:{id:'j',kind:'build',params:{source:{x:-1,y:78,z:0},shape:'floor',origin:{x:0,y:78,z:0},size:{width:1,depth:1},block:'minecraft:stone'}}}
]){
 const out=recoverableBuildStep(event,memory);
 if(process.env.BAD_OUTPUT&&event.kind==='job.start')out.actions=[];
 if(process.env.BAD_BEFORE&&event.kind==='job.start')memory.sequence=12345;
 observe(event,memory,out);memory=out.memory;
}
console.log('barrier-complete');
if(process.env.HOLD)setInterval(()=>{},1000);`;
async function child(r,session,env={}){
 const p=spawn(process.execPath,['--input-type=module','-e',code,r.directory,session],{env:{...process.env,...env},stdio:['ignore','pipe','pipe']});
 let stdout='',stderr='';p.stdout.on('data',b=>stdout+=b);p.stderr.on('data',b=>stderr+=b);
 const ended=once(p,'close');ended.catch(()=>{});
 return {p,ended,output:()=>({stdout,stderr})};
}
function rewrite(file,mutate){const rows=fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);mutate(rows);const raw=rows.slice(0,-1).map(canonical).join('\n')+'\n';rows.at(-1).sha256=createHash('sha256').update(raw).digest('hex');fs.writeFileSync(file,raw+canonical(rows.at(-1))+'\n');}

test('parent seals ordered real transition prefixes across a killed child and fresh initialization',async t=>{
 const file=setup(t),capture=captured(t,file),r=capture.begin(),first=await child(r,'a'.repeat(32),{HOLD:'yes'});
 t.after(()=>first.p.kill('SIGKILL'));
 const deadline=Date.now()+10000;
 while(!first.output().stdout.includes('barrier-complete')){
  if(Date.now()>deadline||first.p.exitCode!==null||first.p.signalCode!==null)
   throw Error(`child failed before capture barrier: ${first.output().stderr}`);
  await new Promise(r=>setTimeout(r,5));
 }
 first.p.kill('SIGKILL');assert.equal((await first.ended)[1],'SIGKILL');r.close();
 const r2=capture.begin(),second=await child(r2,'b'.repeat(32));assert.equal((await second.ended)[0],0,second.output().stderr);r2.close();
 capture.finish();capture.finish();const info=capture.info(),tape=readTape(file);
 assert.equal(tape.header.mind,'product-recovery');assert.equal(info.steps,6);
 assert.equal(tape.steps.filter(r=>r.event.kind==='recovery.initialize').length,2);
 assert.equal(fs.statSync(file).mode&0o777,0o600);
 assert.deepEqual(replayMind(tape,{body:info.body}),{status:'passed',steps:6});
 const run=spawnSync('/bin/sh',['-c',info.command],{cwd:'/',encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),{status:'passed',steps:6});
 assert.equal(fs.readdirSync(path.dirname(file)).length,1,'private relay files removed');
 rewrite(file,rows=>{rows[3].actions=[];});
 assert.deepEqual(replayMind(readTape(file),{body:info.body}),{status:'diverged',step:3,field:'actions'});
});
for(const variant of ['BAD_OUTPUT','BAD_BEFORE'])test(`${variant} invalidates capture, withholds acknowledgement and fences child`,async t=>{
 const file=setup(t),capture=captured(t,file),r=capture.begin(),p=await child(r,'a'.repeat(32),{[variant]:'yes'});
 assert.notEqual((await p.ended)[0],0);assert.throws(()=>r.close(),/capture failed/);
 assert.throws(()=>capture.finish(),/capture failed/);assert.equal(capture.info().status,'invalid');
 assert.equal(capture.info().command,undefined);assert.throws(()=>readTape(file),/incomplete/);
});
test('memory divergence is detected independently of matching actions',async t=>{
 const file=setup(t),capture=captured(t,file),r=capture.begin(),p=await child(r,'a'.repeat(32));assert.equal((await p.ended)[0],0);r.close();capture.finish();
 rewrite(file,rows=>{rows[2].memory_sha256='0'.repeat(64);});
 assert.deepEqual(replayMind(readTape(file),{body:capture.info().body}),{status:'diverged',step:2,field:'memory'});
});
test('capture refuses checkout paths and existing destinations; default has no relay',async t=>{
 assert.throws(()=>recoveryCapture(new URL('./private.jsonl',import.meta.url).pathname),/outside/);
 const none=recoveryCapture();assert.equal(none.begin(),undefined);none.finish();assert.equal(none.info(),undefined);
 const file=setup(t);fs.writeFileSync(file,'original');const capture=captured(t,file),r=capture.begin(),p=await child(r,'a'.repeat(32));
 assert.notEqual((await p.ended)[0],0);assert.throws(()=>capture.finish(),/capture failed/);assert.equal(fs.readFileSync(file,'utf8'),'original');
});
