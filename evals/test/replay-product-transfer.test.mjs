// Synthetic transport proof, not physical delivery. Paper qualification is separate.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {SmallJobsHost} from '../../driver/src/small-jobs-host.mjs';
import {smallJobsTransition} from '../../driver/src/small-jobs-transition.mjs';
import {StoryCapture} from '../replay/story-capture.mjs';
import {readTape,replayMind} from '../replay/mind.mjs';
import {storyBinding} from '../replay/story-census.mjs';
const body='h_transfer',tick=()=>new Promise(r=>setImmediate(r));
const claim=[{min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}}];
function fixture(t,dataClass,kind,observe){
 const dir=mkdtempSync(join(tmpdir(),"transfer ' capture-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'tape.jsonl'),sent=[],inputs=[];let capture,held=kind==='give'?16:0;
 const context={custody:'current',owner:'p_owner',ops:['mc.query','mc.goto','mc.dig','mc.give','mc.reply','mc.stop','mc.follow'],deadline_s_max:10,pos:{x:0,y:78,z:0},policy:{data_class:dataClass,owner_online:true,reply_allowed:true}};
 const receipt=(a,code,evidence={})=>({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence}});
 const host=new SmallJobsHost({body,claim,context:()=>context,observeTransition(e,b,o){
  observe?.(e,b,o);capture??=new StoryCapture(file,{body,mind:'small-jobs-product',initialMemory:b});assert.deepEqual(capture.advance(e),o);inputs.push(e);
 },async deliver(a){
  sent.push(a);
  if(a.kind==='mc.query')return receipt(a,'queried',a.payload.what==='inventory'?{what:'inventory',inventory:held?[{item:'minecraft:oak_log',count:held}]:[]}:{what:'nearest_blocks',blocks:held?[]:[{pos:{x:1,y:78,z:1},block:'minecraft:oak_log'}]});
  if(a.kind==='mc.goto')return receipt(a,'arrived',{pos:{x:a.payload.x??0,y:a.payload.y??78,z:a.payload.z??0}});
  if(a.kind==='mc.dig'){held++;return receipt(a,'broken',{changed:[{pos:{x:1,y:78,z:1},from:'minecraft:oak_log',to:'minecraft:air'}]});}
  if(a.kind==='mc.give'){const n=Math.min(held,a.payload.count);held-=n;return receipt(a,'given',{item:a.payload.item,given:n});}
  if(a.kind==='mc.reply')return receipt(a,'shown',{shown:a.payload.text,moderation:'passed'});
  if(a.kind==='mc.stop')return receipt(a,'stopped');
  assert.fail('unexpected action '+a.kind);
 }});
 return {host,file,sent,inputs,context,finish(){host.close();capture.finish();return readTape(file);},info:()=>capture.info()};
}
for(const dataClass of ['minor','adult'])for(const [id,kind] of [['US-OWN-07','collect'],['US-OWN-20','give']])test(`${id} ${dataClass} actual product transitions replay full receipts and duplicate admission`,async t=>{
 assert.deepEqual(storyBinding({id,fixture:'paper-product-transfer'}),{fixture:'paper-product-transfer',mode:'mind',mind:'small-jobs-product'});
 const f=fixture(t,dataClass,kind),job={id:'transfer',kind,params:kind==='collect'?{block:'minecraft:oak_log',count:16}:{item:'minecraft:cobblestone',count:16}};
 assert.equal(f.host.start(job).disposition,'admitted');
 for(let n=0;n<100&&(!f.host.snapshot().job||f.host.snapshot().job.status!=='done');n++)await tick();
 assert.equal(f.host.snapshot().job.status,'done');await tick();
 assert.equal(f.host.start(job).disposition,'suppressed');
 f.host.receive({method:'mc.state',params:{body,data:{pos:{x:0,y:78,z:0},owner:{online:true}}}},'current');await tick();
 const tape=f.finish();assert.equal(f.sent.filter(a=>a.kind==='mc.give').length,1);assert.equal(f.sent.some(a=>a.kind==='mc.follow'),false);
 assert(f.inputs.every(e=>e.payload.ack===null));assert(f.inputs.some(e=>e.payload.event.payload?.code==='given'));
 if(kind==='collect')assert(f.inputs.some(e=>e.payload.event.payload?.code==='shown'));
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:f.inputs.length});
 assert.equal(statSync(f.file).mode&0o777,0o600);
 const r=spawnSync('/bin/sh',['-c',f.info().command],{cwd:'/',encoding:'utf8',env:{...process.env,NODE_OPTIONS:`--require=${new URL('../../minds/test-support/no-network.cjs',import.meta.url).pathname}`}});
 assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),{status:'passed',steps:f.inputs.length});
 for(const field of ['actions','memory'])assert.deepEqual(replayMind(tape,{body,step(e,m){const o=smallJobsTransition(e,m);if(field==='actions')o.actions=[];else o.memory.sequence++;return o;}}),{status:'diverged',step:1,field});
});
for(const kind of ['collect','give'])test(`${kind} observer failure before dispatch fences mutation`,t=>{
 const f=fixture(t,'minor',kind,()=>{throw Error('disk full');});
 assert.throws(()=>f.host.start({kind,params:kind==='collect'?{block:'minecraft:oak_log',count:16}:{item:'minecraft:cobblestone',count:16}}),/disk full/);
 assert.deepEqual(f.sent,[]);assert.throws(()=>f.host.snapshot(),/disk full/);
});
test('state capture fault is latched, never escapes transport receive callback',async t=>{
 let fail=false;const f=fixture(t,'adult','give',()=>{if(fail)throw Error('disk full');});
 // State alone is a real observed transition, even before typed admission.
 fail=true;assert.doesNotThrow(()=>f.host.receive({method:'mc.state',params:{body,data:{}}},'current'));
 await assert.rejects(f.host.flush(),/disk full/);assert.deepEqual(f.sent,[]);
});
for(const reject of [false,true])test(`closed transfer ignores late ${reject?'rejection':'receipt'} without extending tape`,async t=>{
 const dir=mkdtempSync(join(tmpdir(),'transfer-late-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));let c,settle;
 const h=new SmallJobsHost({body,claim,context:()=>({custody:'current',owner:'p_owner',ops:['mc.goto','mc.give','mc.stop'],pos:{x:0,y:78,z:0},deadline_s_max:10}),observeTransition(e,b,o){c??=new StoryCapture(join(dir,'tape'),{body,mind:'small-jobs-product',initialMemory:b});assert.deepEqual(c.advance(e),o);},deliver(a){return new Promise((res,rej)=>{settle=()=>reject?rej(Error('late')):res({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code:'arrived',evidence:{pos:{x:0,y:78,z:0}}}});});}});
 h.start({kind:'give',params:{item:'minecraft:cobblestone',count:16}});h.close();c.finish();const info=c.info();settle();await tick();assert.deepEqual(c.info(),info);
});
