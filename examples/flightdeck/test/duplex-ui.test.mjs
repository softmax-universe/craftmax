import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {mountDuplex,micMeter} from '../duplex-ui.mjs';
import {mountVoice} from '../voice-ui.mjs';
import {DuplexSpeech} from '../../voice-companion/duplex.mjs';
import {VoiceTurns} from '../../voice-companion/turns.mjs';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {Sidecar,createSidecarHandler} from '../sidecar.mjs';
import {deckControls} from '../controls.mjs';
const flush=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function harness({permission,fetcher,unsupported=false,helpers=()=>[{name:'Pip'}]}={}) {
  const calls=[],peers=[],tracks=[],contexts=[],displays=[],errors=[],barges=[],timers=new Map(),raf=new Map();let stopped=0;
  class Target {
    constructor(){this.events=new Map();this.dataset={};this.attrs={};this.value='off';this.tagName='BUTTON';}
    addEventListener(type,fn){this.events.set(type,[...(this.events.get(type)??[]),fn]);}
    setAttribute(k,v){this.attrs[k]=v;}
    fire(type,extra={}){for(const fn of this.events.get(type)??[])fn({button:0,preventDefault(){},...extra});}
  }
  class Peer {
    constructor(){peers.push(this);this.connectionState='new';}
    createDataChannel(){return this.channel={readyState:'connecting',sent:[],send(data){this.sent.push(JSON.parse(data));},close(){this.readyState='closed';this.onclose?.();}};}
    addTrack(track,stream){this.track=track;this.stream=stream;}
    async createOffer(){return {type:'offer',sdp:'mock-offer'};}
    async setLocalDescription(value){this.local=value;}
    async setRemoteDescription(value){this.remote=value;}
    close(){this.connectionState='closed';this.onconnectionstatechange?.();}
  }
  class Context {
    constructor(){contexts.push(this);this.destination={};this.nodes=[];}
    resume(){return Promise.resolve();}
    close(){this.closed=true;return Promise.resolve();}
    node(){const n={gain:{value:0},connect(other){this.connected=other;return other;},disconnect(){this.disconnected=true;},getFloatTimeDomainData(data){data.fill(.125);}};this.nodes.push(n);return n;}
    createMediaStreamSource(){return this.node();}createAnalyser(){return this.node();}createGain(){return this.volume=this.node();}
  }
  const window=new Target();Object.assign(window,{RTCPeerConnection:unsupported?null:Peer,AudioContext:Context,AbortController,
    requestAnimationFrame:fn=>{const id=Symbol();raf.set(id,fn);return id;},cancelAnimationFrame:id=>raf.delete(id),
    navigator:{mediaDevices:{getUserMedia:()=>{
      const track={enabled:true,stop(){this.stopped=true;}};tracks.push(track);const stream={getTracks:()=>[track],getAudioTracks:()=>[track]};return permission?permission(stream):Promise.resolve(stream);
    }}}});
  const document=new Target(),nodes=new Map(['voice-record','voice-mute','voice-mic-mute','voice-wake-word','voice-mode','voice-status','voice-level','voice-barge'].map(id=>[id,new Target()]));document.getElementById=id=>nodes.get(id);
  const fetch=async(path,p)=>{calls.push({path,...p});if(fetcher){const value=await fetcher(path,p);if(value)return value;}
    if(path.endsWith('/session'))return Response.json({id:'session',expiresAt:Date.now()+900000,realtime:{value:'ek_ephemeral',expires_at:Date.now()/1000+60}});
    if(path.endsWith('/prewarm'))return new Promise(()=>{}); // Never block microphone/session/VAD admission.
    if(path.endsWith('/turn'))return Response.json({accepted:true});if(path.endsWith('/end'))return Response.json({closed:true});
    assert.equal(path,'https://api.openai.com/v1/realtime/calls');return new Response('mock-answer');
  };
  const sandbox={setTimeout:(fn,ms)=>{const id=Symbol();timers.set(id,{fn,ms});return id;},clearInterval:()=>{},clearTimeout:id=>timers.delete(id)};
  const meter=vm.runInNewContext('('+micMeter.toString()+')',sandbox)({window,node:nodes.get('voice-level')});
  const make=extra=>vm.runInNewContext('('+mountDuplex.toString()+')',sandbox)({window,fetch,DuplexSpeech,VoiceTurns,meter,
    display:text=>displays.push(text),onError:(...args)=>errors.push(args),onBarge:value=>barges.push(value),onStop:()=>stopped++,getHelpers:helpers,...extra});
  const duplex=make();
  const h={duplex,window,document,nodes,calls,peers,tracks,contexts,displays,errors,barges,timers,raf,meter,get stopped(){return stopped;},
    async connect(){await duplex.start();this.open();},open(){const c=peers.at(-1).channel;c.readyState='open';c.onopen();},
    event(type,extra={}){peers.at(-1).channel.onmessage({data:JSON.stringify({type,...extra})});},
    sent(type){return peers.at(-1).channel.sent.filter(e=>!type||e.type===type);},
    mount(){return vm.runInNewContext('('+mountVoice.toString()+')',sandbox)({window,document,fetch,meter,onError:(...args)=>errors.push(args),createDuplex:make});},
    select(mode){nodes.get('voice-mode').value=mode;nodes.get('voice-mode').fire('change');},
  };return h;
}
test('WebRTC uses only ephemeral credential, continuous echo-cancelled mic and live RMS meter; clean shutdown',async()=>{
  const h=harness();await h.connect();
  assert.equal(h.peers[0].local.sdp,'mock-offer');assert.equal(h.peers[0].remote.sdp,'mock-answer');assert.equal(h.tracks[0].stopped,undefined);
  assert.equal(h.nodes.get('voice-level').value,.5);assert.equal(h.raf.size,1);
  const sdp=h.calls.find(c=>c.path.startsWith('https:'));assert.equal(sdp.headers.Authorization,'Bearer ek_ephemeral');assert.equal(sdp.headers['Content-Type'],'application/sdp');assert.equal(sdp.redirect,'error');
  assert.deepEqual(JSON.parse(h.calls.find(c=>c.path.endsWith('/session')).body),{consent:true});assert.equal(h.timers.size,1);
  h.duplex.stop();assert.ok(h.tracks.every(t=>t.stopped));assert.ok(h.contexts.every(c=>c.closed));assert.equal(h.peers[0].connectionState,'closed');assert.equal(h.raf.size,0);assert.equal(h.timers.size,0);assert.equal(h.nodes.get('voice-level').value,0);
  assert.ok(h.calls.some(c=>c.path.endsWith('/end')));
});
test('VAD barge-in cancels response and clears audio, never cancels or alters active helper jobs',async()=>{
  const h=harness();const job={id:'build',status:'running',progress:42};await h.connect();h.duplex.setMuted(false);
  h.duplex.reply({text:'The build is still running.'});assert.equal(h.sent('response.create').length,1);
  h.event('response.created',{response:{id:'speech_response'}});
  h.event('response.output_item.added',{item:{type:'message',id:'speech'}});h.event('output_audio_buffer.started');assert.equal(h.contexts[0].volume.gain.value,1);
  h.event('input_audio_buffer.speech_started');assert.equal(h.calls.filter(c=>c.path.endsWith('/prewarm')).length,2);assert.equal(h.contexts[0].volume.gain.value,0);
  assert.equal(h.sent('response.cancel').length,1);assert.equal(h.sent('response.cancel')[0].response_id,'speech_response');assert.equal(h.sent('output_audio_buffer.clear').length,1);assert.equal(h.sent('conversation.item.truncate').length,0,'out-of-band speech has no default-conversation item to truncate');assert.equal(h.barges.at(-1),true);
  assert.deepEqual(job,{id:'build',status:'running',progress:42});assert.ok(h.calls.every(c=>!c.path.includes('/cancel')&&!c.path.includes('/action')));
  h.duplex.reply({text:'Must not overlap user speech'});assert.equal(h.sent('response.create').length,1);
  h.event('output_audio_buffer.started');assert.equal(h.contexts[0].volume.gain.value,0,'late provider audio stays suppressed');
  h.event('input_audio_buffer.speech_stopped');h.event('response.done',{response:{status:'cancelled'}});h.event('output_audio_buffer.cleared');
  h.duplex.reply({text:'A new helper reply.'});assert.equal(h.sent('response.create').length,2);h.event('output_audio_buffer.started');assert.equal(h.contexts[0].volume.gain.value,1);h.duplex.stop();
});
test('transcript-only turns dedupe without response completion, even while speech cancellation or earlier admission is pending',async()=>{
  const pending=deferred();const h=harness({fetcher:async path=>path.endsWith('/turn')?(await pending.promise).clone():null});await h.connect();
  for(const [id,text] of [['a','follow me'],['b','stop']]) {
    h.event('input_audio_buffer.committed',{item_id:id});h.event('conversation.item.input_audio_transcription.completed',{item_id:id,transcript:text});
    h.event('conversation.item.input_audio_transcription.completed',{item_id:id,transcript:text});
  }
  const turns=h.calls.filter(c=>c.path.endsWith('/turn'));assert.equal(turns.length,2);assert.deepEqual(turns.map(c=>JSON.parse(c.body).text),['follow me','stop']);
  pending.resolve(Response.json({accepted:true}));await flush();assert.equal(h.displays.filter(s=>s.includes('admitted')).length,2);h.duplex.stop();
});
test('speech-only output is opt-in and serialized through response.done plus audio drain; mute clears and never dispatches chat',async()=>{
  const h=harness();await h.connect();h.duplex.reply({text:'muted'});assert.equal(h.sent().length,0);h.duplex.setMuted(false);
  h.duplex.reply({text:'first'});h.duplex.reply({text:'second'});assert.equal(h.sent('response.create').length,1);
  const r=h.sent('response.create')[0].response;assert.equal(r.conversation,'none');assert.equal(r.tool_choice,'none');assert.equal(r.input[0].content[0].text,'first');
  h.event('output_audio_buffer.started');h.event('response.done',{response:{status:'completed'}});assert.equal(h.sent('response.create').length,1);
  h.event('output_audio_buffer.stopped');assert.equal(h.sent('response.create').length,2);
  h.duplex.setMuted(true);assert.equal(h.contexts[0].volume.gain.value,0);assert.equal(h.sent('response.cancel').length,1);assert.equal(h.calls.filter(c=>c.path.endsWith('/turn')).length,0);h.duplex.stop();
});
test('Off/PTT/Duplex selector defaults off, keeps Duplex alive across blur/tab switch, and shuts down mic on pagehide',async()=>{
  const h=harness();const voice=h.mount();assert.equal(h.nodes.get('voice-record').disabled,true);assert.equal(h.calls.length,0);
  h.select('duplex');await flush();h.open();assert.equal(h.tracks.length,1);
  h.nodes.get('voice-mute').fire('click');voice.seed([{id:'history'}]);voice.reply({id:'history',role:'cogent',text:'old'});voice.reply({id:'user',role:'user',text:'input'});voice.reply({id:'reply',role:'assistant',text:'fresh'});voice.reply({id:'reply',role:'assistant',text:'fresh'});
  assert.equal(h.sent('response.create').length,1);
  // Blur and background tab switches must keep Duplex active so the player can play Minecraft while talking.
  h.window.fire('blur');h.document.hidden=true;h.document.fire('visibilitychange');
  assert.equal(h.nodes.get('voice-mode').value,'duplex');assert.ok(h.tracks.every(t=>!t.stopped));
  // Closing/leaving the page shuts down the mic cleanly.
  h.window.fire('pagehide');
  assert.ok(h.tracks.every(t=>t.stopped));assert.equal(h.nodes.get('voice-mode').value,'off');assert.equal(h.timers.size,0);
});
test('late permission or session response cannot resurrect old resources or stop a replacement session',async()=>{
  const permission=deferred();let oldStream;const h=harness({permission:stream=>{oldStream=stream;return permission.promise;}});
  const first=h.duplex.start();h.duplex.stop();permission.resolve(oldStream);await first;assert.ok(h.tracks.every(t=>t.stopped));assert.deepEqual(h.calls.map(c=>c.path),['/api/voice/prewarm']);
  const delayed=deferred();let count=0;const next=harness({fetcher:async path=>path.endsWith('/session')&&++count===1?delayed.promise:null});
  const old=next.duplex.start();await flush();const newStart=next.duplex.start();await newStart;next.open();
  delayed.resolve(Response.json({id:'old-session',expiresAt:Date.now()+1000,realtime:{value:'old'}}));await old;
  assert.equal(next.tracks[0].stopped,true);assert.equal(next.tracks[1].stopped,undefined);assert.ok(next.calls.some(c=>c.path.endsWith('/end')&&JSON.parse(c.body).session==='old-session'));next.duplex.stop();
});
test('denial, negotiation failure, expiry, disconnect, provider errors and unsupported browser release every resource',async()=>{
  const denied=harness({permission:()=>Promise.reject(Error('denied'))});await denied.duplex.start();assert.equal(denied.errors.length,1);assert.equal(denied.timers.size,0);
  const broken=harness({fetcher:async path=>path.startsWith('https:')?new Response('failed',{status:500}):null});await broken.duplex.start();assert.ok(broken.tracks.every(t=>t.stopped));assert.ok(broken.contexts.every(c=>c.closed));
  for(const reason of ['expiry','disconnect','error','track','channel']) {
    const h=harness();await h.connect();
    if(reason==='expiry')[...h.timers.values()][0].fn();
    if(reason==='disconnect'){h.peers[0].connectionState='disconnected';h.peers[0].onconnectionstatechange();}
    if(reason==='error')h.event('error',{error:{code:'server_error'}});
    if(reason==='track')h.tracks[0].onended();if(reason==='channel')h.peers[0].channel.onclose();
    assert.ok(h.tracks.every(t=>t.stopped),reason);assert.equal(h.timers.size,0);assert.equal(h.stopped,1);
  }
  const unsupported=harness({unsupported:true});await unsupported.duplex.start();assert.equal(unsupported.calls.length,0);assert.equal(unsupported.stopped,1);
});
test('real HTTP deck controls retain an admitted pending helper action across VAD; explicit Cancel remains separate',{timeout:3000},async t=>{
  const store=new Sidecar();store.pinThread('thread');const action=deferred(),admitted=deferred(),rpc=[],acts=[];
  const connector={routes:new Map([['body',{}]]),act:(...args)=>{
    acts.push(args);
    if(args[0]==='mc.query')return Promise.resolve({source:'adapter',result:{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:null}}});
    return action.promise;
  }};
  const bridge={ready:true,epoch:1,bodies:new Map([['body',{owner:{player:'owner'}}]]),states:new Map()};
  const relay={ready:true,thread:'thread',request:async(method,params)=>{rpc.push({method,params});admitted.resolve();return {};}};
  const controls=deckControls({sidecar:store,relay,connector,bridge,body:'body',owner:'owner'});
  let handler;const server=createServer((req,res)=>handler(req,res));await once(server.listen(0,'127.0.0.1'),'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;
  handler=createSidecarHandler(store,{html:'<script></script>',origin,...controls,voice:{realtime:{mint:async()=>({value:'ek_mock',expires_at:Math.floor(Date.now()/1000)+60})}}});
  t.after(()=>{store.close();server.closeAllConnections();server.close();});
  const h=harness({fetcher:(path,p)=>path.startsWith('/api/')?fetch(origin+path,{...p,headers:{...p.headers,origin}}):null});
  const active=controls.action('mc.follow',{player:'owner'});assert.equal(active.accepted,true);assert.equal(acts.length,1);
  await h.connect();h.duplex.setMuted(false);h.duplex.reply({text:'Following is in progress.'});
  h.event('response.created',{response:{id:'r1'}});h.event('output_audio_buffer.started');h.event('input_audio_buffer.speech_started');
  assert.equal(acts.filter(([op])=>op!=='mc.query').length,1);assert.deepEqual(acts[1],['mc.query','body',{what:'owner'},{deadline_s:2}]);assert.equal(rpc.length,0);assert.equal(store.snapshot().recent_events.filter(e=>e.type==='action.result').length,0,'real control continuation remains pending');
  h.event('input_audio_buffer.committed',{item_id:'user1'});h.event('conversation.item.input_audio_transcription.completed',{item_id:'user1',transcript:'What are you doing?'});
  // Await the actual HTTP admission, not an arbitrary sleep.
  await admitted.promise;assert.deepEqual(rpc.map(c=>c.method),['chat.send']);
  assert.ok(acts.length>=3);assert.equal(acts[0][0],'mc.follow');
  assert.ok(acts.slice(1).every(([op,,args])=>op==='mc.query' && args.what==='owner'));
  assert.equal(acts.at(-1)[3].deadline_s,10,'admitted turn gets a fresh query after read-only prewarms');
  assert.deepEqual(acts[1][2],{what:'owner'});
  assert.equal(rpc[0].params.context.owner_snapshot,null);
  assert.equal(store.snapshot().recent_events.filter(e=>e.type==='action.result').length,0,'pose query must not settle the pending action');
  const cancel=await fetch(origin+'/api/cancel',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:'{}'});assert.equal(cancel.status,200);assert.deepEqual(rpc.map(c=>c.method),['chat.send','chat.cancel']);
  action.resolve({source:'adapter',result:{status:'done'}});await flush();assert.ok(store.snapshot().recent_events.some(e=>e.type==='action.result'));h.duplex.stop();
});
test('mic mute button and M toggle outbound tracks without closing the session or muting replies',async()=>{
  const h=harness();const voice=h.mount(),button=h.nodes.get('voice-mic-mute');assert.equal(button.disabled,true);
  h.select('duplex');await flush();h.open();const peer=h.peers[0],track=h.tracks[0];assert.equal(button.disabled,false);
  button.fire('click');assert.equal(track.enabled,false);assert.equal(button.attrs['aria-pressed'],'true');
  h.window.fire('blur');assert.equal(track.enabled,false);
  h.nodes.get('voice-mute').fire('click');voice.reply({id:'reply',role:'assistant',text:'Still building.'});assert.equal(h.sent('response.create').length,1);
  h.event('input_audio_buffer.committed',{item_id:'late'});h.event('conversation.item.input_audio_transcription.completed',{item_id:'late',transcript:'Pip, stop'});
  assert.equal(h.calls.filter(c=>c.path.endsWith('/turn')).length,0,'late transcripts are not admitted while muted');
  h.document.fire('keydown',{key:'M'});assert.equal(track.enabled,true);assert.equal(button.attrs['aria-pressed'],'false');
  assert.equal(h.peers.length,1);assert.equal(peer.channel.readyState,'open');assert.equal(track.stopped,undefined);
  assert.ok(h.calls.every(c=>!c.path.endsWith('/end')&&!c.path.includes('/cancel')&&!c.path.includes('/action')));
  h.select('off');assert.equal(button.disabled,true);assert.equal(track.stopped,true);
});
test('M ignores editable fields, composition, repeats and modifier shortcuts and does nothing in Off/PTT',async()=>{
  const h=harness();h.mount();h.document.fire('keydown',{key:'m'});assert.equal(h.calls.length,0);
  h.select('duplex');await flush();h.open();
  for(const field of [{tagName:'INPUT'},{tagName:'TEXTAREA'},{tagName:'SELECT'},{isContentEditable:true}]){
    h.document.activeElement=field;h.document.fire('keydown',{key:'m'});assert.equal(h.tracks[0].enabled,true);
  }
  h.document.activeElement=null;
  for(const flag of ['repeat','isComposing','ctrlKey','metaKey','altKey']){h.document.fire('keydown',{key:'m',[flag]:true});assert.equal(h.tracks[0].enabled,true);}
  h.select('ptt');h.document.fire('keydown',{key:'m'});assert.equal(h.nodes.get('voice-mic-mute').attrs['aria-pressed'],'false');
  h.window.fire('pagehide');
});
test('mic mute applies during permission acquisition and survives session replacement',async()=>{
  const permission=deferred();let stream;let count=0;const h=harness({permission:s=>{if(++count>1)return Promise.resolve(s);stream=s;return permission.promise;}});
  const start=h.duplex.start();h.duplex.setMicMuted(true);permission.resolve(stream);await start;h.open();assert.equal(h.tracks[0].enabled,false);
  h.duplex.stop();await h.connect();assert.equal(h.tracks.at(-1).enabled,false);h.duplex.setMicMuted(false);assert.equal(h.tracks.at(-1).enabled,true);h.duplex.stop();
});
test('optional Pip wake word gates admission case-insensitively anywhere as a word, without replay',async()=>{
  const h=harness();h.mount();h.select('duplex');await flush();h.open();
  const say=(id,text)=>{h.event('input_audio_buffer.committed',{item_id:id});h.event('conversation.item.input_audio_transcription.completed',{item_id:id,transcript:text});};
  say('default','follow me');assert.equal(h.calls.filter(c=>c.path.endsWith('/turn')).length,1);
  const checkbox=h.nodes.get('voice-wake-word');checkbox.checked=true;checkbox.fire('change');
  for(const [id,text] of [['room','talking to another app'],['substring','the pipeline is ready']])say(id,text);
  const status=h.nodes.get('voice-status');assert.equal(status.textContent,'Ignored background speech (wake word: Pip)');assert.equal(status.dataset.muted,'true');
  assert.equal(h.calls.filter(c=>c.path.endsWith('/turn')).length,1);
  for(const [id,text] of [['start','Pip, follow me'],['middle','Could you stop, pIP?'],['end','come here PIP']]){say(id,text);say(id,text);}
  assert.deepEqual(h.calls.filter(c=>c.path.endsWith('/turn')).map(c=>JSON.parse(c.body).text),['follow me','Pip, follow me','Could you stop, pIP?','come here PIP']);
  checkbox.checked=false;checkbox.fire('change');say('room','talking to another app');say('new','no wake word needed');
  assert.equal(h.calls.filter(c=>c.path.endsWith('/turn')).length,5,'ignored turns stay consumed after disabling filter');
  await flush();assert.equal(status.dataset.muted,'false');h.window.fire('pagehide');
});
test('wake matching follows live helper names and removes retired helpers',async()=>{
  let names=[{name:'[AI] Dot'}];const h=harness({helpers:()=>names});await h.connect();h.duplex.setWakeWord(true);
  const say=(id,text)=>{h.event('input_audio_buffer.committed',{item_id:id});h.event('conversation.item.input_audio_transcription.completed',{item_id:id,transcript:text});};
  say('one','Dot, come here');say('old','Pip, come here');
  assert.equal(h.calls.filter(c=>c.path.endsWith('/turn')).length,1);
  names=[{name:'Pip'}];say('gone','Dot, stop');say('two','Pip, stop');
  assert.equal(h.calls.filter(c=>c.path.endsWith('/turn')).length,2);
  names=[];say('none','Pip, stop');assert.equal(h.calls.filter(c=>c.path.endsWith('/turn')).length,2);h.duplex.stop();
});
test('barge-in before response.created cancels the eventual out-of-band response by ID',async()=>{
  const h=harness();await h.connect();h.duplex.setMuted(false);h.duplex.reply({text:'pending speech'});
  h.event('input_audio_buffer.speech_started');h.event('response.created',{response:{id:'late_speech'}});
  assert.equal(h.sent('response.cancel').at(-1).response_id,'late_speech');h.event('output_audio_buffer.started');assert.equal(h.contexts[0].volume.gain.value,0);h.duplex.stop();
});
test('an idle interruption cannot suppress a second barge-in before the next speech item is added',async()=>{
  const h=harness();await h.connect();h.duplex.setMuted(false);
  h.event('input_audio_buffer.speech_started');h.event('input_audio_buffer.speech_stopped');
  h.duplex.reply({text:'new reply'});h.event('response.created',{response:{id:'new_reply'}});
  const before=h.sent('output_audio_buffer.clear').length;
  h.event('input_audio_buffer.speech_started');
  assert.equal(h.sent('response.cancel').at(-1).response_id,'new_reply');
  assert.equal(h.sent('output_audio_buffer.clear').length,before+1);h.duplex.stop();
});

