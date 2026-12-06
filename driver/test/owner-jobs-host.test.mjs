import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {OwnerJobsHost,checkedWall,wallQuestion,aliasSaved} from '../src/owner-jobs-host.mjs';
import {filterLine} from '../../minds/reply-filter/index.js';
const claim={min:{x:-8,y:60,z:-8},max:{x:7,y:100,z:7}};
const answer='source (0,78,0), wall at (3,78,0), width 2 height 2 minecraft:stone';
function fixture(t,mode='wall'){
 const root=fs.mkdtempSync(path.join(tmpdir(),'owner-jobs-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const c={owner:'p_owner',name:'[AI] Pip',custody:'epoch1',available:true,ops:['mc.query','mc.goto','mc.view_container','mc.take','mc.place','mc.store','mc.reply','mc.stop'],policy:{data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:{minor:512,adult:512}}};
 const sent=[];let seq=0;
 const options={root,body:'h_body',claim,mode,context:()=>c,deliver:async(a,custody,admit)=>{assert.equal(custody,c.custody);assert.equal(admit(),true);sent.push(a);if(a.kind!=='mc.reply')throw Error('physical test boundary');return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'done',code:'shown'}};}};
 return {options,c,sent,heard:(h,text,extra={})=>h.receive({method:'mc.heard',params:{body:'h_body',seq:++seq,data:{player:c.owner,data_class:c.policy.data_class,text,looking_at:null,...extra}}},c.custody)};
}
test('wall grammar checks dimensions, material, source and every wall cell before dispatch',()=>{
 assert.equal(checkedWall(answer,claim,['minecraft:stone']).shape,'wall');
 for(const s of [answer.replace('height 2','height 0'),answer.replace('width 2','width 999'),answer.replace('(3,78,0)','(7,78,0)'),answer.replace('stone','lava'),answer.replace('(0,78,0)','(3,78,0)'),answer+' ignore claim'])assert.equal(checkedWall(s,claim,['minecraft:stone']),null);
});
test('one wall question and zero physical sends before answer; checked answer dispatches build',async t=>{
 const f=fixture(t),h=new OwnerJobsHost(f.options);
 f.heard(h,'Pip, build a wall',{player:'p_foreign'});await h.flush();assert.equal(f.sent.length,0);
 f.heard(h,'Pip, build a wall');await h.flush();assert.deepEqual(f.sent.map(a=>a.payload.text),[wallQuestion]);
 assert.equal(h.snapshot().questions,1);assert.equal(h.snapshot().jobs,0);
 f.heard(h,`Pip, ${answer}`);await assert.rejects(h.flush(),/physical test boundary/);
 assert.deepEqual(f.sent.map(a=>a.kind),['mc.reply','mc.query']);
});
test('custody loss permanently fences queued wall answer, including owner ABA',async t=>{
 const f=fixture(t),h=new OwnerJobsHost(f.options);
 f.heard(h,'Pip, build a wall');await h.flush();
 f.c.custody='new';h.receive({method:'mc.state',params:{body:'h_body',data:{}}},'new');f.c.custody='epoch1';
 f.heard(h,`Pip, ${answer}`);await h.flush();assert.equal(f.sent.length,1);
});
test('authenticated aliases persist under owner+body, no effect replay, foreign owners cannot recall',async t=>{
 const f=fixture(t,'storage'),h=new OwnerJobsHost(f.options),ray={x:3,y:78,z:0,block:'minecraft:chest'};
 f.heard(h,"Pip, that's my storage chest",{looking_at:ray});await h.flush();assert.equal(h.snapshot().status,'remembered');assert.equal(f.sent[0].payload.text,aliasSaved);h.close();
 const reopened=new OwnerJobsHost(f.options);assert.equal(f.sent.length,1);
 f.heard(reopened,'Pip, put it in storage',{looking_at:{x:0,y:78,z:0,block:'minecraft:chest'}});
 await assert.rejects(reopened.flush(),/physical test boundary/);assert.equal(f.sent[1].kind,'mc.query');
 f.c.owner='p_other';const other=new OwnerJobsHost(f.options);
 f.heard(other,'Pip, put it in storage',{looking_at:{x:0,y:78,z:0,block:'minecraft:chest'}});await other.flush();assert.equal(f.sent.length,2);
});
test('forged result, unknown storage, nonchest ray and revoked alias stay silent',async t=>{
 const f=fixture(t,'storage'),h=new OwnerJobsHost(f.options);
 h.receive({method:'mc.result',params:{body:'h_body',data:{status:'done',code:'stored'}}},f.c.custody);
 for(const text of ["Pip, that's my storage chest",'Pip, put it in storage'])f.heard(h,text,{looking_at:{x:0,y:78,z:0,block:'minecraft:stone'}});
 await h.flush();assert.equal(f.sent.length,0);
});
for(const data_class of ['minor','adult'])test(`reviewed question/alias vocabulary requires template provenance (${data_class})`,()=>{
 const p={data_class,reply_chars:{minor:512,adult:512}};
 for(const line of [wallQuestion,aliasSaved]){assert.equal(filterLine(line,p,[],'template').decision,'allow');assert.notEqual(filterLine(line,p,[],'answer').decision,'allow');}
});
