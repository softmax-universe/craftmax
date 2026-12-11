import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {builderActivity,slowActivity,correlateToolActivity,correlateBusActivity,attributePublisher,classifyStreamItem} from '../activity.mjs';
import {builderDetail} from '../factory.mjs';
import {Sidecar,observeController} from '../sidecar.mjs';
const at='2026-12-09T00:00:00.000Z';
const later='2026-12-09T00:00:00.125Z';
const adapter=(status='done',code)=>({source:'adapter',result:{status,code,evidence:{changed:[{x:1,y:2,z:3}],skipped:[{x:2,y:2,z:3}],private:'PRIVATE'}}});
const innerStart=(id='call',args={},session='s',name='aide_act')=>({session,record:{timestamp:at,message:{role:'assistant',content:[
 {type:'thinking',thinking:'PRIVATE'}, {type:'toolCall',id,name,arguments:args}]}}});
const innerResult=(id='call',value=adapter(),session='s')=>({session,record:{timestamp:later,message:{role:'toolResult',toolCallId:id,
 content:[{type:'text',text:JSON.stringify(value)}]}}});
const bus=(publisher,id,type,params,time=at)=>({type:'bus',time,data:{publisher,event:{id,type,params}}});
const record=(message,session='s')=>({session,record:{timestamp:at,message}});
const start=(id,name='mc.query')=>record({role:'assistant',content:[{type:'toolCall',id,name,arguments:{private:'args'}}]});
const result=(id,isError=false)=>record({role:'toolResult',toolCallId:id,toolName:'mc.query',isError,content:[{type:'text',text:'private result'}]});

