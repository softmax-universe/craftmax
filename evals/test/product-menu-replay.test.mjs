import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {MenuHost} from '../../driver/src/mind-hosts.mjs';
import {requiredActs} from '../../minds/menu/index.js';
import {StoryCapture} from '../replay/story-capture.mjs';
import {readTape,replayMind} from '../replay/mind.mjs';

const body='h_product_menu',custody='current',owner='p_owner';
const clicked={method:'mc.clicked',params:{body,seq:1,data:{player:owner}}};
const options=()=>({body,claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},context:()=>({custody,owner,ops:['menu.open',...new Set(Object.values(requiredActs).flat())],policy:{data_class:'minor'}})});

test('private product menu transitions capture real dispatch continuation, not queued receipts',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'product-menu-replay-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'tape.jsonl');let capture;const sent=[];
 const host=new MenuHost({...options(),observeTransition(event,before,out){
  capture??=new StoryCapture(path,{body,mind:'helper-menu',initialMemory:before});
  assert.deepEqual(capture.advance(event),out);
 },async deliver(a){sent.push(a);return {kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code:'menu_opened'}};}});
 host.receive(clicked,custody);const memory=await host.flush();host.close();capture.finish();
 assert.equal(sent.length,1);assert.equal(sent[0].kind,'menu.open');assert.equal(memory.page.armed,true);
 const tape=readTape(path);assert.equal(tape.steps.length,2);assert.equal(tape.steps[1].event.kind,'mc.result');
 assert.deepEqual(replayMind(tape,{body}),{status:'passed',steps:2});
});

test('observer cannot alter private reducer inputs, outputs or dispatch via its return value',async()=>{
 const sent=[];
 const host=new MenuHost({...options(),observeTransition(event,before,out){
  event.payload.player='attacker';before.owner='attacker';out.actions[0]={kind:'mc.reply',payload:{text:'unsafe'}};
  return {actions:[{kind:'mc.reply',payload:{text:'unsafe'}}]};
 },async deliver(a){sent.push(a);return {kind:'host.suppressed'};}});
 host.receive(clicked,custody);await host.flush();host.close();
 assert.equal(sent.length,1);assert.equal(sent[0].kind,'menu.open');
});

for(const mode of ['throw','close','revoke'])test(`observer ${mode} fences effects before product dispatch`,async()=>{
 let sent=0,current=custody,host;
 host=new MenuHost({...options(),context:()=>({...options().context(),custody:current}),observeTransition(){
  if(mode==='throw')throw Error('capture failed');
  if(mode==='close')host.close();else current='revoked';
 },async deliver(){sent++;return {kind:'host.suppressed'};}});
 host.receive(clicked,custody);
 if(mode==='throw')await assert.rejects(host.flush(),/capture failed/);else await host.flush();
 assert.equal(sent,0);host.close();
});
