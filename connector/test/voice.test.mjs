import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,stat,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import WebSocket from 'ws';
import {Pairings,createVoiceSidecar,durableStore,allowedOrigin} from '../voice/sidecar.mjs';
import {initialMemory,step,heard,lines} from '../../minds/replies/index.js';
import {body,owner,context} from '../../evals/instructions/cases.mjs';
import {policy} from '../../evals/replies/run.mjs';

const origin='https://voice.example.test', token='test-only-adapter-credential-123456789';
const peer={readyState:WebSocket.OPEN};
const binding=()=>({body:`h_${randomUUID()}`,grant:randomUUID()});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function inbox(ws) {
  const messages=[],waiters=[];
  ws.on('message',d=>{const m=JSON.parse(d);if(waiters.length)waiters.shift()(m);else messages.push(m);});
  return ()=> messages.length?Promise.resolve(messages.shift()):new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('message timeout')),3000);waiters.push(m=>{clearTimeout(timer);resolve(m);});
  });
}
async function app(t,opts={}) {
  const a=await createVoiceSidecar({origins:[origin],adapterToken:token,persist:async()=>{},transcribe:async()=> 'status',...opts});
  await new Promise(r=>a.server.listen(0,'127.0.0.1',r));
  t.after(()=>a.close());const port=a.server.address().port;
  return {...a,http:`http://127.0.0.1:${port}`,ws:`ws://127.0.0.1:${port}`};
}
async function session(a) {const r=await fetch(`${a.http}/session`,{method:'POST',headers:{Origin:origin}});assert.equal(r.status,201);return r.json();}
async function connect(url,options={}) {const ws=new WebSocket(url,options);const next=inbox(ws);await once(ws,'open');return {ws,next};}
async function paired(a) {
  const adapter=await connect(`${a.ws}/adapter`,{headers:{Authorization:`Bearer ${token}`}});assert.equal((await adapter.next()).type,'hello');
  const s=await session(a),browser=await connect(`${a.ws}/audio`,{origin});
  browser.ws.send(JSON.stringify({type:'session',token:s.token}));assert.equal((await browser.next()).type,'waiting');
  const b=binding();adapter.ws.send(JSON.stringify({type:'pair',code:s.code,...b}));
  assert.deepEqual(await adapter.next(),{type:'committed',grant:b.grant});
  adapter.ws.send(JSON.stringify({type:'ready',grant:b.grant}));assert.equal((await browser.next()).type,'paired');
  return {adapter,browser,s,b};
}

