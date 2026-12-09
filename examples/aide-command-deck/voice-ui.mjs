// Serialized into the self-contained page; no imports or credentials in this function.
export function mountVoice({window,document,fetch,onError,createDuplex,meter={start(){},stop(){}}}) {
  const $=id=>document.getElementById(id), mic=$('voice-record'), mute=$('voice-mute'), status=$('voice-status');
  const selector=$('voice-mode'),barge=$('voice-barge');let mode=selector?.value??'ptt';
  const duplex=createDuplex?.({display:message=>display(message),onError,onBarge:value=>{if(barge){barge.textContent=value?'Barge-in · speech only':'Helper jobs unaffected';barge.dataset.active=String(value);}},onStop:()=>{mode='off';if(selector)selector.value='off';mic.disabled=true;}});
  let muted=true, held=null, acquiring=false, recording=null, uploading=false, epoch=0, speechEpoch=0; let uploadAbort, speechAbort, player, audioURL, speaking=false, queue=[]; const seen=new Set();
  const supported=!!(window.MediaRecorder?.isTypeSupported('audio/webm;codecs=opus') && window.navigator?.mediaDevices?.getUserMedia); mic.disabled=!supported; function display(message) {
    mic.setAttribute('aria-pressed',String(!!recording)); mic.textContent=recording?'● Recording — release to send':'Hold to talk · V'; status.textContent=message;
  }
  display(supported?'Hold mic or V outside text fields · max 10 seconds.':'Microphone requires WebM/Opus and a secure localhost browser.');
  function fail(message,error) {display(message);onError(message,error?.message ?? String(error??''));}
  function silence() {
    speechEpoch++;queue=[];speechAbort?.abort();speechAbort=null; if(player){player.pause();player.src='';player=null;}
    if(audioURL){window.URL.revokeObjectURL(audioURL);audioURL=null;}
    speaking=false;
  }
  function stop(discard=false) {
    held=null; if(discard)uploading=false; if(discard || !recording)epoch++; const r=recording;if(!r)return; clearTimeout(r.timer);recording=null; if(!discard)uploading=true; if(r.recorder.state !== 'inactive')r.recorder.stop();
    r.stream.getTracks().forEach(t=>t.stop());meter.stop(); display(discard?'Recording discarded.':'Transcribing…');
  }
  function interrupt() {
    stop(true);uploadAbort?.abort();uploadAbort=null;uploading=false;silence();duplex?.interrupt();
  }
  async function start(source) {
    if(mode!=='ptt' || !supported || held || acquiring || recording || uploading)return; silence();held=source;const turn=++epoch;acquiring=true;let stream; display('Waiting for microphone permission…'); try {
      stream=await window.navigator.mediaDevices.getUserMedia({audio:true}); if(turn!==epoch || held!==source){stream.getTracks().forEach(t=>t.stop());return;}
      meter.start(stream);
      const recorder=new window.MediaRecorder(stream,{mimeType:'audio/webm;codecs=opus'}), chunks=[]; const r={recorder,stream,timer:null};let bytes=0;recording=r; recorder.ondataavailable=e=>{
        if(turn!==epoch)return; bytes+=e.data.size; if(bytes<=1_000_000)chunks.push(e.data); else {stop(true);fail('Recording too large; discarded.');}
      }; recorder.onerror=error=>{if(turn!==epoch)return;stop(true);fail('Microphone recording failed.',error);}; recorder.onstop=async()=>{
        stream.getTracks().forEach(t=>t.stop());clearTimeout(r.timer); if(recording===r){recording=null;held=null;}
        if(turn!==epoch)return; if(!bytes || bytes>1_000_000){uploading=false;display('Empty recording discarded.');return;}
        uploading=true;const controller=new window.AbortController();uploadAbort=controller; try {
          const response=await fetch('/api/voice/stt',{method:'POST',headers:{'Content-Type':'audio/webm;codecs=opus'},
            body:new window.Blob(chunks,{type:'audio/webm;codecs=opus'}),signal:controller.signal});
          const result=await response.json(); if(turn!==epoch)return; if(!response.ok || result.error)throw Error(result.error??'Transcription failed');
          display('You said: '+result.text+' · admitted to helper chat.');
        } catch(error) {if(turn===epoch)fail('Voice send failed; do not replay an uncertain admission.',error);}
        finally {if(uploadAbort===controller){uploadAbort=null;uploading=false;}}
      }; recorder.start(250);r.timer=setTimeout(()=>stop(),10000);display('● Recording · release to send (10 second limit).');
    } catch(error) {
      stream?.getTracks().forEach(t=>t.stop()); if(turn===epoch){stop(true);meter.stop();fail('Microphone unavailable. Check browser permission.',error);}
    } finally {acquiring=false;}
  }
  mic.addEventListener('pointerdown',event=>{if(event.button!==0)return;event.preventDefault();mic.setPointerCapture?.(event.pointerId);start('pointer');});
  mic.addEventListener('pointerup',()=>{if(held==='pointer')stop();}); for(const type of ['pointercancel','lostpointercapture'])mic.addEventListener(type,()=>{if(held==='pointer')stop(true);});
  const editing=element=>element && (['INPUT','TEXTAREA','SELECT'].includes(element.tagName) || element.isContentEditable); document.addEventListener('keydown',event=>{
    if(event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || editing(document.activeElement))return;
    if(event.key?.toLowerCase()==='v' || (document.activeElement===mic && [' ','Enter'].includes(event.key))) {
      event.preventDefault();start('key');
    }
  }); document.addEventListener('keyup',event=>{
    if(held==='key' && (event.key?.toLowerCase()==='v' || [' ','Enter'].includes(event.key))){event.preventDefault();stop();}
  });
  const shutdown=(keepPtt=false)=>{interrupt();duplex?.stop();meter.stop();if(selector && !(keepPtt && mode==='ptt')){mode='off';selector.value='off';mic.disabled=true;display('Voice off. Helper jobs are unchanged.');}};
  window.addEventListener('blur',()=>shutdown(true)); document.addEventListener('visibilitychange',()=>{if(document.hidden)shutdown(false);}); window.addEventListener('pagehide',()=>shutdown(false));
  selector?.addEventListener('change',()=>{
    interrupt();duplex?.stop();mode=selector.value;mic.disabled=mode!=='ptt'||!supported;
    if(mode==='ptt')selector.blur?.();
    if(mode==='duplex')void duplex?.start();else display(mode==='off'?'Voice off. Helper jobs are unchanged.':'Hold mic or V outside text fields · max 10 seconds.');
  });
  if(selector){mic.disabled=mode!=='ptt'||!supported;display('Voice off. Choose PTT or Duplex to enable the microphone.');}
  mute.addEventListener('click',()=>{
    muted=!muted;mute.setAttribute('aria-pressed',String(muted));mute.textContent=muted?'TTS muted':'TTS on';
    duplex?.setMuted(muted);
    if(muted)silence();display(muted?'Spoken replies muted.':'Spoken replies on for new helper messages.');
  }); async function pump() {
    if(mode!=='ptt' || speaking || muted || !queue.length)return; speaking=true;const turn=speechEpoch, id=queue.shift(), controller=new window.AbortController();speechAbort=controller; let audio,url; try {
      const response=await fetch('/api/voice/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id}),signal:controller.signal});
      if(!response.ok)throw Error((await response.json()).error??'Speech unavailable'); const blob=await response.blob();if(turn!==speechEpoch)return;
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
      if(mode==='duplex'){duplex?.reply(message);return;}if(mode==='off')return;
      if(queue.length<5)queue.push(message.id);pump();
    },
  };
}
