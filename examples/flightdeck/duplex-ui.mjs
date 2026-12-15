// Daemon Flightdeck voice I/O. Browser ASR supplies final text; no model sessions,
// prewarm, tool calls, intent routing or task cancellation on speech barge-in.
export function mountDaemonVoice({ window, display, onTranscript }) {
  let current, epoch = 0, enabled = false;
  const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  function cancel() {
    enabled = false; epoch++; const r = current; current = undefined;
    r?.abort(); window.speechSynthesis?.cancel(); display('Voice off');
  }
  function start(continuous = false) {
    cancel();
    if (!Recognition) { display('Browser speech recognition unavailable. Use text chat or a daemon voice client.'); return; }
    enabled = true;
    const ticket = epoch, recognition = new Recognition(); current = recognition;
    recognition.continuous = continuous; recognition.interimResults = true;
    recognition.onresult = event => {
      if (ticket !== epoch) return;
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index], text = result[0]?.transcript;
        if (typeof text !== 'string') continue;
        if (result.isFinal) { display('Sending final transcript to daemon…'); void onTranscript(text); }
        else display('Listening: ' + text);
      }
    };
    recognition.onspeechstart = () => window.speechSynthesis?.cancel();
    recognition.onerror = () => { if (ticket === epoch) { current = undefined; display('Voice failed; no automatic restart or replay.'); } };
    recognition.onend = () => { if (ticket === epoch) { current = undefined; display('Voice ended'); } };
    try { recognition.start(); display(continuous ? 'Continuous voice listening' : 'Listening · release to finish'); }
    catch { current = undefined; display('Microphone unavailable'); }
  }
  return { start, cancel, stop() { current?.stop(); }, reply(message) {
    // Local speech output reads only daemon speech actions, never plans a reply.
    if (enabled && window.speechSynthesis && window.SpeechSynthesisUtterance)
      window.speechSynthesis.speak(new window.SpeechSynthesisUtterance(message.text));
  } };
}

