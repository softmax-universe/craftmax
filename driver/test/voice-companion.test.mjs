import test from 'node:test';
import assert from 'node:assert/strict';
import {createCompanion} from '../../examples/voice-companion/server.mjs';
import {openAIProvider,sessionConfig} from '../../examples/voice-companion/provider.mjs';
import {routeTurn,distance} from '../../examples/voice-companion/routing.mjs';
import {SpatialQueue,volume,VOICES} from '../../examples/voice-companion/spatial.mjs';
import {DuplexSpeech} from '../../examples/voice-companion/duplex.mjs';
import {VoiceTurns} from '../../examples/voice-companion/turns.mjs';
import {villageHost} from '../../examples/voice-companion/village-host.mjs';
const loc=(x=0,world='world')=>({world,pos:{x,y:78,z:0}});
const snapshot=()=>({player:{id:'p_owner',online:true,data_class:'adult',location:loc(),looking_at:'h_tavi'},bodies:[
  {name:'pip',kind:'helper',body:'h_pip',owner:'p_owner',location:loc(1)},
  ...['tavi','mira','ada','cora','oren'].map((name,i)=>({name,kind:'villager',body:'h_'+name,location:loc(i+2)}))]});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {resolve,promise};};
const settled=()=>new Promise(r=>setImmediate(r));
test('provider mint pins server VAD/far-field/tool schema, returns ephemeral only; fails closed',async()=>{
  const requests=[];const provider=openAIProvider({key:'server-fixture-only',fetchImpl:async(url,options)=>{
    requests.push({url,options});return new Response(JSON.stringify({value:'ephemeral-fixture',expires_at:123,server_secret:'never-return'}));
  }});
  assert.deepEqual(await provider.mint(),{value:'ephemeral-fixture',expires_at:123});
  assert.equal(requests[0].url,'https://api.openai.com/v1/realtime/client_secrets');
  assert.equal(requests[0].options.headers.Authorization,'Bearer server-fixture-only');
  const body=JSON.parse(requests[0].options.body);
  assert.equal(body.session.audio.input.turn_detection.type,'server_vad');
  assert.equal(body.session.audio.input.noise_reduction.type,'far_field');
  assert.equal(body.expires_after.seconds,60);
  assert.equal(body.session.tools[0].name,'village_turn');
  assert.equal(sessionConfig().audio.input.turn_detection.interrupt_response,false);
  await assert.rejects(openAIProvider({key:'offline',fetchImpl:async()=>new Response('private error',{status:401})}).mint(),/provider unavailable/);
  await assert.rejects(openAIProvider({key:'offline',fetchImpl:async()=>new Response('{}')}).mint(),/invalid provider/);
});
test('gaze/vocative routes all five villagers and owner helpers only within 12 blocks',()=>{
  const s=snapshot();assert.equal(routeTurn({text:'hello'},s).body,'h_tavi');
  for(const name of ['tavi','mira','ada','cora','oren'])assert.equal(routeTurn({text:name+', hello'},s).body,'h_'+name);
  assert.equal(routeTurn({text:'Pip, follow',command:'follow'},s).body,'h_pip');
  assert.throws(()=>routeTurn({text:'Pip, follow',address:'mira',command:'follow'},s),/conflicting/);
  assert.throws(()=>routeTurn({text:'Tavi, stop',command:'stop'},s),/villager/);
  s.bodies[0].owner='p_foreign';assert.throws(()=>routeTurn({text:'Pip, follow',command:'follow'},s),/owner/);
  s.bodies[0].owner='p_owner';s.bodies[0].location=loc(12);
  assert.equal(routeTurn({text:'Pip, stop',command:'stop'},s).body,'h_pip');
  s.bodies[0].location=loc(12.001);assert.throws(()=>routeTurn({text:'Pip, stop',command:'stop'},s),/nearby/);
  s.bodies[0].location=loc(0,'nether');assert.throws(()=>routeTurn({text:'Pip, stop',command:'stop'},s));
  s.player.data_class='minor';assert.throws(()=>routeTurn({text:'hello'},s));
  assert.equal(distance(loc(),loc(1,'nether')),Infinity);
});
test('voice text bound matches native UTF-16 units for multilingual input',()=>{
  const s=snapshot();
  for(const text of ['Tavi, '+'界'.repeat(200),'界'.repeat(512),'😀'.repeat(256)])
    assert.equal(routeTurn({text},s).text,text);
  for(const text of ['界'.repeat(513),'😀'.repeat(257)])
    assert.throws(()=>routeTurn({text},s),/voice unavailable/);
});
test('barge-in truncates spoken audio, clears spatial queue and never calls active build/follow cancellation',()=>{
  let clock=1000,cleared=0;const sent=[];const builds=new Map([['build','running'],['follow','running']]);
  const speech=new DuplexSpeech({send:e=>sent.push(e),clear:()=>cleared++,now:()=>clock});
  speech.event({type:'response.output_item.added',item:{type:'message',id:'assistant_item'}});
  speech.event({type:'output_audio_buffer.started'});clock=1423;
  speech.event({type:'input_audio_buffer.speech_started'});
  assert.deepEqual(sent,[{type:'response.cancel'},{type:'output_audio_buffer.clear'},
    {type:'conversation.item.truncate',item_id:'assistant_item',content_index:0,audio_end_ms:423}]);
  speech.bargeIn();assert.equal(sent.length,3);assert.equal(cleared,2);
  assert.deepEqual([...builds.values()],['running','running']);
  assert.ok(sent.every(e=>!JSON.stringify(e).includes('intent.cancel')&&!JSON.stringify(e).includes('mc.stop')));
});
test('provider transcript/tool ordering dispatches once and associates overlapping responses',async()=>{
  const calls=[];const turns=new VoiceTurns(async(id,args)=>{calls.push({id,args});return {status:'receipt'};});
  await turns.event({type:'input_audio_buffer.committed',item_id:'user1'});
  await turns.event({type:'response.created',response:{id:'r1'}});
  await turns.event({type:'input_audio_buffer.committed',item_id:'user2'});
  await turns.event({type:'response.created',response:{id:'r2'}});
  const result=await turns.event({type:'response.function_call_arguments.done',response_id:'r1',name:'village_turn',call_id:'call1',arguments:'{"text":"Pip, follow","command":"follow"}'});
  assert.equal(result.call_id,'call1');
  await turns.event({type:'response.done',response:{id:'r1',status:'completed'}});
  await turns.event({type:'conversation.item.input_audio_transcription.completed',item_id:'user1',transcript:'Pip, follow'});
  await turns.event({type:'response.done',response:{id:'r2',status:'completed'}});
  await turns.event({type:'conversation.item.input_audio_transcription.completed',item_id:'user2',transcript:'Tavi, hello'});
  assert.deepEqual(calls.map(c=>c.id),['user1','user2']);
  assert.equal(calls[1].args.text,'Tavi, hello');
});
test('spatial queue is serial, distinct voices, distance attenuated, and interrupted pending synthesis never plays',async()=>{
  let now=1,listener=loc(),playing=0;const loads=[],plays=[],held=deferred();
  const q=new SpatialQueue({listener:()=>listener,now:()=>now,load:async item=>{loads.push(item.id);return item.id==='a'?held.promise:item.id;},
    play:(audio,gain,voice)=>{playing++;assert.equal(playing,1);plays.push({audio,gain,voice});return {done:Promise.resolve().then(()=>playing--),stop:()=>{},gain:()=>{}};}});
  const item=(id,name,x)=>({id,name,location:loc(x),expiresAt:1000});
  assert.equal(q.enqueue(item('a','tavi',1)),true);q.enqueue(item('b','mira',6));
  assert.equal(q.enqueue(item('far','ada',13)),false);
  q.interrupt();held.resolve('a');await q.running;assert.equal(plays.length,0);
  q.enqueue(item('c','mira',6));await q.running;
  assert.equal(plays[0].voice,VOICES.mira);assert.equal(plays[0].gain,0.25);
  assert.equal(new Set(Object.values(VOICES)).size,5);
  assert.equal(volume(loc(),loc(12)),0);assert.equal(volume(loc(),loc(0,'nether')),0);
  now=1001;assert.equal(q.enqueue(item('old','oren',1)),false);
});
async function fixture(t,{dispatch=async()=>({status:'accepted'})}={}) {
  let s=snapshot(),emit;let minted=0,synthesized=0,now=1000;
  const companion=await createCompanion({host:{snapshot:()=>s,dispatch,subscribe:fn=>{emit=fn;return ()=>{};}},
    now:()=>now,provider:{mint:async()=>{minted++;return {value:'ephemeral-fixture',expires_at:99};},speech:async()=>{synthesized++;return Buffer.from('offline-wave');}}});
  const url=new URL(await companion.listen());const origin=url.origin,bootstrap=url.hash.slice(1);
  t.after(()=>companion.close());
  const post=(path,body,token=bootstrap,extra={})=>fetch(origin+path,{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+token,'Content-Type':'application/json',...extra},body:JSON.stringify(body)});
  return {post,origin,bootstrap,emit:e=>emit(e),set:snapshot=>{s=snapshot;},setNow:n=>{now=n;},counts:()=>({minted,synthesized})};
}
test('real loopback HTTP rejects missing auth/origin/consent, mints once, and never leaks server keys',async t=>{
  const f=await fixture(t);
  assert.equal((await f.post('/session',{consent:true},'wrong')).status,401);
  assert.equal((await f.post('/session',{consent:true},f.bootstrap,{Origin:'https://attacker.test'})).status,403);
  assert.equal((await f.post('/session',{consent:false})).status,400);
  assert.equal(f.counts().minted,0);
  const r=await f.post('/session',{consent:true});assert.equal(r.status,201);
  const session=await r.json();assert.equal(session.realtime.value,'ephemeral-fixture');
  assert.equal((await f.post('/session',{consent:true})).status,409);assert.equal(f.counts().minted,1);
  assert.equal((await f.post('/state',{},'invalid')).status,401);
  assert.equal((await f.post('/state',{},session.token)).status,200);
  const s=snapshot();s.player.data_class='minor';f.set(s);
  assert.equal((await f.post('/turn',{id:'1',text:'hello'},session.token)).status,400);
  f.setNow(session.expiresAt);assert.equal((await f.post('/state',{},session.token)).status,401);
});
test('real HTTP routes once while helper future is held; explicit Stop remains separate and concurrent',async t=>{
  const work=deferred(),calls=[];
  const f=await fixture(t,{dispatch:async route=>{calls.push(route);return route.command==='follow'?work.promise:{status:'succeeded'};}});
  const session=await (await f.post('/session',{consent:true})).json();
  const body={id:'user_1',text:'Pip, follow',command:'follow'};
  const first=f.post('/turn',body,session.token),duplicate=f.post('/turn',body,session.token);
  for(let i=0;i<100&&!calls.length;i++)await settled();assert.equal(calls.length,1);
  const stop=await f.post('/turn',{id:'user_2',text:'Pip, stop',command:'stop'},session.token);
  assert.equal(stop.status,200);assert.deepEqual(calls.map(c=>c.command),['follow','stop']);
  work.resolve({status:'failed',reason:'explicit stop'});assert.equal((await first).status,200);assert.equal((await duplicate).status,200);
  assert.equal((await f.post('/turn',{id:'spoof',text:'Pip, follow',command:'follow',location:loc()},session.token)).status,400);
});
test('only confirmed nearby moderated ambient events can mint single-use voice-specific TTS',async t=>{
  const f=await fixture(t),session=await (await f.post('/session',{consent:true})).json();
  const event={op:'villager.said',name:'tavi',world:'world',position:loc(3).pos,text:'Welcome to the village.',moderation:'passed'};
  f.emit({...event,op:'villager.say'});f.emit({...event,world:'nether'});f.emit({...event,moderation:'dropped'});
  assert.equal((await (await f.post('/state',{},session.token)).json()).events.length,0);
  f.emit(event);const state=await (await f.post('/state',{},session.token)).json();assert.equal(state.events.length,1);
  assert.equal('text' in state.events[0],false);
  assert.equal((await f.post('/speech',{id:state.events[0].id,text:'inject'},session.token)).status,200);
  assert.equal((await f.post('/speech',{id:state.events[0].id},session.token)).status,400);
  assert.equal(f.counts().synthesized,1);
});
test('village install uses fresh authenticated player/roster, native helper capability and isolated villager input',()=>{
  let now=1;const s=snapshot(),calls=[];s.player.helpers=[{body:'h_pip',location:loc(1)}];
  const identities=s.bodies.filter(b=>b.kind==='villager').map(b=>({alias:b.name,body:b.body}));
  const host=villageHost({now:()=>now,player:'p_owner',helpers:[{body:'h_pip'}],
    observations:{snapshot:body=>({validUntil:10,location:s.bodies.find(b=>b.body===body).location,players:[s.player]}),
      helperSnapshot:()=>({body:'h_pip',owner:'p_owner',online:true,name:'[AI] Pip'})},
    helperSurface:{current:()=>true,command:(...args)=>calls.push(args)},
    supervisor:{active:true,identities,addressVoice:route=>calls.push(route),subscribeVoice:()=>()=>{}}});
  host.dispatch(routeTurn({text:'Pip, come here',command:'come here'},host.snapshot()));
  assert.deepEqual(calls[0],['come here','h_pip',{x:0,y:78,z:0}]);
  host.dispatch(routeTurn({text:'Tavi, hello'},host.snapshot()));assert.equal(calls[1].body,'h_tavi');
  assert.equal(calls[1].player,'p_owner');now=10;assert.throws(()=>host.snapshot(),/current adult/);
});
test('tool receipt continuation cannot steal a later explicit Stop response',async()=>{
  const calls=[],held=deferred(),turns=new VoiceTurns(async(id,args)=>{calls.push({id,args});if(id==='u1')return held.promise;return {};});
  turns.event({type:'input_audio_buffer.committed',item_id:'u1'});
  turns.event({type:'response.created',response:{id:'r1'}});
  const follow=turns.event({type:'response.function_call_arguments.done',response_id:'r1',name:'village_turn',call_id:'c1',arguments:'{"text":"Pip, follow","command":"follow"}'});
  turns.event({type:'input_audio_buffer.committed',item_id:'u2'});
  held.resolve({status:'succeeded'});await follow;
  turns.event({type:'response.created',response:{id:'receipt',metadata:{voice_receipt:'c1'}}});
  turns.event({type:'response.created',response:{id:'r2'}});
  await turns.event({type:'response.function_call_arguments.done',response_id:'r2',name:'village_turn',call_id:'c2',arguments:'{"text":"Pip, stop","command":"stop"}'});
  assert.deepEqual(calls.map(c=>[c.id,c.args.command]),[['u1','follow'],['u2','stop']]);
});
test('VAD suspends new ambient TTS throughout user speech, resumes without replay',async()=>{
  let plays=0;const q=new SpatialQueue({listener:()=>loc(),load:async()=>1,play:()=>{plays++;return {done:Promise.resolve(),stop(){},gain(){}};}});
  const duplex=new DuplexSpeech({send(){},clear:()=>q.interrupt(),setSpeaking:value=>q.setSpeaking(value)});
  duplex.event({type:'input_audio_buffer.speech_started'});
  const item={id:'1',name:'tavi',location:loc(2),expiresAt:Date.now()+10000};
  assert.equal(q.enqueue(item),false);await settled();assert.equal(plays,0);
  duplex.event({type:'input_audio_buffer.speech_stopped'});q.enqueue({...item,id:'2'});await q.pump();assert.equal(plays,1);
});
