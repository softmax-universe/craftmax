import test from 'node:test';
import assert from 'node:assert/strict';
import {Sidecar,sanitize,createSidecarHandler} from '../sidecar.mjs';
import {createTrace,traceMarkdown,observeTraceConnector,ownerTraceConnector} from '../trace.mjs';
import {Connector} from '../../../connector/index.mjs';
import {endpoint,until,bodyId} from '../../../connector/test/endpoint.mjs';
import {redactor} from '../../../connector/security.mjs';

function request(sidecar,url,headers={},method='GET') {
  const handler=createSidecarHandler(sidecar,{html:'<script></script>',origin:'http://127.0.0.1:25800'});
  const res={writeHead(code,headers){this.code=code;this.headers=headers;},end(text){this.text=text;}};
  return handler({url,method,headers:{host:'127.0.0.1:25800',...headers}},res).then(()=>res);
}
test('real Connector socket captures non-Controller commands and authoritative/local receipts without replay',async t=>{
  const e=await endpoint(t,{bodies:[bodyId(1)],hold:true});
  const sidecar=new Sidecar(), observer=observeTraceConnector(sidecar,bodyId(1));
  const connector=new Connector({servers:[e.config],log:observer.log});
  connector.on('action-outcome',v=>observer.outcome(redactor([...connector.credentials])(v)));
  t.after(()=>connector.stop());connector.start();await until(()=>connector.routes.size===1);
  const first=connector.act('mc.stop',bodyId(1));await until(()=>e.applications.length===1);
  e.respond(e.latest,e.applications[0]);assert.equal((await first).source,'adapter');
  const rows=sidecar.trace.entries();assert.equal(rows.length,2);assert.equal(rows[0].id,e.applications[0].id);
  assert.deepEqual(rows[0].args,{});assert.equal(rows[1].source,'adapter');assert.equal(rows[1].receipt.id,rows[0].id);
  connector.stop();assert.equal((await connector.act('mc.stop',bodyId(1))).source,'local');
  assert.equal(sidecar.trace.entries().at(-1).source,'local');assert.equal(e.applications.length,1);
});
test('selection-aware Connector trace retains new helper receipts and late old pending outcomes',()=>{
  const s=new Sidecar();let body='h_pip';const observer=observeTraceConnector(s,()=>body);
  const send=(id,target)=>observer.log({direction:'to_adapter',message:{id,method:'mc.query',params:{body:target,args:{what:'inventory'}}}});
  const result=(id,target)=>observer.outcome({id,body:target,op:'mc.query',source:'adapter',result:{status:'done',code:'queried'}});
  send('old','h_pip');body='h_dot';send('new','h_dot');send('foreign','h_other');
  result('old','h_pip');result('new','h_dot');result('foreign','h_other');
  const rows=s.trace.entries();
  assert.deepEqual(rows.map(r=>[r.id,r.body,r.phase]),[
    ['old','h_pip','dispatch-attempt'],['new','h_dot','dispatch-attempt'],
    ['old','h_pip','result'],['new','h_dot','result'],
  ]);
});
test('owner trace captures a real Connector refusal before dispatch', async t => {
  const body = bodyId(1);
  const e = await endpoint(t, {bodies: [body], hold: true});
  const sidecar = new Sidecar();
  const observer = ownerTraceConnector(sidecar, target => target === body ? connector.routes.get(target) : undefined);
  const connector = new Connector({servers: [e.config], log: observer.log});
  connector.on('action-outcome', value => observer.outcome(redactor([...connector.credentials])(value)));
  t.after(() => connector.stop());
  connector.start();
  await until(() => connector.routes.has(body));

  const refusal = await connector.act('mc.follow', body, {seconds: 'invalid'});
  assert.equal(refusal.source, 'local');
  assert.equal(refusal.result.code, 'bad_args');
  assert.equal(e.applications.length, 0);
  const trace = sidecar.traceSnapshot();
  assert.deepEqual(trace.entries.map(row => [row.id, row.body, row.op, row.phase, row.source, row.code]),
    [[refusal.id, body, 'mc.follow', 'result', 'local', 'bad_args']]);
  assert.equal(trace.entries[0].duration_ms, undefined);
  assert.equal(trace.entries[0].changed, undefined);
  assert.equal(trace.entries[0].skipped, undefined);
  assert.match(traceMarkdown(trace), /result source=local .*code=bad_args/);
});
test('trace ring bounds count and UTF-8 JSON bytes, omits oversize payloads, clones snapshots',()=>{
  const trace=createTrace({sanitize,limit:3,maxBytes:512});
  for(let n=0;n<20;n++)trace.append('hud',{text:'🧱'.repeat(30),n});
  let rows=trace.entries();assert.ok(rows.length<=3);assert.ok(Buffer.byteLength(JSON.stringify(rows))<=512);
  assert.equal(rows.at(-1).seq,20);rows[0].text='mutated';assert.notEqual(trace.entries()[0].text,'mutated');
  trace.append('error',{message:'a'.repeat(1000)});assert.equal(trace.entries().at(-1).truncated,true);
  assert.ok(Buffer.byteLength(JSON.stringify(trace.entries()))<=512);
  for(const limit of [0,2001,NaN])assert.throws(()=>createTrace({sanitize,limit}));
});
test('interleaves accepted user/voice messages, replies, HUD, commands, tasks and errors; dedupes polls/history',()=>{
  const s=new Sidecar();s.pinThread('thread');
  const user={thread:'thread',id:'m1',role:'user',text:'Build it',source:'voice'};
  s.emit('chat.message',user);s.emit('chat.message',user);
  s.emit('chat.message',{thread:'thread',id:'m2',role:'assistant',text:'On it'});
  s.emit('hud.update',{text:'Building'});
  const observer=observeTraceConnector(s,'h_pip');
  observer.log({direction:'to_adapter',message:{id:'wire1',method:'mc.place',params:{body:'h_pip',args:{x:1,y:64,z:2,block:'minecraft:stone'}}}});
  s.emit('action.start',{id:'controller-id',op:'mc.place'}); // no double-counting
  observer.outcome({body:'h_pip',id:'wire1',op:'mc.place',source:'adapter',result:{status:'done',code:'placed',note:'ok',evidence:{changed:[{}],skipped:[]}}});
  const tasks={tasks:[{id:'t1',title:'Build',status:'running',loop:{phase:'act'}}],goals:[]};
  s.emit('task.update',tasks);s.emit('task.update',tasks);
  s.emit('state.update',{status:{busy:true,activity:'building',body:'h_pip'}});
  s.emit('state.update',{status:{busy:true,activity:'building',body:'h_pip'}});
  s.error('broken');
  const trace=s.traceSnapshot();assert.equal(trace.thread,'thread');assert.equal(trace.body,'h_pip');
  assert.deepEqual(trace.entries.map(e=>e.kind),['user','cogent','hud','action','action','task','task','error']);
  assert.deepEqual(trace.entries.map(e=>e.seq),[1,2,3,4,5,6,7,8]);
  assert.equal(trace.entries[4].changed,1);assert.equal(trace.entries[4].skipped,0);
  assert.ok(trace.entries[4].duration_ms>=0);
  const md=traceMarkdown(trace);assert.match(md,/Build it[\s\S]*On it[\s\S]*Building[\s\S]*mc.place/);
  assert.match(md,/source=adapter status=done code=placed changed=1 skipped=0 duration_ms=/);
  assert.match(md,/"block":"minecraft:stone"/);
});
test('redacts secrets in retained entries and both HTTP formats, refuses foreign chat',async()=>{
  process.env.TRACE_TEST_SECRET='private-value-123456';
  try {
    const s=new Sidecar();s.pinThread('thread');
    s.emit('chat.message',{thread:'thread',id:'m',role:'user',text:'private-value-123456 Bearer abcdefghijk token=other-value sk-abcdefghijk',password:'oops'});
    s.emit('chat.message',{thread:'foreign',id:'bad',role:'user',text:'FOREIGN CONTENT'});
    for(const url of ['/api/trace','/api/trace?format=md']) {
      const res=await request(s,url);assert.equal(res.code,200);assert.equal(res.headers['cache-control'],'no-store');
      assert.doesNotMatch(res.text,/private-value-123456|abcdefghijk|other-value|oops|FOREIGN CONTENT/);
      assert.match(res.text,/redacted/);
    }
    assert.doesNotMatch(JSON.stringify(s.trace.entries()),/private-value-123456|abcdefghijk|other-value|oops/);
  } finally {delete process.env.TRACE_TEST_SECRET;}
});
test('trace shares exact loopback Host/Origin checks, GET only, defaults to JSON',async()=>{
  const s=new Sidecar();
  for(const url of ['/api/trace','/api/trace?format=md']) {
    for(const headers of [{host:'evil.test'},{host:undefined},{origin:'http://evil.test'},{origin:'null'},{origin:'http://localhost:25800'}])assert.equal((await request(s,url,headers)).code,400);
    assert.equal((await request(s,url,{origin:'http://127.0.0.1:25800'})).code,200);
    assert.equal((await request(s,url,{},'DELETE')).code,400);
  }
  const res=await request(s,'/api/trace');assert.equal(res.headers['content-type'],'application/json');
  assert.deepEqual(Object.keys(JSON.parse(res.text)),['thread','body','entries']);
  assert.match((await request(s,'/api/trace?format=md')).headers['content-type'],/text\/markdown/);
});
test('local outcomes never invent authoritative mutation counts; pins body and preserves repeated commands',()=>{
  const s=new Sidecar(), o=observeTraceConnector(s,'h_pip');
  for(let n=0;n<2;n++) {
    o.log({direction:'to_adapter',message:{id:String(n),method:'mc.stop',params:{body:'h_pip',args:{}}}});
    o.outcome({id:String(n),op:'mc.stop',body:'h_pip',source:'local',result:{status:'cancelled',code:'disconnected',evidence:{changed:[{}]}}});
  }
  o.outcome({id:'other',body:'h_other',op:'mc.stop',source:'adapter',result:{status:'done'}});
  const rows=s.trace.entries();assert.equal(rows.length,4);assert.equal(rows[1].changed,undefined);assert.equal(rows[1].source,'local');
});