// Historical UI fixture below; not imported by the daemon page.
// Browser functions serialized into ui.mjs. Only ephemeral credentials are used.
export function micMeter({window,node}) {
  let context,source,analyser,frame,owned=false;
  function stop() {
    if(frame!==undefined)window.cancelAnimationFrame(frame);frame=undefined;
    source?.disconnect();analyser?.disconnect();if(owned)void context?.close();
    source=analyser=context=null;owned=false;if(node)node.value=0;
  }
  function start(stream,shared) {
    stop();if(!node || !window.AudioContext)return;
    context=shared??new window.AudioContext();owned=!shared;
    source=context.createMediaStreamSource(stream);analyser=context.createAnalyser();analyser.fftSize=256;source.connect(analyser);
    const data=new Float32Array(analyser.fftSize);
    const sample=()=>{analyser.getFloatTimeDomainData(data);node.value=Math.min(1,Math.sqrt(data.reduce((sum,x)=>sum+x*x,0)/data.length)*4);frame=window.requestAnimationFrame(sample);};
    void context.resume().catch(()=>{});sample();
  }
  return {start,stop};
}
export function mountDuplex({window,fetch,DuplexSpeech,VoiceTurns,meter,display,onError,onBarge,onStop,
  getHelpers=()=>[...(window.document?.getElementById('helper')?.options ?? [])].filter(o=>o.value).map(o=>({name:o.textContent.split(' · ')[0]}))}) {
  let current=null,muted=true,micMuted=false,wakeWord=false;
  const supported=!!(window.RTCPeerConnection && window.AudioContext && window.navigator?.mediaDevices?.getUserMedia);
  const post=(path,data,signal)=>fetch('/api/voice/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal});
  const send=(s,event)=>{if(s===current && s.channel?.readyState==='open')s.channel.send(JSON.stringify(event));};
  function stop() {
    const s=current;current=null;if(!s)return;
    s.abort.abort();clearTimeout(s.timeout);clearTimeout(s.expiry);meter.stop();onBarge(false);
    s.channel?.close();s.peer?.close();s.stream?.getTracks().forEach(t=>t.stop());
    s.source?.disconnect();s.gain?.disconnect();void s.context?.close();
    if(s.id)void post('end',{session:s.id}).catch(()=>{});
  }
  function failed(s,message) {
    if(s!==current)return;stop();display(message);onError(message,'Helper work is unchanged.');onStop();
  }
  function pump(s) {
    if(s!==current || muted || s.speech.speaking || s.responding || s.playing || s.channel?.readyState!=='open' || !s.queue.length)return;
    const text=s.queue.shift();s.responding=true;s.blocked=false;
    // No tools and no conversation history: speech reads a projected helper reply,
    // never independently plans or submits Minecraft work.
    send(s,{type:'response.create',response:{conversation:'none',output_modalities:['audio'],tool_choice:'none',
      instructions:'Read the supplied helper reply verbatim. Do not answer it, add facts, or claim additional actions.',
      input:[{type:'message',role:'user',content:[{type:'input_text',text}]}]}});
  }
  async function start() {
    stop();if(!supported){display('Duplex requires WebRTC, Web Audio and microphone permission.');onStop();return;}
    const s={abort:new window.AbortController(),queue:[],responding:false,playing:false,blocked:true};current=s;
    s.timeout=setTimeout(()=>failed(s,'Voice connection timed out; select Duplex to try again.'),30000);
    display('Duplex: waiting for microphone permission…');
    try {
      void post('prewarm',{},s.abort.signal).catch(()=>{});
      const stream=await window.navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      if(s!==current){stream.getTracks().forEach(t=>t.stop());return;}s.stream=stream;
      for(const track of stream.getAudioTracks())track.enabled=!micMuted;
      for(const track of stream.getTracks())track.onended=()=>failed(s,'Microphone disconnected.');
      s.context=new window.AudioContext();await s.context.resume();if(s!==current)return;
      meter.start(stream,s.context);s.gain=s.context.createGain();s.gain.gain.value=0;s.gain.connect(s.context.destination);
      const response=await post('session',{consent:true},s.abort.signal);
      if(!response.ok)throw Error('Session unavailable');const session=await response.json();
      if(s!==current){if(session.id)void post('end',{session:session.id}).catch(()=>{});return;}
      s.id=session.id;s.expiry=setTimeout(()=>failed(s,'Duplex session ended; select Duplex again.'),Math.max(0,session.expiresAt-Date.now()));
      s.speech=new DuplexSpeech({send:event=>send(s,event),truncate:false,clear:()=>{
        const wasActive=s.responding||s.playing;s.queue=[];s.blocked=true;s.gain.gain.value=0;
        if(wasActive)onBarge(true);
      },setSpeaking:value=>{if(!value)onBarge(false);}});
      s.turns=new VoiceTurns(async(id,args)=>{
        if(s!==current)return;
        if(micMuted){display('Duplex mic muted · M to unmute.',true);return;}
        const names=getHelpers().map(b=>typeof b.name==='string' ? b.name.replace(/^\[AI\]\s*/i,'').trim() : '').filter(Boolean);
        const words=args.text.toLocaleLowerCase();
        const addressed=names.some(name=>{
          const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
          return new RegExp('(?:^|[^\\p{L}\\p{N}_])'+escaped+'(?=$|[^\\p{L}\\p{N}_])','iu').test(words);
        });
        if(wakeWord && !addressed){
          display('Ignored background speech (wake word: '+(names.join(', ') || 'no live helper')+')',true);return;
        }
        try {
          const r=await post('turn',{session:s.id,id,text:args.text},s.abort.signal);
          const result=await r.json();if(s!==current)return;
          if(result.code==='voice_session_ended'){
            failed(s,result.error);return;
          }
          if(!r.ok || result.error || result.accepted!==true)throw Error('Not admitted');
          display('You said: '+args.text+' · admitted to helper chat.');
        } catch {if(s===current){display('Voice send uncertain or refused; never replay automatically.');onError('Voice send failed','Check text chat before a new turn.');}}
      },{transcriptOnly:true});
      s.peer=new window.RTCPeerConnection();
      s.peer.ontrack=e=>{if(s!==current)return;s.source?.disconnect();s.source=s.context.createMediaStreamSource(e.streams[0]);s.source.connect(s.gain);};
      s.peer.onconnectionstatechange=()=>{if(['failed','disconnected','closed'].includes(s.peer.connectionState))failed(s,'Duplex disconnected; helper work is unchanged.');};
      s.channel=s.peer.createDataChannel('oai-events');
      s.channel.onopen=()=>{if(s!==current)return;clearTimeout(s.timeout);display(micMuted?'Duplex mic muted · M to unmute.':'Duplex mic live · M to mute; helper jobs continue.',micMuted);pump(s);};
      s.channel.onclose=()=>failed(s,'Voice channel closed.');
      s.channel.onmessage=event=>{
        if(s!==current)return;
        let e;try{e=JSON.parse(event.data);}catch{return;}
        if(!e || typeof e!=='object')return;
        if(e.type==='input_audio_buffer.committed' && s.turns.inputs.size>=256 && !s.turns.inputs.has(e.item_id)) {
          failed(s,'Voice turn limit reached; select Duplex for a new session.');return;
        }
        if(e.type==='input_audio_buffer.speech_started' && !micMuted)void post('prewarm',{},s.abort.signal).catch(()=>{});
        s.speech.event(e);
        // A barge-in may beat response.created. Cancel that out-of-band
        // response by ID once known, not the default input conversation.
        if(e.type==='response.created' && s.blocked && e.response?.id)send(s,{type:'response.cancel',response_id:e.response.id});
        if(e.type==='output_audio_buffer.started') {
          s.playing=true;
          if(s.speech.speaking || muted || s.blocked)s.speech.bargeIn();
          else s.gain.gain.value=1;
        }
        if(e.type==='output_audio_buffer.stopped' || e.type==='output_audio_buffer.cleared') {s.playing=false;s.gain.gain.value=0;pump(s);}
        if(e.type==='response.done') {s.responding=false;pump(s);}
        if(e.type==='error') {
          // Cancelling an already-finished response is harmless. Other provider
          // errors close the mic rather than leaving an apparently live session.
          if(e.error?.code!=='response_cancel_not_active')failed(s,'Realtime voice failed; text chat remains available.');
          return;
        }
        void Promise.resolve(s.turns.event(e)).catch(()=>failed(s,'Voice transcript failed.'));
      };
      for(const track of stream.getTracks())s.peer.addTrack(track,stream);
      const offer=await s.peer.createOffer();if(s!==current)return;await s.peer.setLocalDescription(offer);if(s!==current)return;
      const answer=await fetch('https://api.openai.com/v1/realtime/calls',{method:'POST',body:offer.sdp,redirect:'error',
        headers:{Authorization:`Bearer ${session.realtime.value}`,'Content-Type':'application/sdp'},signal:s.abort.signal});
      if(!answer.ok)throw Error('Negotiation failed');const sdp=await answer.text();if(s!==current)return;
      await s.peer.setRemoteDescription({type:'answer',sdp});
    } catch {failed(s,'Duplex unavailable. Check microphone permission and server configuration.');}
  }
  return {start,stop,supported,
    interrupt(){if(current?.speech)current.speech.bargeIn();},
    setMuted(value){muted=value;if(value)this.interrupt();},
    setMicMuted(value){micMuted=!!value;current?.stream?.getAudioTracks().forEach(track=>{track.enabled=!micMuted;});},
    setWakeWord(value){wakeWord=!!value;},
    reply(message){const s=current;if(!s?.speech || muted || s.speech.speaking)return;if(s.queue.length<5)s.queue.push(message.text);pump(s);},
  };
}
