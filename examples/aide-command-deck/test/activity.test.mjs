import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {builderActivity,slowActivity,correlateToolActivity,correlateBusActivity,attributePublisher,classifyStreamItem} from '../activity.mjs';
import {builderDetail} from '../factory.mjs';
import {Sidecar,observeController} from '../sidecar.mjs';
const at='2026-12-09T00:00:00.000Z';
const record=(message,session='s')=>({session,record:{timestamp:at,message}});
const start=(id,name='mc.query')=>record({role:'assistant',content:[{type:'toolCall',id,name,arguments:{private:'args'}}]});
const result=(id,isError=false)=>record({role:'toolResult',toolCallId:id,toolName:'mc.query',isError,content:[{type:'text',text:'private result'}]});

test('builder public activity is bounded, session-scoped, and counts receipts without exposing private fields',()=>{
 const records=[record({role:'assistant',content:[{type:'thinking',thinking:'PRIVATE'},{type:'text',text:'Surveying '.repeat(100)}]}),start('a'),result('a'),result('a'),start('b'),result('b',true),start('c')];
 const a=builderActivity(records,{phase:'verify',started_at:at});
 assert.equal(a.phase,'verify');assert.equal(a.started_at,at);assert.equal(a.last_event_at,at);
 assert.deepEqual(a.counts,{succeeded:1,failed:1,pending:1,scope:'recorded window'});
 assert.equal(a.last_thought.length,240);assert.equal(a.last_tool,'mc.query');
 assert.doesNotMatch(JSON.stringify(a),/PRIVATE|private result|private|arguments/);
 const b=builderActivity(Array.from({length:20},(_,i)=>start(String(i))));
 assert.equal(b.activity_tail.length,8);assert.ok(JSON.stringify(b).length<3000);
 const c=builderActivity([start('same'),{...start('same'),session:'other'},result('same')]);
 assert.equal(c.counts.pending,1);assert.equal(c.counts.succeeded,1);
});
test('orphan results are recorded and truncated windows are explicitly partial',()=>{
 const a=builderActivity([result('outside',true)],{phase:'work',truncated:true});
 assert.equal(a.counts.failed,1);assert.equal(a.last_tool,'mc.query');assert.equal(a.activity_tail[0].status,'failed');
 assert.match(a.counts.scope,/partial.*truncated/);assert.equal(a.truncated,true);
});
test('slow loop successive identical starts remain distinct and freshness advances',()=>{
 const a=slowActivity(null,{busy:true,activity:'Using read'},1000);
 const b=slowActivity(a,{busy:true,activity:'Using read'},2000);
 assert.equal(b.activity_tail.length,2);assert.equal(b.last_event_at,new Date(2000).toISOString());
 assert.equal(b.started_at,new Date(1000).toISOString());assert.equal(b.counts,null);
 assert.equal(slowActivity(b,{busy:false},3000).phase,'ended');
});
test('actual cogent notices add public summaries; dual-source delivery pairs only duplicates',()=>{
 const s=new Sidecar();s.pinThread('t');const observe=observeController(s);
 const notice=(method,params)=>({method,params:{thread:'t',...params}});
 const n=notice('chat.state',{busy:true,activity:'Using read'});
 const deliver=id=>observe({kind:'event',name:'speaker',event:{id,type:n.method,params:n.params}});
 deliver('a');s.notice(n);assert.equal(s.snapshot().status.live_activity.activity_tail.length,1);
 deliver('b');s.notice(n);assert.equal(s.snapshot().status.live_activity.activity_tail.length,2);
 for(let i=0;i<10;i++)s.notice(n);
 assert.equal(s.snapshot().status.live_activity.activity_tail.length,8);
 s.notice(notice('chat.message',{message:{role:'cogent',seq:1,text:'Checking nave walls'}}));
 assert.equal(s.snapshot().status.live_activity.last_thought,'Checking nave walls');
 s.notice(notice('chat.message',{message:{role:'user',seq:2,text:'not a thought'}}));
 s.notice({method:'chat.message',params:{thread:'foreign',message:{role:'cogent',text:'foreign secret'}}});
 assert.equal(s.snapshot().status.live_activity.last_thought,'Checking nave walls');
 s.notice(notice('chat.state',{busy:false}));s.notice(notice('chat.state',{busy:true}));
 assert.equal(s.snapshot().status.live_activity.activity_tail.length,0);
});
test('factory projects live sessions and reports oversized records instead of claiming a complete empty window',()=>{
 const root=mkdtempSync(join(tmpdir(),'deck-activity-'));
 try {
  const data=join(root,'data/factory/builder/task');mkdirSync(join(data,'sessions'),{recursive:true});
  writeFileSync(join(data,'state.json'),JSON.stringify({loop:{phase:'work'}}));
  const path=join(data,'sessions/a.jsonl'), header={type:'session',timestamp:at};
  const write=records=>writeFileSync(path,[header,...records.map(r=>r.record)].map(JSON.stringify).join('\n')+'\n');
  write([start('a'),result('a')]);
  const a=builderDetail(root,{id:'task',status:'running'}).live_activity;
  assert.equal(a.started_at,at);assert.equal(a.last_tool,'mc.query');assert.equal(a.counts.succeeded,1);
  for(const role of ['toolResult','assistant']) {
   write([start('a'),record({role,toolCallId:'a',content:[{type:'text',text:'x'.repeat(40000)}]})]);
   const b=builderDetail(root,{id:'task',status:'running'}).live_activity;
   assert.equal(b.truncated,true);assert.match(b.counts.scope,/partial.*truncated/);
   assert.ok(JSON.stringify(b).length<1000);
  }
  write([start('a'),record({role:'assistant',content:[{type:'text',text:'x'.repeat(40000)}]}),result('a')]);
  const c=builderDetail(root,{id:'task',status:'running'}).live_activity;
  assert.equal(c.counts.succeeded,1);assert.equal(c.last_tool,'mc.query');assert.equal(c.truncated,true);
 }finally{rmSync(root,{recursive:true,force:true});}
});
