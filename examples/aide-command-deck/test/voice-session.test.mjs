import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {Sidecar,createSidecarHandler} from '../sidecar.mjs';
import {deckSessionConfig} from '../voice-session.mjs';
import {openAIProvider,sessionConfig} from '../../voice-companion/provider.mjs';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
async function serve(t,{chat=async()=>({accepted:true}),...voice}={}) {
  const store=new Sidecar();store.pinThread('thread');let handler;
  const server=createServer((req,res)=>handler(req,res));await once(server.listen(0,'127.0.0.1'),'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;
  handler=createSidecarHandler(store,{html:'<script></script>',origin,voice,chat});
  t.after(()=>{store.close();server.closeAllConnections();server.close();});
  return {store,origin,post:(path,p={},headers={})=>fetch(origin+'/api/voice/'+path,{method:'POST',headers:{origin,'Content-Type':'application/json',...headers},body:JSON.stringify(p)})};
}
const mint=async()=>({value:'ek_ephemeral',expires_at:Math.floor(Date.now()/1000)+60});
test('60s OpenAI credential mint uses server-only key, fixed endpoint/config and allowlisted response',async t=>{
  const calls=[];const realtime=openAIProvider({key:'permanent-private',config:deckSessionConfig,fetchImpl:async(url,p)=>{
    calls.push({url,p});return Response.json({...await mint(),key:'permanent-private',session:{secret:'never expose'}});
  }});
  const s=await serve(t,{realtime});const response=await s.post('session',{consent:true,key:'attacker',model:'attacker',endpoint:'http://attacker'});
  assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  const result=await response.json();assert.deepEqual(Object.keys(result).sort(),['expiresAt','id','realtime']);assert.deepEqual(Object.keys(result.realtime).sort(),['expires_at','value']);assert.equal(result.realtime.value,'ek_ephemeral');
  const {url,p}=calls[0];assert.equal(url,'https://api.openai.com/v1/realtime/client_secrets');assert.equal(p.headers.Authorization,'Bearer permanent-private');assert.equal(p.redirect,'error');
  assert.deepEqual(JSON.parse(p.body),{expires_after:{anchor:'created_at',seconds:60},session:deckSessionConfig()});
  assert.equal(deckSessionConfig().audio.input.turn_detection.create_response,false);assert.equal(deckSessionConfig().audio.input.turn_detection.interrupt_response,false);assert.deepEqual(deckSessionConfig().tools,[]);
  assert.equal(sessionConfig().audio.input.turn_detection.create_response,true,'companion default unchanged');
  assert.doesNotMatch(JSON.stringify(s.store.snapshot()),/permanent-private|ek_ephemeral/);
});
test('exact loopback Origin, Host, method, consent and body guards precede minting',async t=>{
  let count=0;const s=await serve(t,{realtime:{mint:async()=>{count++;return mint();}}});
  for(const origin of ['', 'null','http://localhost:'+new URL(s.origin).port,s.origin+'/',s.origin+'.evil','https://evil.test']) {
    assert.equal((await s.post('session',{consent:true},{origin})).status,400);
  }
  assert.equal((await fetch(s.origin+'/api/voice/session',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"consent":true}'})).status,400);
  assert.equal((await fetch(s.origin+'/api/voice/session',{headers:{origin:s.origin}})).status,400);
  for(const p of [{}, {consent:false},null,[],{consent:true,x:'x'.repeat(8192)}])assert.equal((await s.post('session',p)).status,400);
  assert.equal((await s.post('session',{consent:true},{'Content-Type':'text/plain'})).status,400);
  const foreignHost=await new Promise(resolve=>{const r=request(s.origin+'/api/voice/session',{method:'POST',headers:{host:'evil.test',origin:s.origin,'Content-Type':'application/json'}},res=>{res.resume();resolve(res.statusCode);});r.end('{"consent":true}');});assert.equal(foreignHost,400);
  assert.equal(count,0);assert.equal((await s.post('session',{consent:true})).status,200);assert.equal(count,1);
});
test('transcripts admit once through pinned chat; duplicate, invalid, expired and revoked turns never replay',async t=>{
  let clock=Date.now();const sent=[];const s=await serve(t,{realtime:{mint},now:()=>clock,sessionMs:1000,chat:async (text,options)=>{assert.deepEqual(options,{source:'voice'});sent.push(text);return {accepted:true,thread:'thread'};}});
  const {id}=await (await s.post('session',{consent:true})).json();
  const turn={session:id,id:'input_1',text:'  follow me  '};
  assert.equal((await s.post('turn',turn)).status,200);assert.deepEqual(sent,['follow me']);
  assert.equal((await s.post('turn',turn)).status,400);
  for(const text of ['',null,'x'.repeat(4097)])assert.equal((await s.post('turn',{...turn,id:'input_2',text})).status,400);
  clock+=1001;assert.equal((await s.post('turn',{...turn,id:'input_3'})).status,400);
  const next=await (await s.post('session',{consent:true})).json();assert.equal((await s.post('end',{session:next.id})).status,200);
  assert.equal((await s.post('turn',{...turn,session:next.id,id:'input_4'})).status,400);assert.deepEqual(sent,['follow me']);
});
test('uncertain chat failure burns turn before await; concurrent transcript never dispatches twice',async t=>{
  const pending=deferred(),entered=deferred();let calls=0;
  const s=await serve(t,{realtime:{mint},chat:async()=>{calls++;entered.resolve();await pending.promise;throw Error('uncertain');}});
  const {id}=await (await s.post('session',{consent:true})).json(),turn={session:id,id:'input',text:'stop'};
  const first=s.post('turn',turn);await entered.promise;assert.equal((await s.post('turn',turn)).status,400);
  pending.resolve();assert.equal((await first).status,400);assert.equal((await s.post('turn',turn)).status,400);assert.equal(calls,1);
});
test('minting bounds, expiry validation and upstream errors never leak provider data',async t=>{
  const off=await serve(t);assert.equal((await off.post('session',{consent:true})).status,503);
  const pending=deferred(),entered=deferred();const s=await serve(t,{realtime:{mint:async()=>{entered.resolve();return pending.promise;}}});
  const first=s.post('session',{consent:true});await entered.promise;assert.equal((await s.post('session',{consent:true})).status,429);pending.resolve(await mint());assert.equal((await first).status,200);
  for(const value of [{value:'ek_secret',expires_at:0},{value:'ek_secret',expires_at:Date.now()/1000+3600},{},null]) {
    const invalid=await serve(t,{realtime:{mint:async()=>value}});assert.equal((await invalid.post('session',{consent:true})).status,400);
  }
  const broken=await serve(t,{realtime:{mint:async()=>{throw Error('permanent-private-key');}}});const r=await broken.post('session',{consent:true});assert.equal(r.status,400);assert.doesNotMatch(await r.text(),/permanent-private-key/);assert.doesNotMatch(JSON.stringify(broken.store.snapshot()),/permanent-private-key/);
  const limited=await serve(t,{realtime:{mint}});for(let i=0;i<8;i++)assert.equal((await limited.post('session',{consent:true})).status,200);assert.equal((await limited.post('session',{consent:true})).status,429);
});
test('late mint after deadline or disconnect cannot expose/admit a session',async t=>{
  const pending=deferred(),entered=deferred();const s=await serve(t,{timeoutMs:10,realtime:{mint:async()=>{entered.resolve();return pending.promise;}}});
  const first=s.post('session',{consent:true});await entered.promise;await new Promise(r=>setTimeout(r,20));pending.resolve(await mint());assert.equal((await first).status,400);
});
