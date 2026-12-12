import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {mountVoice} from '../voice-ui.mjs';
// A warm track is released by muting it; any other track must be stopped.
const released=t=>t.stopped||t.enabled===false;
const flush=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function harness({permission,fetcher,hudFetcher,prewarmer=async()=>Response.json({accepted:true}),supported=true,recordError=false,mode='ptt',createDuplex}={}) {
  // Element blur is not window blur, and changing a select does not move focus.
  // Model these browser semantics explicitly; an event-only stub missed both bugs.
  class Target {
    constructor(tag='BUTTON'){this.events=new Map();this.attrs={};this.dataset={};this.tagName=tag;this.value='';}
    addEventListener(type,fn){const handlers=this.events.get(type)??[];handlers.push(fn);this.events.set(type,handlers);}
    setAttribute(key,value){this.attrs[key]=value;}
    focus(){if(document.activeElement===this)return;document.activeElement?.blur();document.activeElement=this;this.fire('focus');}
    blur(){if(document.activeElement!==this)return;document.activeElement=document.body;this.fire('blur');}
    fire(type,extra={}){let prevented=false;for(const fn of this.events.get(type)??[])fn({key:'',button:0,target:this,preventDefault:()=>prevented=true,...extra});return prevented;}
  }
  const nodes=new Map(['voice-record','voice-mute','voice-status','voice-mode'].map(id=>[id,new Target(id==='voice-mode'?'SELECT':'BUTTON')]));
  const document=new Target();document.body=new Target('BODY');document.activeElement=document.body;document.getElementById=id=>nodes.get(id);
  nodes.get('voice-mode').value='off';
  let gum=0;const tracks=[],recorders=[],calls=[],recordingStarts=[],prewarms=[],players=[],urls=new Set(),errors=[],timers=new Set(),hudUpdates=[];
  const stream=()=>{const track={stopped:false,enabled:true,readyState:'live',stop(){this.stopped=true;this.readyState='ended';}};tracks.push(track);return {getTracks:()=>[track]};};
  class Recorder {
    static isTypeSupported(type){assert.equal(type,'audio/webm;codecs=opus');return supported;}
    constructor(s,p){assert.equal(p.mimeType,'audio/webm;codecs=opus');if(recordError)throw Error('recorder unavailable');this.state='inactive';recorders.push(this);}
    start(ms){assert.equal(ms,250);this.state='recording';}
    stop(){this.state='inactive';queueMicrotask(()=>{this.ondataavailable({data:new Blob(['mock webm'])});this.onstop();});}
  }
  class Audio {
    constructor(url){this.src=url;players.push(this);}
    play(){this.played=true;return Promise.resolve();}
    pause(){this.paused=true;}
  }
  const window=new Target();Object.assign(window,{MediaRecorder:Recorder,navigator:{mediaDevices:{getUserMedia:()=>permission&&gum++>0?permission(stream):Promise.resolve(stream())}},Blob,AbortController,Audio,
    URL:{createObjectURL(){const id='blob:'+urls.size;urls.add(id);return id;},revokeObjectURL:id=>urls.delete(id)}});
  const fetch=async(path,options)=>{
    if(path==='/api/voice/stt' && options.headers['X-CraftMax-PTT']==='start'){
      recordingStarts.push({path,...options});
      return Response.json({id:'recording-'+recordingStarts.length});
    }
    if(path==='/api/voice/hud'){hudUpdates.push(JSON.parse(options.body));return hudFetcher?hudFetcher(JSON.parse(options.body)):Response.json({accepted:true});}
    if(path==='/api/voice/prewarm'){prewarms.push({path,...options});return prewarmer();}
    if(path==='/api/voice/stt' && options.headers?.['X-CraftMax-PTT']==='start')return Response.json({id:'test-recording'});
    calls.push({path,...options});return fetcher?fetcher(path,options):path.endsWith('stt')?Response.json({text:'Follow me',accepted:true}):new Response('mock mp3');
  };
  const voice=vm.runInNewContext('('+mountVoice.toString()+')',{setInterval:()=>1,clearInterval:()=>{},setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn)})({window,document,fetch,createDuplex,onError:(...args)=>errors.push(args)});
  const select=value=>{const node=nodes.get('voice-mode');node.focus();node.value=value;node.fire('change');};
  if(mode!=='off')select(mode);
  return {voice,window,document,hudUpdates,tracks,recorders,calls,recordingStarts,prewarms,players,urls,errors,timers,select,$:id=>nodes.get(id),
    down(){return nodes.get('voice-record').fire('pointerdown');},up(){nodes.get('voice-record').fire('pointerup');},
    enable(){nodes.get('voice-mute').fire('click');},reply(id,role='cogent'){voice.reply({id,role,text:'Hello'});}};
}
test('subtitle POSTs preserve listening, partial and clear order under network delay',async()=>{
  const listening=deferred(),partial=deferred();let recognition;
  const h=harness({hudFetcher:v=>v.state==='listening'?listening.promise:v.state==='partial'?partial.promise:Response.json({accepted:true})});
  h.window.SpeechRecognition=class {constructor(){recognition=this;}start(){}stop(){}};
  h.down();await flush();assert.deepEqual(h.hudUpdates.map(v=>v.state),['listening']);
  recognition.onresult({results:[[{transcript:'build tower'}]]});await flush();
  assert.equal(h.hudUpdates.length,1,'partial waits for listening response');
  listening.resolve(Response.json({accepted:true}));await flush();assert.deepEqual(h.hudUpdates.map(v=>v.state),['listening','partial']);
  h.window.fire('blur');await flush();assert.equal(h.hudUpdates.length,2,'clear waits for partial response');
  partial.resolve(Response.json({accepted:true}));await flush();assert.deepEqual(h.hudUpdates.map(v=>v.state),['listening','partial','clear']);h.window.fire('pagehide');
});

