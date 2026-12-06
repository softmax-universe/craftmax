import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync,readFileSync,writeFileSync,symlinkSync,renameSync,mkdirSync,copyFileSync,unlinkSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {initialMenuMemory,menuStep,requiredActs} from '../../minds/menu/index.js';
import {MindTape,readTape,replayMind} from '../replay/mind.mjs';
import {StoryCapture} from '../replay/story-capture.mjs';
import {executeStory} from '../stories/execute.mjs';
import {parseStory} from '../stories/catalog.mjs';

const body='h_menu_fixture';
const config={owner:'p_owner',acts:['menu.open',...new Set(Object.values(requiredActs).flat())],
 claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}}};
const clicked={kind:'mc.clicked',body,seq:1,payload:{player:config.owner}};
function path(t){const dir=mkdtempSync(join(tmpdir(),"story ' quote-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));return join(dir,'tape.jsonl');}
const options=()=>({body,mind:'helper-menu',initialMemory:initialMenuMemory(body,config)});

test('fixed menu binding captures exactly the real reducer and CLI selects it offline',t=>{
 const file=path(t),tape=new MindTape(file,options());
 const expected=menuStep(clicked,options().initialMemory);
 assert.deepEqual(tape.advance(clicked),expected);
 const receipt={kind:'mc.result',body,correlation_id:expected.actions[0].correlation_id,payload:{status:'done',code:'menu_opened'}};
 tape.advance(receipt);tape.finish();
 const loaded=readTape(file);assert.equal(loaded.header.mind,'helper-menu');
 assert.deepEqual(replayMind(loaded,{body}),{status:'passed',steps:2});
 assert.deepEqual(replayMind(loaded,{body,step:()=>({memory:options().initialMemory,actions:[]})}),{status:'diverged',step:1,field:'actions'});
 const r=spawnSync(process.execPath,[new URL('../replay/run.mjs',import.meta.url).pathname,'mind',file,'--body',body],{encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),{status:'passed',steps:2});
 assert.equal(statSync(file).mode&0o777,0o600);
});

test('unknown reducer names cannot choose code or create a capture',t=>{
 const file=path(t);
 for(const mind of ['toString','__proto__','../../evil.mjs','file:///evil','helper-villager'])
  assert.throws(()=>new MindTape(file,{...options(),mind}),/unsupported/);
});

test('failed story retains exact private input prefix and executable safely quoted replay command',async t=>{
 const file=path(t),story=parseStory(readFileSync(new URL('../../stories/US-OWN-08.yaml',import.meta.url),'utf8'));
 let capture,closed=0;
 const r=await executeStory(story,()=>({
  async collect(){capture=new StoryCapture(file,options());capture.advance(clicked);throw Error('injected adapter failure');},
  async close(){closed++;capture.finish();},replay(){return capture.info();}
 }));
 assert.equal(r.status,'failed');assert.equal(closed,1);assert.equal(r.reason,'injected adapter failure');
 assert.equal(r.replay.status,'recorded');assert.equal(r.replay.scope,'host-input-prefix');assert.equal(r.replay.steps,1);
 const replay=spawnSync('/bin/sh',['-c',r.replay.command],{cwd:tmpdir(),encoding:'utf8'});
 assert.equal(replay.status,0,replay.stderr);assert.deepEqual(JSON.parse(replay.stdout),{status:'passed',steps:1});
 assert.doesNotMatch(r.replay.command,/p_owner|menu\.open/);
});

test('capture failure poisons host and cannot get a replay command',t=>{
 const file=path(t),capture=new StoryCapture(file,options());
 const bad={...clicked,payload:{...clicked.payload,private:undefined}};
 assert.throws(()=>capture.advance(bad),/capture failed/);
 assert.throws(()=>capture.advance(clicked),/closed/);
 capture.finish();assert.equal(capture.info().status,'invalid');assert.equal(capture.info().command,undefined);
 assert.throws(()=>readTape(file),/incomplete/);
});

test('empty capture, repeated finalization and exclusive paths never invent usable evidence',t=>{
 const file=path(t),capture=new StoryCapture(file,options());capture.finish();capture.finish();
 assert.equal(capture.info().status,'incomplete');assert.equal(capture.info().command,undefined);
 assert.throws(()=>new StoryCapture(file,options()),/EEXIST/);
 assert.throws(()=>readTape(file),/incomplete/);
});

test('cleanup failure keeps story failed without losing the sealed replay metadata',async t=>{
 const file=path(t),story=parseStory(readFileSync(new URL('../../stories/US-OWN-08.yaml',import.meta.url),'utf8'));
 const capture=new StoryCapture(file,options());capture.advance(clicked);
 const r=await executeStory(story,()=>({async collect(){throw Error('failure');},
  async close(){capture.finish();throw Error('cleanup failure');},replay(){return capture.info();}}));
 assert.equal(r.status,'failed');assert.match(r.reason,/cleanup/);assert.equal(r.replay.status,'recorded');
});

test('timeout saves a replayable prefix but never turns the failed story into a pass',async t=>{
 const file=path(t),story=parseStory(readFileSync(new URL('../../stories/US-OWN-08.yaml',import.meta.url),'utf8'));
 story.timeoutMs=20;
 const capture=new StoryCapture(file,options());
 const r=await executeStory(story,()=>({async collect(_,{signal}){
  capture.advance(clicked);
  return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
 },async close(){capture.finish();},replay(){return capture.info();}}));
 assert.equal(r.status,'failed');assert.match(r.reason,/timed out/);assert.equal(r.replay.status,'recorded');
 assert.deepEqual(replayMind(readTape(file),{body}),{status:'passed',steps:1});
});

test('even matching story views cannot pass with an incomplete requested capture',async t=>{
 const file=path(t),story=parseStory(readFileSync(new URL('../../stories/US-OWN-08.yaml',import.meta.url),'utf8'));
 const capture=new StoryCapture(file,options());
 const r=await executeStory(story,()=>({async collect(step){return step.expect;},
  async close(){capture.finish();},replay(){return capture.info();}}));
 assert.equal(r.status,'failed');assert.equal(r.replay.status,'incomplete');assert.equal(r.replay.command,undefined);
});

test('story CLI rejects unsupported/manual/batch/coverage capture before any connection',()=>{
 for(const args of [[],['--id','US-SRV-07'],['--id','US-SRV-01'],['--check-coverage']]){
  const r=spawnSync(process.execPath,[new URL('../stories/run.mjs',import.meta.url).pathname,...args,'--replay-tape','unused'],{encoding:'utf8',timeout:10000});
  assert.equal(r.status,1,r.stdout);assert.equal(r.stdout,'');
 }
});

test('story capture refuses checkout paths and symlink aliases before creating a tape',t=>{
 const file=new URL('../out/menu-wire.jsonl',import.meta.url).pathname;
 assert.throws(()=>new StoryCapture(file,options()),/outside the checkout/);
 const dir=mkdtempSync(join(tmpdir(),'replay-path-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 symlinkSync(new URL('../../evals/',import.meta.url).pathname,join(dir,'alias'),'dir');
 assert.throws(()=>new StoryCapture(join(dir,'alias','collision.jsonl'),options()),/outside the checkout/);
 for(const target of [file,join(dir,'alias','collision.jsonl')]) {
  const r=spawnSync(process.execPath,[new URL('../stories/run.mjs',import.meta.url).pathname,
   '--id','US-OWN-08','--replay-tape',target],{encoding:'utf8',timeout:10000});
  assert.equal(r.status,1,r.stdout);assert.equal(r.stdout,'');assert.match(r.stderr,/outside the checkout/);
 }
});

test('overwritten private capture cannot issue a replay command or pass a story',async t=>{
 const file=path(t),story=parseStory(readFileSync(new URL('../../stories/US-OWN-08.yaml',import.meta.url),'utf8'));
 const capture=new StoryCapture(file,options());capture.advance(clicked);
 writeFileSync(file,'{"direction":"in"}\n');
 const r=await executeStory(story,()=>({async collect(step){return step.expect;},
  async close(){capture.finish();},replay(){return capture.info();}}));
 assert.equal(r.status,'failed');assert.equal(r.replay.status,'invalid');assert.equal(r.replay.command,undefined);
 assert.throws(()=>readTape(file));
});

test('valid same-body same-count replacement is not this capture evidence',t=>{
 const file=path(t),other=path(t),capture=new StoryCapture(file,options());
 capture.advance(clicked);
 const replacement=new MindTape(other,options());
 replacement.advance({...clicked,seq:2});replacement.finish();
 renameSync(other,file);
 assert.throws(()=>capture.finish(),/finalization failed/);
 assert.equal(capture.info().status,'invalid');assert.equal(capture.info().command,undefined);
 assert.deepEqual(replayMind(readTape(file),{body}),{status:'passed',steps:1});
});

test('outward artifact directory and dangling trace symlink cannot collide with private tape',async t=>{
 // Copy actual preflight code to a disposable checkout, not the running repo.
 const root=mkdtempSync(join(tmpdir(),'replay-artifacts-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 mkdirSync(join(root,'evals','replay'),{recursive:true});
 const module=join(root,'evals','replay','capture-path.mjs');
 copyFileSync(new URL('../replay/capture-path.mjs',import.meta.url),module);
 const {capturePath}=await import(pathToFileURL(module));
 const output=join(root,'evals','out');
 const external=mkdtempSync(join(tmpdir(),'replay-external-'));t.after(()=>rmSync(external,{recursive:true,force:true}));
 symlinkSync(external,output,'dir');
 assert.throws(()=>capturePath(join(external,'menu-wire.jsonl')),/collides with fixture trace/);
 unlinkSync(output);mkdirSync(output);
 symlinkSync(join(external,'tape.jsonl'),join(output,'menu-wire.jsonl'));
 assert.throws(()=>capturePath(join(external,'tape.jsonl')),/trace must not be a symlink/);
});
