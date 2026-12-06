// Synthetic host/format controls, not Paper qualification.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {DirectMindHost} from '../../driver/src/mind-hosts.mjs';
import {initialMemory,step} from '../../minds/core/index.js';
import {stuckCapture} from '../replay/stuck-capture.mjs';
import {readTape,replayMind} from '../replay/mind.mjs';
import {storyBinding} from '../replay/story-census.mjs';
import {productInstructionSession} from '../stories/product-instruction.mjs';
const body='h_stuck';
const context=()=>({owner:'owner',custody:'current',policy:{data_class:'minor',owner_online:true,reply_allowed:true}});
const job=()=>({id:'stuck-job',kind:'move-block',params:{from:{x:32,y:78,z:0},to:{x:4,y:79,z:2},block:'minecraft:dirt'}});
const reply=()=>({plan:[{kind:'mc.goto',payload:{x:33,y:78,z:0,r:1}},
 {kind:'mc.dig',payload:{x:32,y:78,z:0,expectedBlock:'minecraft:dirt'}},
 {kind:'mc.goto',payload:{x:4,y:79,z:2,r:1}},
 {kind:'mc.place',payload:{x:4,y:79,z:2,block:'minecraft:dirt'}}]});
const result=a=>({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:a.kind==='mc.goto'?'rejected':'done',code:a.kind==='mc.goto'?'not_in_claim':a.kind==='mc.stop'?'stopped':'shown',evidence:{}}});
function fixture(t){const dir=mkdtempSync(join(tmpdir(),"stuck ' replay-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));const path=join(dir,'tape.jsonl');return {path,c:stuckCapture(path)};}
test('US-OWN-15 binds its product DirectMindHost, validates paths before connection',async()=>{
 assert.deepEqual(storyBinding({id:'US-OWN-15',fixture:'paper-product-instruction'}),{fixture:'paper-product-instruction',mode:'mind',mind:'helper-core'});
 assert.throws(()=>storyBinding({id:'US-OWN-15',fixture:'paper-away'}),/not inventoried/);
 assert.throws(()=>productInstructionSession({id:'US-OWN-15'},{replayPath:new URL('../forbidden-tape',import.meta.url).pathname}),/outside/);
 const session=productInstructionSession({id:'US-OWN-15'});await session.close();assert.equal(session.replay(),undefined);
});
test('two failed predictions, both Stops, actual replan reply and full memory replay in order',async t=>{
 const f=fixture(t),events=[],sent=[];let calls=0;
 const host=new DirectMindHost({body,context,observeTransition(e,b,o){events.push(e);f.c.observeTransition(e,b,o);},replan:async request=>{calls++;assert.equal(request.purpose,'move-block-replan');return reply();},async deliver(a){sent.push(a);return result(a);}});
 host.receive({method:'mc.state',params:{body,data:{pos:{x:0,y:78,z:0}}}});
 assert.equal((await host.start(job())).status,'needs-help');host.close();f.c.finish();
 assert.equal(calls,1);assert.deepEqual(sent.map(a=>a.kind),['mc.goto','mc.stop','mc.goto','mc.stop','mc.reply']);
 assert.deepEqual(events.map(e=>e.kind),['mc.state','job.start','mc.result','mc.result','llm.reply','mc.result','mc.result','mc.result']);
 assert.deepEqual(events.find(e=>e.kind==='llm.reply').payload.reply,reply());
 const tape=readTape(f.path);assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:8});assert.equal(statSync(f.path).mode&0o777,0o600);
 for(const field of ['actions','memory'])assert.deepEqual(replayMind(tape,{body,step(e,m){const out=step(e,m);if(e.kind==='llm.reply'){if(field==='actions')out.actions=[];else out.memory.changed=true;}return out;}}),{status:'diverged',step:5,field});
 const run=spawnSync('/bin/sh',['-c',f.c.info().command],{cwd:'/',encoding:'utf8',env:{...process.env,NODE_OPTIONS:`--require=${new URL('../../minds/test-support/no-network.cjs',import.meta.url).pathname}`}});
 assert.equal(run.status,0,run.stderr);assert.deepEqual(JSON.parse(run.stdout),{status:'passed',steps:8});
});
for(const stage of ['job.start','llm.reply'])test(`capture parity failure on ${stage} poisons tape before subsequent effects`,async t=>{
 const f=fixture(t);let sent=0;
 const host=new DirectMindHost({body,context,replan:async()=>reply(),observeTransition(e,b,o){if(e.kind===stage)o.memory.changed=true;f.c.observeTransition(e,b,o);},async deliver(a){sent++;return result(a);}});
 await assert.rejects(host.start(job()),/stuck capture failed/);assert.equal(sent,stage==='job.start'?0:2);
 f.c.finish();assert.equal(f.c.info().status,'invalid');assert.equal(f.c.info().command,undefined);assert.throws(()=>readTape(f.path),/incomplete/);
});
for(const reject of [false,true])test(`late model ${reject?'rejection':'success'} cannot enter a sealed prefix`,async t=>{
 const f=fixture(t);let settle,ready;const atModel=new Promise(r=>{ready=r;});let observed=0;
 const host=new DirectMindHost({body,context,observeTransition(e,b,o){observed++;f.c.observeTransition(e,b,o);},replan:()=>new Promise((yes,no)=>{settle=()=>reject?no(Error('late')):yes(reply());ready();}),async deliver(a){return result(a);}});
 const pending=host.start(job());await atModel;host.close();f.c.finish();const info=f.c.info(),raw=readFileSync(f.path,'utf8'),count=observed;settle();await pending;
 assert.equal(observed,count);assert.deepEqual(f.c.info(),info);assert.equal(readFileSync(f.path,'utf8'),raw);assert.equal(replayMind(readTape(f.path),{body}).status,'passed');
});
test('capture is opt-in, empty preparation gives no command, and lossy input fails closed',t=>{
 const disabled=stuckCapture();assert.equal(disabled.observeTransition,undefined);disabled.finish();assert.equal(disabled.info(),undefined);
 const f=fixture(t);f.c.finish();assert.deepEqual(f.c.info(),{status:'incomplete'});
 const before=initialMemory(body);assert.throws(()=>f.c.observeTransition({kind:'mc.state',body,payload:{bad:undefined}},before,{actions:[],memory:before}),/capture failed/);
 assert.equal(f.c.info().command,undefined);
});