test('unpacked aide_act and aide_pull preserve public args, inner receipt and correlation',()=>{
 const records=[innerStart('call',{actuator:'mc_fill_area',args:{body:'h_pip',args:{x:1,y:2,z:3,x2:2,y2:2,z2:3,block:'minecraft:stone',password:'PRIVATE'}}}),
  innerResult('call',{request_id:'wire-1',result:{value:adapter()}}),
  innerStart('read',{sensor:'mc_query',args:{body:'h_pip',what:'inventory'}},'s','aide_pull'),
  innerResult('read',{value:{inventory:['PRIVATE']}})];
 const frozen=JSON.stringify(records),rows=correlateToolActivity(records,{publisher:'factory/builder/task-1'});
 assert.equal(JSON.stringify(records),frozen);
 assert.deepEqual(rows[0],{publisher:'factory/builder/task-1',worker:'factory/builder/task-1',task_id:'task-1',origin:'builder',
  tool:'aide_act',id:'call',correlation_id:'wire-1',at,op:'mc.fill_area',body:'h_pip',
  args:{x:1,y:2,z:3,x2:2,y2:2,z2:3,block:'minecraft:stone'},status:'done',code:null,latency_ms:125,
  kind:'op',changed_count:1,skipped_count:1,result_at:later});
 assert.equal(rows[1].op,'mc.query');assert.deepEqual(rows[1].args,{what:'inventory'});
 assert.equal(rows[1].kind,'tool');assert.equal(rows[1].status,'unknown');
 assert.doesNotMatch(JSON.stringify(rows),/PRIVATE|password|inventory":\[/);
 const projected=builderActivity(records,{publisher:'factory/builder/task-1'});
 assert.deepEqual(projected.tool_activity,rows);
});
test('opaque provider call IDs preserve pipe-separated response item IDs and correlate receipts',()=>{
 for(const id of ['call_provider123|fc_response456','task-123','call_AIza123|fc_456',
  'action=17','action@17','ação 17','call_'+ 'x'.repeat(200)]) {
  const records=[innerStart(id,{actuator:'mc_place'}),innerResult(id,adapter('rejected','not_in_claim'))];
  const rows=correlateToolActivity(records,{publisher:'speaker'});
  assert.equal(rows.length,1);assert.equal(rows[0].id,id);
  assert.equal(rows[0].correlation_id,id);assert.equal(rows[0].status,'rejected');
  assert.equal(rows[0].code,'not_in_claim');assert.equal(rows[0].latency_ms,125);
  const wire=correlateBusActivity([bus('speaker','start','act',{request_id:id,actuator:'mc_place',correlation_id:id}),
   bus('adapter','end','answered',{request_id:id,result:adapter('rejected','not_in_claim')},later)]);
  assert.equal(wire.length,1);assert.equal(wire[0].id,id);assert.equal(wire[0].correlation_id,id);
  assert.equal(wire[0].status,'rejected');assert.equal(wire[0].code,'not_in_claim');
  const direct=correlateBusActivity([{type:'action.start',time:at,data:{id,correlation_id:id,op:'mc.place'}},
   {type:'action.result',time:later,data:{id,receipt:adapter()}}]);
  assert.equal(direct[0].id,id);assert.equal(direct[0].status,'done');
 }
 for(const id of ['sk-private','ghp_private','a\ncontrol','x'.repeat(513)]) {
  assert.deepEqual(correlateToolActivity([innerStart(id)]),[]);
  assert.deepEqual(correlateBusActivity([bus('speaker','start','act',{request_id:id})]),[]);
 }
});

test('receipt failures, session reuse, duplicate results and incomplete windows stay honest',()=>{
 const rows=correlateToolActivity([innerResult('orphan'),
  innerStart('same',{actuator:'mc_place'},'a'),innerStart('same',{actuator:'mc_dig'},'b'),
  innerResult('same',{result:adapter('rejected','not_in_claim')},'a'),innerResult('same',adapter(),'a'),
  innerStart('rpc',{}),innerResult('rpc',{error:{code:-32000,message:'PRIVATE',data:{code:'out_of_reach'}},result:adapter()}),
  innerStart('ack',{}),innerResult('ack',{status:'done',evidence:{changed:[1]}})]);
 assert.equal(rows.length,4);assert.equal(rows[0].status,'rejected');assert.equal(rows[0].code,'not_in_claim');
 assert.equal(rows[1].status,'pending');assert.equal(rows[1].latency_ms,null);
 assert.equal(rows[2].status,'failed');assert.equal(rows[2].code,'out_of_reach');assert.equal(rows[2].changed_count,undefined);
 assert.equal(rows[3].status,'unknown');assert.equal(rows[3].changed_count,undefined);
 assert.doesNotMatch(JSON.stringify(rows),/PRIVATE/);
 const rpc=correlateToolActivity([innerStart('error'),innerResult('error',{error:{code:-32000,message:'PRIVATE'}})])[0];
 assert.equal(rpc.code,-32000);assert.equal(rpc.status,'failed');
});
test('adapter timeouts remain terminal with partial changes in transcript and bus projections',()=>{
 const receipt=adapter('timed_out','deadline');
 const tool=correlateToolActivity([innerStart('timeout',{actuator:'mc_fill_area'}),innerResult('timeout',{result:{value:receipt}})])[0];
 const wire=correlateBusActivity([bus('speaker','start','act',{request_id:'timeout',actuator:'mc_fill_area'}),
  bus('adapter','end','answered',{request_id:'timeout',result:receipt},later)])[0];
 for(const row of [tool,wire]) {
  assert.equal(row.status,'timed_out');assert.equal(row.code,'deadline');
  assert.equal(row.changed_count,1);assert.equal(row.skipped_count,1);assert.equal(row.latency_ms,125);
 }
 const naked=correlateToolActivity([innerStart('naked'),innerResult('naked',{status:'timed_out'})])[0];
 assert.equal(naked.status,'unknown');assert.equal(naked.changed_count,undefined);
});
test('publisher identities and stream filters distinguish chat, ops, tools and HUD',()=>{
 assert.deepEqual(attributePublisher('speaker'),{publisher:'speaker',worker:'speaker',task_id:null,origin:'speaker'});
 assert.equal(attributePublisher('deck').origin,'deck');assert.equal(attributePublisher('factory/builder/t1').task_id,'t1');
 assert.equal(attributePublisher('factory/builder/../secret').origin,'unknown');
 for(const type of ['user','assistant','cogent','shown','delegation'])assert.equal(classifyStreamItem({type,op:'mc.place'}),'chat');
 for(const op of ['mc.query','mc.recipe','mc.build_status','mc.clear_status','memory.read','task_create','verdict','finish'])
  assert.equal(classifyStreamItem({op}),'tool');
 for(const op of ['mc.goto','mc.fill_area','mc.stop'])assert.equal(classifyStreamItem({op}),'op');
 assert.equal(classifyStreamItem({type:'hud.update'}),'hud');
 assert.equal(classifyStreamItem({type:'presence.update',data:{milestoneText:'Done'}}),'hud');
});
test('bus publisher attribution, direct reflex namespace and delta replay dedupe',()=>{
 const request={request_id:'r1',actuator:'mc_place',args:{body:'h_pip',x:1,y:2,z:3,block:'stone',private:'PRIVATE'}};
 const events=[bus('factory/builder/t1','e1','act',request),bus('factory/builder/t1','e1','act',request),
  bus('adapter','e2','answered',{request_id:'r1',result:adapter('rejected','busy')},later),
  bus('speaker','e3','pull',{request_id:'r2',sensor:'mc_query',args:{what:'inventory'}}),
  {type:'action.start',time:at,data:{id:'r1',op:'mc.goto',body:'h_pip',args:{x:5,y:6,z:7}}},
  {type:'action.result',time:later,data:{id:'r1',receipt:adapter(),latency_ms:125}}];
 const original=JSON.stringify(events),rows=correlateBusActivity(events);
 assert.equal(JSON.stringify(events),original);assert.equal(rows.length,3);
 assert.equal(rows[0].origin,'builder');assert.equal(rows[0].task_id,'t1');assert.equal(rows[0].code,'busy');assert.equal(rows[0].latency_ms,125);
 assert.equal(rows[1].origin,'speaker');assert.equal(rows[1].kind,'tool');
 assert.equal(rows[2].origin,'deck');assert.equal(rows[2].op,'mc.goto');assert.equal(rows[2].status,'done');
 assert.doesNotMatch(JSON.stringify(rows),/PRIVATE/);
 // Existing Sidecar frames are valid inputs; correlation itself must not attach a chat message ID.
 const s=new Sidecar();s.pinThread('t');const observe=observeController(s);
 observe({kind:'event',name:'factory/builder/t1',event:events[0].data.event});
 observe({kind:'event',name:'adapter',event:events[2].data.event});
 const frames=s.snapshot().recent_events;
 const correlated=correlateBusActivity(frames);
 assert.equal(correlated.length,1);assert.equal(correlated[0].origin,'builder');
 assert.equal(correlated[0].changed_count,1);assert.equal(correlated[0].code,'busy');
 const tail=correlateBusActivity(frames.filter(frame=>frame.type==='action.result'));
 // #200 preserves publisher custody on action mirrors even without their bus start.
 assert.equal(tail.length,1);assert.equal(tail[0].origin,'builder');
 assert.equal(tail[0].task_id,'t1');
 assert.equal(tail[0].status,'rejected');assert.equal(tail[0].body,'h_pip');
 // Legacy mirrors without explicit custody must remain unknown, not Deck reflexes.
 const unattributed=correlateBusActivity(frames.filter(frame=>frame.type==='action.result')
  .map(frame=>({...frame,data:{...frame.data,publisher:undefined}})));
 assert.equal(unattributed[0].origin,'unknown');
 assert.ok(rows.every(row=>!('message_id' in row)));
});
test('spatial operation arguments preserve bounded vectors and material lists, never arbitrary nested data',()=>{
 const min={x:1,y:2,z:3,private:'PRIVATE'},max={x:4,y:5,z:6},size={x:4,y:4,z:4,token:'PRIVATE'};
 const records=[innerStart('goto',{actuator:'mc_goto',args:{x:1,y:2,z:3,r:8,private:'PRIVATE'}}),
  innerStart('clear',{actuator:'mc_clear',args:{min,max,floor:1,blocks:['minecraft:dirt','sk-secret'],private:{x:1}}}),
  innerStart('blueprint',{actuator:'mc_blueprint',args:{x:1,y:2,z:3,shape:'floor',size,block:'minecraft:stone'}}),
  innerStart('bounded',{actuator:'mc_clear',args:{blocks:Array(100).fill('minecraft:dirt'),min:{x:Infinity,y:'PRIVATE'}}})];
 const rows=correlateToolActivity(records);
 assert.deepEqual(rows[0].args,{x:1,y:2,z:3,r:8});
 assert.deepEqual(rows[1].args,{min:{x:1,y:2,z:3},max,floor:1,blocks:['minecraft:dirt']});
 assert.deepEqual(rows[2].args,{x:1,y:2,z:3,shape:'floor',size:{x:4,y:4,z:4},block:'minecraft:stone'});
 assert.equal(rows[3].args.blocks.length,64);assert.equal(rows[3].args.min,undefined);
 assert.doesNotMatch(JSON.stringify(rows),/PRIVATE|private|sk-secret/);
});
test('tool and bus windows retain at most 64 entries per worker',()=>{
 const records=Array.from({length:80},(_,i)=>innerStart('c'+i,{actuator:'mc_place'}));
 const tools=correlateToolActivity(records);assert.equal(tools.length,64);assert.equal(tools[0].id,'c16');
 const events=['speaker','factory/builder/t1','deck'].flatMap(p=>Array.from({length:80},(_,i)=>
  bus(p,p+i,'act',{request_id:p+i,actuator:'mc_place'})));
 const rows=correlateBusActivity(events);assert.equal(rows.length,192);
 for(const p of ['speaker','factory/builder/t1','deck'])assert.equal(rows.filter(row=>row.publisher===p).length,64);
});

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