test('select retains focus on change; only PTT automatically blurs the selector',()=>{
  const h=harness({mode:'off'}),selector=h.$('voice-mode');
  assert.equal(h.$('voice-record').disabled,true);
  for(const mode of ['duplex','off']) {
    h.select(mode);assert.equal(h.document.activeElement,selector);
    assert.equal(h.document.fire('keydown',{key:'v'}),false);
  }
  let blurs=0,windowBlurs=0;selector.addEventListener('blur',()=>blurs++);h.window.addEventListener('blur',()=>windowBlurs++);
  h.select('ptt');assert.equal(blurs,1);assert.equal(windowBlurs,0);
  assert.equal(h.document.activeElement,h.document.body);
  assert.equal(selector.value,'ptt');assert.equal(h.$('voice-record').disabled,false);
  selector.focus();selector.value='off';
  assert.equal(h.document.activeElement,selector,'setting value must not move focus');
  selector.fire('change');assert.equal(h.document.activeElement,selector);
});
test('V records immediately after selecting PTT without a click elsewhere',async()=>{
  const h=harness({mode:'off'});h.select('ptt');
  assert.equal(h.document.fire('keydown',{key:'v'}),true);await flush();
  assert.equal(h.recorders.length,1);assert.equal(h.recorders[0].state,'recording');
  h.document.fire('keyup',{key:'v'});await flush();
  assert.equal(h.calls.length,1);assert.ok(h.tracks.every(released));
});
test('window blur discards active PTT but leaves it armed for the next V',async()=>{
  const h=harness();h.document.fire('keydown',{key:'v'});await flush();
  assert.equal(h.recorders.length,1);h.window.fire('blur');await flush();
  assert.equal(h.recorders[0].state,'inactive');assert.ok(h.tracks.every(released));
  assert.equal(h.calls.length,0);assert.equal(h.timers.size,0);
  assert.equal(h.$('voice-mode').value,'ptt');assert.equal(h.$('voice-record').disabled,false);
  assert.equal(h.$('voice-record').attrs['aria-pressed'],'false');
  assert.equal(h.document.fire('keydown',{key:'v'}),true);await flush();
  assert.equal(h.recorders.length,2);h.document.fire('keyup',{key:'v'});await flush();assert.equal(h.calls.length,1);
});
test('window blur fences delayed PTT permission without disarming the selector',async()=>{
  const waiting=deferred();let stream;const h=harness({permission:create=>{stream=create();return waiting.promise;}});
  h.document.fire('keydown',{key:'v'});h.window.fire('blur');waiting.resolve(stream);await flush();
  assert.equal(h.recorders.length,0);assert.equal(h.calls.length,0);assert.ok(h.tracks.every(released));
  assert.equal(h.$('voice-mode').value,'ptt');assert.equal(h.$('voice-record').disabled,false);
});
test('pagehide switches PTT off and discards active audio',async()=>{
  const h=harness();h.down();await flush();h.window.fire('pagehide');await flush();
  assert.equal(h.$('voice-mode').value,'off');assert.equal(h.$('voice-record').disabled,true);
  assert.equal(h.calls.length,0);assert.ok(h.tracks.every(released));
});
test('pointer hold records WebM/Opus, live indicator, release stops tracks and posts once into chat',async()=>{
  const h=harness();assert.equal(h.down(),true);await flush();assert.equal(h.recorders.length,1);assert.equal(h.$('voice-record').attrs['aria-pressed'],'true');
  h.down();assert.equal(h.recorders.length,1);h.up();await flush();
  assert.ok(released(h.tracks[0]));assert.equal(h.calls.length,1);assert.equal(h.calls[0].path,'/api/voice/stt');assert.equal(h.calls[0].body.type,'audio/webm;codecs=opus');
  assert.equal(h.recordingStarts.length,1);assert.equal(h.calls[0].headers['X-CraftMax-PTT'],'recording-1');
  assert.match(h.$('voice-status').textContent,/Follow me.*admitted/);assert.equal(h.$('voice-record').attrs['aria-pressed'],'false');assert.equal(h.timers.size,0);
});
test('PTT prewarms once on key-down without waiting for refresh or retrying failures',async()=>{
  for(const prewarmer of [()=>new Promise(()=>{}),async()=>{throw Error('offline');}]) {
    const h=harness({prewarmer});h.document.fire('keydown',{key:'v'});
    assert.equal(h.prewarms.length,1);assert.equal(h.calls.length,0);
    assert.equal(h.recordingStarts.length,1);assert.equal(h.recordingStarts[0].method,'POST');
    assert.equal(h.prewarms[0].method,'POST');assert.equal(h.prewarms[0].body,'{}');
    await flush();assert.equal(h.recorders.length,1);
    h.document.fire('keydown',{key:'v',repeat:true});assert.equal(h.prewarms.length,1);assert.equal(h.recordingStarts.length,1);
    h.document.fire('keyup',{key:'v'});await flush();assert.equal(h.calls.length,1);
    assert.equal(h.errors.length,0);assert.equal(h.prewarms.length,1);
  }
});
test('V ignores composer/search/editables/modifiers/repeat; keyup releases even after focus changes',async()=>{
  const h=harness();
  for(const element of [{tagName:'TEXTAREA'},{tagName:'INPUT'},{tagName:'SELECT'},{isContentEditable:true}]) {
    h.document.activeElement=element;assert.equal(h.document.fire('keydown',{key:'v'}),false);
  }
  h.document.activeElement=null;
  for(const extra of [{repeat:true},{ctrlKey:true},{metaKey:true},{altKey:true},{isComposing:true}])assert.equal(h.document.fire('keydown',{key:'v',...extra}),false);
  assert.equal(h.recorders.length,0);assert.equal(h.document.fire('keydown',{key:'V'}),true);await flush();
  h.document.activeElement={tagName:'TEXTAREA'};h.document.fire('keyup',{key:'v'});await flush();assert.equal(h.calls.length,1);assert.ok(h.tracks.every(released));
});
test('release or blur during delayed permission never starts recording or leaks tracks',async()=>{
  for(const end of ['pointerup','blur']) {
    const waiting=deferred();let stream;const h=harness({permission:create=>{stream=create();return waiting.promise;}});
    h.down();if(end==='blur')h.window.fire(end);else h.up();waiting.resolve(stream);await flush();
    assert.equal(h.recorders.length,0);assert.equal(h.calls.length,0);assert.ok(h.tracks.every(released));
  }
});
test('permission/recorder failure, oversize, cancellation and maximum duration release resources',async()=>{
  const denied=harness({permission:()=>Promise.reject(Error('denied'))});denied.down();await flush();assert.match(denied.$('voice-status').textContent,/Microphone unavailable/);
  const broken=harness({recordError:true});broken.down();await flush();assert.ok(broken.tracks.every(released));
  const huge=harness();huge.down();await flush();huge.recorders[0].ondataavailable({data:new Blob([new Uint8Array(2_000_001)])});await flush();assert.equal(huge.calls.length,0);assert.ok(huge.tracks.every(released));
  for(const end of ['pointercancel','lostpointercapture','pagehide']) {
    const h=harness();h.down();await flush();if(end==='pagehide')h.window.fire(end);else h.$('voice-record').fire(end);await flush();assert.equal(h.calls.length,0);assert.ok(h.tracks.every(released));
  }
  const limited=harness();limited.down();await flush();[...limited.timers][0]();await flush();assert.equal(limited.calls.length,1);assert.ok(limited.tracks.every(released));
});
test('oversized final dataavailable after release cannot leave PTT locked',async()=>{
  const h=harness();h.down();await flush();
  const recorder=h.recorders[0];
  recorder.stop=()=>{recorder.state='inactive';queueMicrotask(()=>{
    recorder.ondataavailable({data:new Blob([new Uint8Array(2_000_001)])});recorder.onstop();
  });};
  h.up();await flush();assert.equal(h.calls.length,0);assert.ok(h.tracks.every(released));
  h.down();await flush();assert.equal(h.recorders.length,2);h.up();await flush();assert.equal(h.calls.length,1);
});
test('late overflow/error from a discarded recorder cannot stop a newer recording',async()=>{
  const h=harness();h.down();await flush();const old=h.recorders[0];h.voice.interrupt();await flush();
  h.down();await flush();const current=h.recorders[1];
  old.ondataavailable({data:new Blob([new Uint8Array(2_000_001)])});old.onerror(Error('late old error'));
  assert.equal(current.state,'recording');assert.equal(h.tracks[0].enabled,true);
  assert.equal(h.$('voice-record').attrs['aria-pressed'],'true');assert.equal(h.errors.length,0);
  h.up();await flush();assert.equal(h.calls.length,1);assert.ok(h.tracks.every(released));
});
test('TTS is opt-in, skips history/users/duplicates and serializes new cogent/assistant replies',async()=>{
  const h=harness();h.reply('muted');assert.equal(h.calls.length,0);h.voice.seed([{id:'history'}]);h.enable();
  h.reply('history');h.reply('user','user');h.reply('a');h.reply('a');h.reply('b','assistant');await flush();
  assert.equal(h.calls.length,1);assert.equal(JSON.parse(h.calls[0].body).id,'a');assert.equal(h.players.length,1);
  h.players[0].onended();await flush();assert.equal(h.calls.length,2);assert.equal(JSON.parse(h.calls[1].body).id,'b');
  h.players[1].onended();await flush();assert.equal(h.urls.size,0);
});
test('mute or new PTT aborts late synthesis and stops playback without queuing speech over recording',async()=>{
  const late=deferred();const h=harness({fetcher:()=>late.promise});h.enable();h.reply('a');h.enable();late.resolve(new Response('mp3'));await flush();assert.equal(h.players.length,0);assert.ok(h.calls[0].signal.aborted);
  const playing=harness();playing.enable();playing.reply('a');await flush();playing.down();await flush();assert.equal(playing.players[0].paused,true);assert.equal(playing.urls.size,0);
  playing.reply('b');assert.equal(playing.calls.length,1);playing.window.fire('pagehide');await flush();assert.ok(playing.tracks.every(released));
});
test('PTT speaks the full Face reply and standalone shown text, skipping supplemental receipts', async () => {
  const h = harness();
  h.enable();
  h.voice.reply({ id: 'full', role: 'cogent', text: 'Full Face reply' });
  h.voice.reply({ id: 'shown:full', role: 'cogent', text: 'Capped reply', receipt: true, supplemental: true });
  h.voice.reply({ id: 'short', role: 'cogent', text: 'Short reply', receipt: true });
  await flush();
  assert.equal(h.calls.length, 1);
  h.players[0].onended();
  await flush();
  assert.deepEqual(h.calls.map(call => [call.path, JSON.parse(call.body).id]), [
    ['/api/voice/tts', 'full'],
    ['/api/voice/tts', 'short'],
  ]);
  h.players[1].onended();
  await flush();
  assert.equal(h.calls.length, 2);
});
test('Duplex speaks full replies and standalone receipts, skipping supplemental receipts', () => {
  const spoken = [];
  const h = harness({ mode: 'duplex', createDuplex: () => ({
    interrupt() {}, start() {}, stop() {}, setMuted() {}, setWakeWord() {},
    reply: message => spoken.push(message.text),
  }) });
  h.enable();
  h.voice.reply({ id: 'full', role: 'cogent', text: 'Full Face reply' });
  h.voice.reply({ id: 'shown:full', role: 'cogent', text: 'Capped reply', receipt: true, supplemental: true });
  h.voice.reply({ id: 'short', role: 'cogent', text: 'Short reply', receipt: true });
  assert.deepEqual(spoken, ['Full Face reply', 'Short reply']);
  assert.equal(h.calls.length, 0);
});
test('new input discards late STT UI updates; failed STT/TTS preserve text controls and show diagnostics',async()=>{
  const pending=deferred();const h=harness({fetcher:()=>pending.promise});h.down();await flush();h.up();await flush();h.voice.interrupt();assert.equal(h.calls[0].signal.aborted,true);
  pending.resolve(Response.json({text:'late transcript'}));await flush();assert.doesNotMatch(h.$('voice-status').textContent,/late transcript/);
  const failed=harness({fetcher:async()=>Response.json({error:'provider unavailable'},{status:503})});failed.down();await flush();failed.up();await flush();assert.match(failed.$('voice-status').textContent,/Voice send failed/);assert.equal(failed.errors.length,1);
  failed.enable();failed.reply('a');await flush();assert.match(failed.$('voice-status').textContent,/text remains in chat/);
  const unsupported=harness({supported:false});assert.equal(unsupported.$('voice-record').disabled,true);unsupported.down();await flush();assert.equal(unsupported.calls.length,0);
});

