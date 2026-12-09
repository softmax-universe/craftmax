import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {RoofHost} from '../../driver/src/roof-host.mjs';
import {cells,runJob} from '../../driver/src/job-paths.mjs';
import {roofPlan,roofInitialMemory} from '../../driver/src/roof-transition.mjs';
import {RoofCapture} from '../replay/roof-capture.mjs';
import {roofPairStep,roofPairMemory} from '../replay/roof.mjs';
import {readTape,replayMind} from '../replay/mind.mjs';
function location(t){const dir=fs.mkdtempSync(path.join(tmpdir(),"roof ' $(false) -"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return path.join(dir,'tape.jsonl');}
function host(mode,observeTransition,overrides={}){
 const sent=[];const h=new RoofHost({body:`h_${mode}`,mode,observeTransition,context:()=>({custody:'epoch',ops:['mc.goto','mc.take','mc.place','mc.reply','mc.fill_area']}),deliver:async a=>{
  sent.push(a);const changed=pos=>({pos,from:'minecraft:air',to:'minecraft:dirt'});
  const evidence=a.kind==='mc.take'?{count:a.payload.count}:a.kind==='mc.place'?{changed:[changed({x:a.payload.x,y:a.payload.y,z:a.payload.z})]}:a.kind==='mc.fill_area'?{changed:cells(a.payload).map(changed),completed:cells(a.payload).length,skipped:[]}:{};
  return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'done',code:a.kind==='mc.fill_area'?'area_filled':'ok',note:'',evidence}};
 },...overrides});return {h,sent};
}
for(const mode of ['required','optional'])test(`${mode} pure plan equals the unchanged bounded runJob path`,async()=>{
 const actions=[];await runJob('roof',mode,async(kind,payload)=>{actions.push({kind,payload,deadline_s:60});return {evidence:{completed:4,skipped:[]}};});
 actions.push({kind:'mc.reply',payload:{text:'Build complete: 200 / 200 cells verified.'},deadline_s:60});assert.deepEqual(roofPlan(mode),JSON.parse(JSON.stringify(actions)));
});
test('both real controller modes share a continuous private tape and quoted offline CLI',async t=>{
 const file=location(t),capture=new RoofCapture(file);
 for(const mode of ['required','optional']){const {h,sent}=host(mode,capture.observer(mode));const done=await h.start();assert.equal(done.changed.length,200);assert.equal(done.outcomes.length,sent.length);h.close();}
 capture.finish();assert.equal(capture.info().status,'recorded');assert.equal(fs.statSync(file).mode&0o777,0o600);
 const tape=readTape(file);assert.equal(tape.header.mind,'product-roof');assert.equal(tape.steps.filter(r=>r.event.kind==='roof.open').length,2);
 assert.deepEqual(replayMind(tape,{body:'roof-pair'}),{status:'passed',steps:tape.steps.length});
 for(const field of ['actions','memory']){
  let first=true;const step=(event,before)=>{const out=roofPairStep(event,before);if(first){first=false;if(field==='actions')out.actions.push({kind:'wrong'});else out.memory.run=99;}return out;};
  assert.deepEqual(replayMind(tape,{body:'roof-pair',step}),{status:'diverged',step:1,field});
 }
 const cli=spawnSync('/bin/sh',['-c',capture.info().command],{cwd:'/',encoding:'utf8'});assert.equal(cli.status,0,cli.stderr);assert.equal(JSON.parse(cli.stdout).steps,tape.steps.length);
 assert.throws(()=>new RoofCapture(file).observer('required')({kind:'roof.close',body:'h_required'},roofInitialMemory('h_required','required'),{}));
});
for(const failure of ['throw','async','mutation'])test(`pre-effect observer ${failure} is detached or fences all sends`,async()=>{
 const observe=(e,b,out)=>{if(failure==='throw')throw Error('disk full');if(failure==='async')return Promise.reject(Error('async'));e.payload.correlation_id='forged';b.index=99;out.actions.length=0;out.memory.index=999;};
 const {h,sent}=host('required',observe);
 if(failure==='mutation'){assert.equal((await h.start()).changed.length,200);assert.equal(sent.length,259);}
 else{await assert.rejects(h.start());assert.equal(sent.length,0);await assert.rejects(h.start());}h.close();
});
for(const reject of [false,true])test(`late receipt ${reject?'rejection':'success'} cannot extend sealed capture`,async t=>{
 const file=location(t),capture=new RoofCapture(file);let finish;
 const {h}=host('required',capture.observer('required'),{deliver:()=>new Promise((resolve,rejectFn)=>{finish=()=>reject?rejectFn(Error('late')):resolve({kind:'mc.result',payload:{status:'done'}});})});
 const pending=h.start();const owned=assert.rejects(pending);h.close();capture.finish();const before=fs.readFileSync(file,'utf8');finish();await owned;
 assert.equal(fs.readFileSync(file,'utf8'),before);assert.equal(replayMind(readTape(file),{body:'roof-pair'}).status,'passed');
});
test('pair rejects optional-first and arbitrary checkpoint resets',()=>{
 assert.throws(()=>roofPairStep({kind:'roof.open',body:'roof-pair',payload:{mode:'optional',body:'h'}},roofPairMemory()));
 const opened=roofPairStep({kind:'roof.open',body:'roof-pair',payload:{mode:'required',body:'h'}},roofPairMemory());
 assert.throws(()=>roofPairStep({kind:'roof.open',body:'roof-pair',payload:{mode:'optional',body:'h2'}},opened.memory));
});
test('capture parity mismatch is permanently invalid and stops dispatch',async t=>{
 const capture=new RoofCapture(location(t)),observe=capture.observer('required');
 const {h,sent}=host('required',(e,b,out)=>{out.actions=[];observe(e,b,out);});
 await assert.rejects(h.start(),/mismatch/);assert.equal(sent.length,0);capture.finish();assert.equal(capture.info().status,'invalid');assert.equal(capture.info().command,undefined);
});