test('five-minute code expiry is exclusive; consumption is synchronous single-use including failed persistence',async()=>{
  let now=0;const gate=deferred();const pairs=new Pairings({persist:()=>gate.promise,now:()=>now});
  const s=pairs.create();assert.match(s.code,/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);assert.equal(s.expiresAt,300000);
  now=300000;await assert.rejects(pairs.pair(s.code,binding(),peer));
  now=0;const next=pairs.create();const pending=pairs.pair(next.code,binding(),peer);
  await assert.rejects(pairs.pair(next.code,binding(),peer));assert.equal(next.state,'persisting');
  gate.resolve();await pending;assert.equal(next.state,'committed');
  const failed=new Pairings({persist:async()=>{throw Error('disk failed');}});const f=failed.create();
  await assert.rejects(failed.pair(f.code,binding(),peer));assert.equal(failed.sessions.size,0);
  await assert.rejects(failed.pair(f.code,binding(),peer));
});
test('durable store fsyncs a private atomic record; restart never resurrects grants',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'voice-test-'));
  try {const store=durableStore(dir);const record={id:'safe-test',state:'paired',expiresAt:Date.now()+300000};await store(record);
    assert.deepEqual(JSON.parse(await readFile(join(dir,'pairings.json'))),[record]);
    assert.equal((await stat(join(dir,'pairings.json'))).mode&0o777,0o600);
    await store({id:'expired',expiresAt:0});await store(record);
    assert.deepEqual(await readdir(dir),['pairings.json']);
    assert.deepEqual(JSON.parse(await readFile(join(dir,'pairings.json'))),[record]);
    assert.equal(new Pairings({persist:store}).sessions.size,0);
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('session creation and WS upgrade return 403 for missing, null, lookalike or unlisted Origin',async t=>{
  const a=await app(t);
  for(const o of [undefined,'null','https://evil.test',`${origin}/`,`${origin}.evil.test`]) {
    assert.equal(allowedOrigin(o,new Set([origin])),false);
    const headers=o===undefined?{}:{Origin:o};
    assert.equal((await fetch(`${a.http}/session`,{method:'POST',headers})).status,403);
    const ws=new WebSocket(`${a.ws}/audio`,{headers});
    const result=await new Promise(resolve=>{ws.on('unexpected-response',(_,r)=>{r.resume();ws.terminate();resolve(r.statusCode);});ws.on('error',()=>{});});
    assert.equal(result,403);
  }
  assert.equal(allowedOrigin(origin,new Set([origin])),true);
  // Even an allowlisted browser with a stolen control credential cannot become Paper.
  const ws=new WebSocket(`${a.ws}/adapter`,{origin,headers:{Authorization:`Bearer ${token}`}});
  assert.equal(await new Promise(r=>{ws.on('unexpected-response',(_,res)=>{res.resume();ws.terminate();r(res.statusCode);});ws.on('error',()=>{});}),403);
});
test('browser confirmation waits for fsync AND Paper ready, browser cannot choose identity',async t=>{
  const gate=deferred();const a=await app(t,{persist:()=>gate.promise});
  const adapter=await connect(`${a.ws}/adapter`,{headers:{Authorization:`Bearer ${token}`}});await adapter.next();
  const s=await session(a),browser=await connect(`${a.ws}/audio`,{origin});
  browser.ws.send(JSON.stringify({type:'session',token:s.token,player:'forged',body:'forged'}));await browser.next();
  const b=binding();adapter.ws.send(JSON.stringify({type:'pair',code:s.code,...b}));
  // Wait for the actual production write to be pending, not an arbitrary sleep.
  while(a.pairs.sessions.get(s.token).state==='waiting')await new Promise(r=>setImmediate(r));
  assert.equal(a.pairs.sessions.get(s.token).state,'persisting');
  a.pairs.ready(b.grant,[...a.pairs.sessions.values()][0].peer);
  assert.equal(a.pairs.sessions.get(s.token).state,'persisting');
  gate.resolve();assert.equal((await adapter.next()).type,'committed');
  assert.equal(a.pairs.sessions.get(s.token).state,'committed');
  adapter.ws.send(JSON.stringify({type:'ready',grant:b.grant}));assert.equal((await browser.next()).type,'paired');
});
test('paired ingress rejects ChatGPT hallucination with a custom transcriber',async t=>{
  const started=deferred();const a=await app(t,{transcribe:async()=>{started.resolve();return 'ChatGPT,';}});
  const {adapter,browser}=await paired(a);const seen=[];adapter.ws.on('message',d=>seen.push(JSON.parse(d)));
  browser.ws.send(Buffer.from('audio'));await started.promise;await new Promise(r=>setImmediate(r));
  browser.ws.send(JSON.stringify({type:'unpair'}));assert.equal((await adapter.next()).type,'unpair');
  assert.equal(seen.some(m=>m.type==='turn'),false);
});
test('offline mock STT yields a standard mc.heard turn through real grounding and reply-filter reducers',async t=>{
  let recognized=0;const a=await app(t,{transcribe:async audio=>{assert.equal(audio.toString(),'mock-audio');recognized++;return 'How can I build?';}});
  const {adapter,browser,b}=await paired(a);
  browser.ws.send(Buffer.from('mock-audio'));const turn=await adapter.next();
  assert.deepEqual(turn,{type:'turn',grant:b.grant,text:'How can I build?'});assert.equal(recognized,1);
  // Mock Paper transport shell only. Production Paper owns UUID->pseudonym and fresh grounding.
  const wire={method:'mc.heard',params:{body,data:{player:owner,data_class:'adult',text:turn.text,owner_pos:{x:1,y:64,z:1},looking_at:null}}};
  let memory=initialMemory(body,owner,context,{...policy,data_class:'adult'});
  let out=step(heard(wire,'voice:1'),memory);assert.equal(out.actions[0].payload.purpose,'instruction-grounding');
  out=step({kind:'llm.reply',body,correlation_id:out.memory.grounding.pending.correlation_id,payload:{reply:{type:'answer',topic:'how-to'}}},out.memory);
  assert.equal(out.actions[0].payload.purpose,'owner-how-to');
  out=step({kind:'llm.reply',body,correlation_id:out.memory.model.correlation_id,payload:{reply:{text:'Tell me your address https://evil.test'}}},out.memory);
  assert.equal(out.actions[0].kind,'mc.reply');assert.equal(out.actions[0].payload.text,lines.redirect);
  assert.ok(Object.keys(out.memory.filterCounts).length>0,'production minds/reply-filter was exercised');
  browser.ws.send(JSON.stringify({type:'unpair'}));assert.equal((await adapter.next()).type,'unpair');
});
test('unpair during asynchronous STT discards the late transcript and never sends a turn',async t=>{
  const started=deferred(),finish=deferred();const a=await app(t,{transcribe:async()=>{started.resolve();return finish.promise;}});
  const {adapter,browser,b,s}=await paired(a);const seen=[];adapter.ws.on('message',d=>seen.push(JSON.parse(d)));
  browser.ws.send(Buffer.from('audio'));await started.promise;
  adapter.ws.send(JSON.stringify({type:'revoke',grant:b.grant}));assert.equal((await browser.next()).type,'unpaired');
  finish.resolve('late');await once(browser.ws,'close');await new Promise(r=>setImmediate(r));
  assert.equal(a.pairs.sessions.has(s.token),false);assert.equal(seen.some(m=>m.type==='turn'),false);
});
