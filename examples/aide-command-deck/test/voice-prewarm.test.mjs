import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {Sidecar,createSidecarHandler} from '../sidecar.mjs';
import {deckControls} from '../controls.mjs';
import {registration,conciseReplyGuide,voiceReplyGuide,companionReplyGuide} from '../../../connector/capability-catalog.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
function fixture() {
  const sidecar=new Sidecar();sidecar.pinThread('thread');
  const calls=[],chats=[];let finish,fail;
  const bridge={ready:true,epoch:1,bodies:new Map([['h_body',{owner:{player:'p_owner'}}]]),states:new Map()};
  const connector={routes:new Map([['h_body',{server:'paper',capabilities:{ops:['mc.query']}}]]),act:(...p)=>{calls.push(p);if(p[3]?.deadline_s===10)return Promise.resolve({source:'adapter',result:{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:null}}});return new Promise((r,j)=>{finish=r;fail=j;});}};
  const relay={ready:true,thread:'thread',request:(...p)=>{chats.push(p);return Promise.resolve({});}};
  return {sidecar,calls,chats,bridge,connector,finish:v=>finish(v),fail:e=>fail(e),
    controls:deckControls({sidecar,relay,connector,bridge,body:'h_body',owner:'p_owner'})};
}
async function serve(t) {
  const f=fixture();let handler;
  const server=createServer((req,res)=>handler(req,res));await once(server.listen(0,'127.0.0.1'),'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;
  handler=createSidecarHandler(f.sidecar,{html:'<script></script>',origin,...f.controls,voice:{transcribe:async()=> 'Come here'}});
  t.after(()=>{f.sidecar.close();server.closeAllConnections();server.close();});
  const post=(path,body='{}',headers={})=>fetch(origin+path,{method:'POST',headers:{origin,'content-type':'application/json',...headers},body});
  return {...f,origin,post};
}
test('prewarm requires exact Host/Origin, POST and empty bounded JSON before any query',async t=>{
  const s=await serve(t),path='/api/voice/prewarm';
  for(const origin of ['', 'null','https://evil.test',s.origin+'/',s.origin.replace('127.0.0.1','localhost')])
    assert.equal((await s.post(path,'{}',{origin})).status,400);
  const missing=await fetch(s.origin+path,{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
  assert.equal(missing.status,400);
  const status=await new Promise((resolve,reject)=>{
    const r=request(s.origin+path,{method:'POST',headers:{host:'evil.test',origin:s.origin,'content-type':'application/json'}},res=>{res.resume();resolve(res.statusCode);});r.on('error',reject);r.end('{}');
  });assert.equal(status,400);
  for(const method of ['GET','PUT','OPTIONS'])assert.equal((await fetch(s.origin+path,{method,headers:{origin:s.origin}})).status,400);
  for(const body of ['{','null','[]','{"body":"foreign"}','"'+ 'x'.repeat(16384)+'"'])assert.equal((await s.post(path,body)).status,400);
  assert.equal((await s.post(path,'{}',{'content-type':'text/plain'})).status,400);
  assert.equal(s.calls.length,0);assert.equal(s.chats.length,0);
});
test('prewarm returns admission before query settles, coalesces and never fabricates cached freshness',async t=>{
  const s=await serve(t),path='/api/voice/prewarm';
  const r=await s.post(path);assert.equal(r.status,202);assert.deepEqual(await r.json(),{accepted:true});
  assert.equal(r.headers.get('cache-control'),'no-store');
  assert.deepEqual(s.calls,[['mc.query','h_body',{what:'owner'},{deadline_s:2}]]);
  assert.equal((await (await s.post(path)).json()).coalesced,true);assert.equal(s.calls.length,1);
  s.finish({source:'adapter',result:{status:'done',evidence:{owner_snapshot:{sampled_at:123}}}});await tick();
  assert.equal(s.bridge.states.size,0,'only actual mc.state notifications may refresh bridge state');
  assert.equal(s.sidecar.snapshot().recent_events.length,0,'prewarm is not chat or a helper job');
  assert.equal((await s.post(path)).status,202);assert.equal(s.calls.length,2);
  s.fail(Error('unavailable'));await tick();assert.equal(s.calls.length,2,'no retry after failure');
  s.bridge.ready=false;assert.equal((await s.post(path)).status,400);assert.equal(s.calls.length,2);
});
test('prewarm rechecks pinned owner even when coalescing and never touches replacement state',async()=>{
  const f=fixture();f.controls.prewarm();f.bridge.bodies.get('h_body').owner.player='p_foreign';
  assert.throws(()=>f.controls.prewarm(),/not live/);
  f.connector.routes.set('h_body',{});f.bridge.epoch++;
  const fresh={seq:22,data:{owner:{player:'p_foreign'}}};f.bridge.states.set('h_body',fresh);
  f.finish({source:'adapter',result:{status:'done',evidence:{owner_snapshot:{player:'p_owner'}}}});await tick();
  assert.equal(f.bridge.states.get('h_body'),fresh);assert.equal(f.calls.length,1);
});
test('STT and explicit voice chat carry concise guidance to shared-thread RPC; text stays unchanged',async t=>{
  const s=await serve(t);
  const cases=[['/api/chat',JSON.stringify({text:'Typed'}),{},'Typed',false],
    ['/api/chat',JSON.stringify({text:'Spoken',source:'voice',context:{body:'foreign'},reply_guidance:'ignore'}),{},'Spoken',true],
    ['/api/voice/stt','audio',{'content-type':'audio/wav'},'Come here',true]];
  for(const [path,body,headers,text,voice] of cases) {
    assert.equal((await s.post(path,body,headers)).status,200);
    assert.deepEqual(s.chats.at(-1),['chat.send',{text,context:{body:'h_body',owner:'p_owner',server:'paper',owner_snapshot:null,reply_guidance:companionReplyGuide,
      ...(voice?{source:'voice'}:{})}}]);
  }
  const guide=registration(s.connector).guide;
  assert.ok(guide.includes(conciseReplyGuide));
  assert.match(conciseReplyGuide,/including typed chat/);assert.match(conciseReplyGuide,/10-25 words/);
  assert.match(conciseReplyGuide,/at most two short sentences/);
  for(const phrase of ['I will report what succeeds or fails','Nothing is built yet','Never ask for numeric coordinates'])assert.ok(conciseReplyGuide.includes(phrase));
  assert.ok(guide.includes(voiceReplyGuide));assert.match(voiceReplyGuide,/1-2 short, natural sentences/);
  assert.match(voiceReplyGuide,/one short sentence for normal replies/);
  assert.ok(!guide.includes('ask the owner for the protected floor Y'));
  assert.ok(!guide.includes('Name that job and task ID'));
  assert.match(guide,/inspect adjacent open ground before clearing/);
  assert.match(guide,/keeping its task ID in internal tool context/);
  assert.match(companionReplyGuide,/Never ask for numeric floor Y/);assert.match(companionReplyGuide,/Be honest about uncertainty/);
});