test('stale Duplex admission ends capture and requires manual rearm without replay', async () => {
  const pending = deferred();
  let turns = 0;
  const h = harness({ fetcher: async path => path.endsWith('/turn') && ++turns === 1 ? pending.promise : null });
  h.mount(); h.select('duplex'); await flush(); h.open();
  const say = (id, text) => {
    h.event('input_audio_buffer.committed', { item_id: id });
    h.event('conversation.item.input_audio_transcription.completed', { item_id: id, transcript: text });
  };
  say('old', 'Spoke before switching');
  pending.resolve(Response.json({ code: 'voice_session_ended',
    error: 'Helper selection or custody changed. Transcript discarded. Select Duplex again to rearm.' }, { status: 409 }));
  await flush();
  assert.equal(h.nodes.get('voice-mode').value, 'off');
  assert.match(h.nodes.get('voice-status').textContent, /Select Duplex again to rearm/);
  assert.equal(h.tracks[0].stopped, true);
  assert.equal(h.peers[0].connectionState, 'closed');
  assert.equal(h.calls.filter(c => c.path.endsWith('/end')).length, 1);
  say('late', 'Late transcript from the old session');
  assert.equal(turns, 1);

  h.select('duplex'); await flush(); h.open();
  say('fresh', 'New turn after rearming');
  say('fresh', 'New turn after rearming');
  await flush();
  assert.deepEqual(h.calls.filter(c => c.path.endsWith('/turn')).map(c => JSON.parse(c.body).text),
    ['Spoke before switching', 'New turn after rearming']);
  h.window.fire('pagehide');
});
