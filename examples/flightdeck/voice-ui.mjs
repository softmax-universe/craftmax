// Serialized into the self-contained page; no imports or credentials in this function.
export function mountVoice({window,document,fetch,onError,createDuplex,meter={start(){},stop(){}}}) {
  const $=id=>document.getElementById(id), mic=$('voice-record'), mute=$('voice-mute'), status=$('voice-status');
  const selector=$('voice-mode'),barge=$('voice-barge'),micMute=$('voice-mic-mute'),wakeWord=$('voice-wake-word');let mode=selector?.value??'ptt',micMuted=false;
  const duplex=createDuplex?.({display:(...args)=>display(...args),onError,onBarge:value=>{if(barge){barge.textContent=value?'Barge-in · speech only':'Helper jobs unaffected';barge.dataset.active=String(value);}},onStop:()=>{mode='off';if(selector)selector.value='off';mic.disabled=true;syncMicMute();}});
  function syncMicMute(){if(micMute){micMute.disabled=mode!=='duplex'||!duplex?.supported;micMute.setAttribute('aria-pressed',String(micMuted));micMute.textContent=micMuted?'Mic muted · M':'Mic Mute · M';}}
  function toggleMicMute(){
    if(mode!=='duplex'||!duplex?.supported)return;
    micMuted=!micMuted;duplex.setMicMuted(micMuted);syncMicMute();
    display(micMuted?'Duplex mic muted · M to unmute.':'Duplex mic live · M to mute; helper jobs continue.',micMuted);
  }
  syncMicMute();micMute?.addEventListener('click',toggleMicMute);
  duplex?.setWakeWord(!!wakeWord?.checked);
  wakeWord?.addEventListener('change',()=>duplex?.setWakeWord(wakeWord.checked));
  let muted=true, held=null, acquiring=false, recording=null, uploading=false, epoch=0, speechEpoch=0; let startAbort, uploadAbort, speechAbort, player, audioURL, speaking=false, queue=[]; const seen=new Set();
  const HOLD_MS=30000, COUNTDOWN_MS=5000, MAX_BYTES=2_000_000; let warm=null, warming=0, latched=null, pcm=null, audioCtx=null;
  const supported=!!(window.MediaRecorder?.isTypeSupported('audio/webm;codecs=opus') && window.navigator?.mediaDevices?.getUserMedia); mic.disabled=!supported; function display(message,quiet=false) {
    mic.setAttribute('aria-pressed',String(!!recording)); mic.textContent=recording?'● Recording — release to send':'Hold to talk · V'; status.textContent=message;status.dataset.muted=String(quiet);
  }
  display(supported?'Hold mic or V outside text fields · max 30 seconds.':'Microphone requires WebM/Opus and a secure localhost browser.');
  function fail(message,error) {display(message);onError(message,error?.message ?? String(error??''));}
  // One muted track stays warm only while Voice: PTT is selected, so key-down never pays a cold getUserMedia.
  function release(stream) {
    if(warm && warm.stream===stream){warm.track.enabled=false;return;}
    stream?.getTracks().forEach(t=>t.stop());
  }
  function dropWarm() {warming++;const w=warm;warm=null;w?.stream.getTracks().forEach(t=>t.stop());}
  async function warmUp() {
    if(mode!=='ptt' || !supported || warm)return; const ticket=++warming;
    try {
      const stream=await window.navigator.mediaDevices.getUserMedia({audio:true}), track=stream.getTracks()[0];
      if(ticket!==warming || mode!=='ptt' || warm || !track){stream.getTracks().forEach(t=>t.stop());return;}
      track.enabled=false;warm={stream,track};
      track.addEventListener?.('ended',()=>{if(warm?.track===track)warm=null;});
    } catch {/* Permission is requested again, visibly, on the first hold. */}
  }
  function stopPcm() {
    const p=pcm;pcm=null;if(!p)return;
    for(const source of p.sources)try{source.stop();}catch{}
    p.sources.clear();p.finish();
  }
  function silence() {
    speechEpoch++;queue=[];speechAbort?.abort();speechAbort=null;stopPcm(); if(player){player.pause();player.src='';player=null;}
    if(audioURL){window.URL.revokeObjectURL(audioURL);audioURL=null;}
    speaking=false;
  }
  let subtitleTurn, recognition, subtitleHeartbeat, subtitlePreview, subtitleFlight=Promise.resolve();
  const subtitle=(state,text,turn=subtitleTurn)=>{
    if(!turn)return;
    subtitleFlight=subtitleFlight.then(()=>fetch('/api/voice/hud',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({state,text,turn})})).catch(()=>{});
  };
  function stop(discard=false) {
    recognition?.stop();recognition=null;clearInterval(subtitleHeartbeat);
    if(discard || !recording)subtitle('clear');
    if(discard || !recording)startAbort?.abort();
    held=null; if(discard)uploading=false; if(discard || !recording)epoch++; const r=recording;if(!r)return; clearTimeout(r.timer);clearTimeout(r.tick);recording=null; if(!discard)uploading=true; if(r.recorder.state !== 'inactive')r.recorder.stop();
    release(r.stream);meter.stop(); display(discard?'Recording discarded.':'Transcribing…');
  }
  function interrupt() {
    stop(true);uploadAbort?.abort();uploadAbort=null;uploading=false;silence();duplex?.interrupt();
  }
  async function start(source) {
    if(mode!=='ptt' || !supported || held || acquiring || recording || uploading || latched)return; silence();held=source;const turn=++epoch;acquiring=true;let stream; display('Waiting for microphone permission…'); try {
      subtitleTurn=window.crypto?.randomUUID?.() ?? ('browser-'+turn+'-'+Date.now());
      const hudTurn=subtitleTurn;subtitlePreview='';subtitle('listening',undefined,hudTurn);
      subtitleHeartbeat=setInterval(()=>{if(turn===epoch)subtitle(subtitlePreview?'partial':'listening',subtitlePreview,hudTurn);},1000);
      const Recognition=window.SpeechRecognition ?? window.webkitSpeechRecognition;
      if(Recognition) {
        try {
          recognition=new Recognition();recognition.continuous=true;recognition.interimResults=true;
          recognition.onresult=event=>{
            if(turn!==epoch || !held)return;
            const text=Array.from(event.results).map(result=>result[0].transcript).join(' ');
            subtitlePreview=text;subtitle('partial',text,hudTurn);
          };
          recognition.start();
        } catch {recognition=null;} // Optional preview; server STT owns the transcript.
      }
      // Pin custody at key-down, in parallel with permission and prewarm.
      const startController=new window.AbortController();startAbort=startController;
      const startTimer=setTimeout(()=>startController.abort(),5000);
      const session=fetch('/api/voice/stt',{method:'POST',headers:{'X-CraftMax-PTT':'start'},signal:startController.signal})
        .then(async response=>{
          const result=await response.json();
          if (!response.ok || typeof result.id!=='string' || !result.id) throw Error(result.error??'PTT session unavailable');
          return {id:result.id};
        })
        .catch(error=>({error}))
        .finally(()=>{clearTimeout(startTimer);if(startAbort===startController)startAbort=null;});
      void fetch('/api/voice/prewarm',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).catch(()=>{});
      if(warm && warm.track.readyState!=='ended'){stream=warm.stream;warm.track.enabled=true;}
      else {warm=null;stream=await window.navigator.mediaDevices.getUserMedia({audio:true});}
      if(turn!==epoch || held!==source){release(stream);return;}
      meter.start(stream);
      const recorder=new window.MediaRecorder(stream,{mimeType:'audio/webm;codecs=opus'}), chunks=[]; const r={recorder,stream,timer:null};let bytes=0;recording=r; recorder.ondataavailable=e=>{
        if(turn!==epoch)return; bytes+=e.data.size; if(bytes<=MAX_BYTES)chunks.push(e.data); else {stop(true);fail('Recording too large; discarded.');}
      }; recorder.onerror=error=>{if(turn!==epoch)return;stop(true);fail('Microphone recording failed.',error);}; recorder.onstop=async()=>{
        release(stream);clearTimeout(r.timer);clearTimeout(r.tick); if(recording===r){recording=null;held=null;}
        if(turn!==epoch)return; if(!bytes || bytes>MAX_BYTES){uploading=false;display('Empty recording discarded.');return;}
        uploading=true;const controller=new window.AbortController();uploadAbort=controller; try {
          const {id,error}=await session;
          if(turn!==epoch)return;
          if(!id){fail('Voice session unavailable. Start a new recording.',error);return;}
          const response=await fetch('/api/voice/stt',{method:'POST',headers:{'Content-Type':'audio/webm;codecs=opus','X-CraftMax-PTT':id,'X-CraftMax-Voice-Turn':hudTurn},
            body:new window.Blob(chunks,{type:'audio/webm;codecs=opus'}),signal:controller.signal});
          const result=await response.json(); if(turn!==epoch)return; if(!response.ok || result.error)throw Error(result.error??'Transcription failed');
          subtitle('final',result.text,hudTurn);
          display('You said: '+result.text+' · admitted to helper chat.');
        } catch(error) {if(turn===epoch){subtitle('clear',undefined,hudTurn);fail('Voice send failed; do not replay an uncertain admission.',error);}}
        finally {if(uploadAbort===controller){uploadAbort=null;uploading=false;}}
      }; recorder.start(250);
      // Ceiling: send what was said, then require a physical release before the next hold.
      r.timer=setTimeout(()=>{const source=held;stop();latched=source;},HOLD_MS);
      const began=Date.now(), tick=()=>{
        if(recording!==r)return; const left=Math.max(1,Math.ceil((HOLD_MS-(Date.now()-began))/1000));
        display('● Recording · '+left+'s left · release to send.');r.tick=setTimeout(tick,1000);
      };
      r.tick=setTimeout(tick,HOLD_MS-COUNTDOWN_MS);display('● Recording · release to send (30 second limit).');
    } catch(error) {
      if(stream)release(stream); if(turn===epoch){stop(true);meter.stop();fail('Microphone unavailable. Check browser permission.',error);}
    } finally {acquiring=false;}
  }
  mic.addEventListener('pointerdown',event=>{if(event.button!==0)return;event.preventDefault();mic.setPointerCapture?.(event.pointerId);start('pointer');});
  mic.addEventListener('pointerup',()=>{if(latched==='pointer')latched=null;if(held==='pointer')stop();}); for(const type of ['pointercancel','lostpointercapture'])mic.addEventListener(type,()=>{if(latched==='pointer')latched=null;if(held==='pointer')stop(true);});
  const editing=element=>element && (['INPUT','TEXTAREA','SELECT'].includes(element.tagName) || element.isContentEditable); document.addEventListener('keydown',event=>{
    if(event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || editing(document.activeElement))return;
    if(event.key?.toLowerCase()==='m' && mode==='duplex'){event.preventDefault();toggleMicMute();return;}
    if(event.key?.toLowerCase()==='v' || (document.activeElement===mic && [' ','Enter'].includes(event.key))) {
      event.preventDefault();start('key');
    }
  }); document.addEventListener('keyup',event=>{
    if(latched==='key' && (event.key?.toLowerCase()==='v' || [' ','Enter'].includes(event.key)))latched=null;
    if(held==='key' && (event.key?.toLowerCase()==='v' || [' ','Enter'].includes(event.key))){event.preventDefault();stop();}
  });
  const shutdown=()=>{interrupt();dropWarm();duplex?.stop();meter.stop();if(selector){mode='off';selector.value='off';mic.disabled=true;syncMicMute();display('Voice off. Helper jobs are unchanged.');}};
  window.addEventListener('blur',()=>{latched=null;if(mode==='ptt'&&(held||recording||acquiring)){stop(true);meter.stop();}}); window.addEventListener('pagehide',shutdown);
  selector?.addEventListener('change',()=>{
    interrupt();duplex?.stop();mode=selector.value;latched=null;if(mode!=='ptt')dropWarm();mic.disabled=mode!=='ptt'||!supported;syncMicMute();
    if(mode==='ptt')selector.blur?.();
    if(mode==='duplex')void duplex?.start();else {display(mode==='off'?'Voice off. Helper jobs are unchanged.':'Hold mic or V outside text fields · max 30 seconds.');if(mode==='ptt')void warmUp();}
  });
  if(selector){mic.disabled=mode!=='ptt'||!supported;display('Voice off. Choose PTT or Duplex to enable the microphone.');}
  mute.addEventListener('click',()=>{
    muted=!muted;mute.setAttribute('aria-pressed',String(muted));mute.textContent=muted?'TTS muted':'TTS on';
    duplex?.setMuted(muted);
    if(muted)silence();display(muted?'Spoken replies muted.':'Spoken replies on for new helper messages.');
  });
  // Pre-EOF PCM (24 kHz s16le mono): schedule each network chunk as it arrives; barge-in stops sources and aborts the fetch.
  async function playPcm(response,controller,turn) {
    const ctx=audioCtx??=new window.AudioContext({sampleRate:24000}); await ctx.resume?.();
    const reader=response.body.getReader(), sources=new Set(); let tail=new Uint8Array(0), bytes=0, at=0, eof=false, last=null, done;
    const finished=new Promise(r=>done=r), p={sources,finish:done};pcm=p;
    try {
      for(;;) {
        const chunk=await reader.read(); if(turn!==speechEpoch || controller.signal.aborted)return;
        if(chunk.done)break; const value=chunk.value; bytes+=value.length; if(bytes>2_000_000)throw Error('PCM response too large');
        const data=new Uint8Array(tail.length+value.length);data.set(tail);data.set(value,tail.length);
        const end=data.length-data.length%2; tail=data.slice(end); if(!end)continue;
        const view=new DataView(data.buffer,0,end), samples=new Float32Array(end/2);
        for(let i=0;i<samples.length;i++)samples[i]=view.getInt16(i*2,true)/32768;
        const buffer=ctx.createBuffer(1,samples.length,24000);buffer.copyToChannel(samples,0);
        const source=ctx.createBufferSource();source.buffer=buffer;source.connect(ctx.destination);
        const when=Math.max(at,ctx.currentTime+0.02);source.start(when);at=when+buffer.duration;
        sources.add(source);last=source;source.onended=()=>{sources.delete(source);if(eof&&!sources.size)done();};
      }
      if(!bytes || tail.length)throw Error('Empty or truncated PCM');
      eof=true; if(sources.size)await finished;
    } finally {
      if(pcm===p)pcm=null; if(controller.signal.aborted || turn!==speechEpoch)reader.cancel().catch(()=>{});
    }
  }
  async function pump() {
    if(mode!=='ptt' || speaking || muted || !queue.length)return; speaking=true;const turn=speechEpoch, id=queue.shift(), controller=new window.AbortController();speechAbort=controller; let audio,url; try {
      const streaming=typeof window.AudioContext==='function';
      const response=await fetch('/api/voice/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(streaming?{id,format:'pcm'}:{id}),signal:controller.signal});
      if(!response.ok)throw Error((await response.json()).error??'Speech unavailable');
      if(streaming && response.body?.getReader){await playPcm(response,controller,turn);return;}
      const blob=await response.blob();if(turn!==speechEpoch)return;
      url=window.URL.createObjectURL(blob);audio=new window.Audio(url);player=audio;audioURL=url; await new Promise((resolve,reject)=>{
        audio.onended=resolve;audio.onerror=()=>reject(Error('Audio playback failed')); audio.play().catch(reject);
        // Stopping playback also releases this continuation.
        controller.signal.addEventListener('abort',resolve,{once:true});
      });
    } catch(error) {if(turn===speechEpoch)fail('Spoken reply unavailable; text remains in chat.',error);}
    finally {
      if(url)window.URL.revokeObjectURL(url); if(turn===speechEpoch){player=null;audioURL=null;speechAbort=null;speaking=false;pump();}
    }
  }
  function remember(id) {seen.add(id);if(seen.size>600)seen.delete(seen.values().next().value);}
  return {
    interrupt,
    seed(messages) {for(const message of messages??[])if(message.id!==undefined)remember(message.id);},
    reply(message) {
      if(message.id===undefined || seen.has(message.id))return;remember(message.id); if(muted || acquiring || recording || uploading || !['cogent','assistant'].includes(message.role) ||
          typeof message.text!=='string' || !message.text.trim() || message.text.length>4096)return;
      if(message.receipt === true && message.supplemental === true)return;
      if(mode==='duplex'){duplex?.reply(message);return;}if(mode==='off')return;
      if(queue.length<5)queue.push(message.id);pump();
    },
  };
}