test('30 second ceiling counts down in the final 5s, sends once and requires physical release before re-arm',async()=>{
  const h=harness();h.down();await flush();
  assert.match(h.$('voice-status').textContent,/30 second limit/);
  const [limit,tick]=[...h.timers].filter(fn=>fn.length===0||true).slice(-2);
  tick();assert.match(h.$('voice-status').textContent,/\d+s left/);
  limit();await flush();assert.equal(h.calls.length,1);assert.equal(h.recorders[0].state,'inactive');
  h.down();await flush();assert.equal(h.recorders.length,1,'held pointer cannot re-arm after the ceiling');
  h.up();await flush();h.down();await flush();assert.equal(h.recorders.length,2);
});
test('warm PTT track: one getUserMedia while PTT is selected, muted when idle, live while held, released on Off/pagehide',async()=>{
  const h=harness({mode:'off'});assert.equal(h.tracks.length,0);
  h.select('ptt');await flush();assert.equal(h.tracks.length,1);assert.equal(h.tracks[0].enabled,false);assert.equal(h.tracks[0].stopped,false);
  h.down();await flush();assert.equal(h.tracks.length,1,'key-down reuses the warm track');assert.equal(h.tracks[0].enabled,true);
  h.up();await flush();assert.equal(h.tracks[0].enabled,false);assert.equal(h.tracks[0].stopped,false);
  h.down();await flush();h.up();await flush();assert.equal(h.tracks.length,1);
  h.select('off');await flush();assert.equal(h.tracks[0].stopped,true);
  h.select('ptt');await flush();assert.equal(h.tracks.length,2);h.window.fire('pagehide');await flush();assert.equal(h.tracks[1].stopped,true);
  const denied=harness({mode:'off',permission:()=>Promise.reject(Error('denied'))});denied.select('ptt');await flush();assert.equal(denied.errors.length,0);
});
test('PCM TTS plays chunks before EOF, decodes s16le, and barge-in stops sources and cancels the stream',async()=>{
  const sources=[];let cancelled=false,controller,ctxs=0,time=0;
  class AudioContext{constructor(o){assert.equal(o.sampleRate,24000);ctxs++;}get currentTime(){return time;}resume(){return Promise.resolve();}destination={};
    createBuffer(c,n,r){return {n,duration:n/r,data:null,copyToChannel(a){this.data=a;}};}
    createBufferSource(){const s={buffer:null,connect(){},start(w){this.when=w;},stop(){this.stoppedAt=true;this.onended?.();}};sources.push(s);return s;}}
  const body=new ReadableStream({start(c){controller=c;},cancel(){cancelled=true;}});
  const h=harness({fetcher:async()=>new Response(body,{headers:{'content-type':'audio/pcm;rate=24000;channels=1;format=s16le'}})});
  h.window.AudioContext=AudioContext;h.enable();h.reply('a');await flush();
  assert.deepEqual(JSON.parse(h.calls[0].body),{id:'a',format:'pcm'});
  controller.enqueue(Uint8Array.of(0,0,0xff,0x7f,1));await flush();await flush();
  assert.equal(sources.length,1,'first chunk plays before EOF');assert.equal(h.players.length,0);
  assert.equal(sources[0].buffer.data[1]>0.99,true);
  controller.enqueue(Uint8Array.of(0,0x80));await flush();await flush();assert.equal(sources.length,2);assert.ok(sources[1].when>=sources[0].when);
  h.down();await flush();
  assert.ok(sources.every(s=>s.stoppedAt));assert.ok(h.calls[0].signal.aborted);
  assert.equal(h.calls.filter(c=>c.path!=='/api/voice/tts'&&!c.path.includes('stt')).length,0,'barge-in touches no world/job endpoint');
});
 test('browser PTT immediately publishes listening, optional live partials, then final subtitles',async()=>{
  const h=harness();let recognition;
  h.window.SpeechRecognition=class {constructor(){recognition=this;}start(){}stop(){}};
  h.down();await flush();assert.equal(h.hudUpdates.at(-1).state,'listening');
  const turn=h.hudUpdates.at(-1).turn;await flush();
  recognition.onresult({results:[[{transcript:'follow'}],[{transcript:'me'}]]});await flush();
  assert.deepEqual(h.hudUpdates.at(-1),{state:'partial',text:'follow me',turn});
  h.up();await flush();assert.deepEqual(h.hudUpdates.at(-1),{state:'final',text:'Follow me',turn});
  assert.equal(h.calls[0].headers['X-CraftMax-Voice-Turn'],turn);
});
