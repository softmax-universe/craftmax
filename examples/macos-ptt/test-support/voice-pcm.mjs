// One full-duplex loopback HTTP turn. Rust owns STT policy and provider credentials.
import {isASRPromptEcho} from '../../../connector/voice/transcript-guard.mjs';
import {pcmWav} from '../../../connector/voice/realtime-stt.mjs';
import {unsupportedChatControl} from './native-chat-text.mjs';
import {boundedOperation} from './bounded-operation.mjs';
// Conservative Stage 2 bypass: only short, plain utterances with no repair/filler signals.
export function alreadyCleanTranscript(text) {
  if (!/^[\p{L}\p{N}'’ ]+[.!?]?$/u.test(text)) return false;
  const words = text.replace(/[.!?]$/, '').toLowerCase().split(/\s+/);
  return words.length <= 5 && !words.some((word, i) =>
    /^(um|uh|er|hmm|like|wait|actually)$/.test(word) || word === words[i - 1]);
}
export function pcmVoiceRoute({sidecar,voiceHud=()=>{},chat,captureVoiceChat,streamTranscribe,transcribe,cleanTranscript,realtimeSession,voiceContext,timeoutMs=150000,admissionTimeoutMs=10000}) {
  let busy=false;
  return async (req,res,json)=>{
    if(req.method!=='POST' || req.headers['content-type']!=='application/x-ndjson')throw Error('Expected PCM stream');
    if(busy){json(429,{error:'STT busy; do not replay'});return;}
    if(!transcribe && !streamTranscribe){json(503,{error:'STT not configured'});return;}
    const thread=sidecar.thread,admit=captureVoiceChat?.()??chat,turn=req.headers['x-craftmax-voice-turn'];
    if(!thread || !turn)throw Error('Voice turn required');
    busy=true;
    const abort=new AbortController(),signal=abort.signal;
    const timer=setTimeout(()=>{abort.abort();req.destroy();res.destroy();},timeoutMs);timer.unref();
    const disconnected=()=>abort.abort();res.once('close',disconnected);
    let timing={},ack,context;
    // Collect live hints; only the companion may construct the ASR prompt.
    try {context=voiceContext?.();} catch {context=undefined;}
    let prompt,session;
    let stream,unavailable=false,bytes=0,committed=false,tail='',text='';const chunks=[];
    const valid=()=>{signal.throwIfAborted();if(thread!==sidecar.thread)throw Error('Conversation changed');};
    const send=value=>{valid();if(res.writableLength>65536)throw Error('Voice client stalled');res.write(JSON.stringify(value)+'\n');};
    const partial=value=>{if(unavailable || committed)return;try {valid();if(typeof value!=='string' || value.length>4096)throw Error('Invalid transcript');text=value;voiceHud({state:'partial',turn,text});send({type:'partial',text});}catch{abort.abort();}};
    try {
      voiceHud({state:'listening',turn});
      res.writeHead(200,{'content-type':'application/x-ndjson','cache-control':'no-store'});res.flushHeaders();
      try {
        if(realtimeSession){session=await boundedOperation(()=>realtimeSession({context,signal}),{timeoutMs:4500,signal});valid();prompt=session.asr_prompt;}
        stream=streamTranscribe?.({onPartial:partial,signal,context,session});
      }catch{signal.throwIfAborted();unavailable=true;}
      for await(const chunk of req){
        valid();tail+=chunk.toString('utf8');
        let end;while((end=tail.indexOf('\n'))>=0){
          const line=tail.slice(0,end);tail=tail.slice(end+1);if(line.length>8192)throw Error('PCM frame too large');const e=JSON.parse(line);
          if(committed)throw Error('Audio after commit');
          if(e.type==='commit'){committed=true;timing=e.timing??{};ack=admit.receipt?.({source:'voice',timing},turn);continue;}
          if(e.type!=='pcm' || typeof e.audio!=='string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(e.audio))throw Error('Invalid PCM');
          const pcm=Buffer.from(e.audio,'base64');bytes+=pcm.length;
          if(!pcm.length || pcm.length>4800 || pcm.length%2 || bytes>5760000)throw Error('PCM limit');
          chunks.push(pcm); // bounded fallback only; the healthy path sends each chunk now.
          if(stream && !unavailable)try {await stream.append(pcm);}catch {signal.throwIfAborted();unavailable=true;stream.close();}
        }
        if(tail.length>8192)throw Error('PCM frame too large');
      }
      valid();if(!committed || tail || !bytes)throw Error('Incomplete PCM turn');
      if(stream && !unavailable)try {text=await stream.finish();}catch {signal.throwIfAborted();unavailable=true;stream.close();}
      if(!stream || unavailable){
        if(!transcribe)throw Error('Realtime unavailable');
        text=await transcribe(pcmWav(Buffer.concat(chunks)),{signal,contentType:'audio/wav',...(typeof prompt==='string'?{asrPrompt:prompt}:{})});
      }
      valid();if(typeof text!=='string' || !text.trim() || text.length>4096 || unsupportedChatControl.test(text) || isASRPromptEcho(text,prompt))throw Error('Invalid transcript');
      // No HTTP/provider fallback after admission: an uncertain send is never replayed.
      let finalText=text.trim(),cleaned;
      // Stage 2: fail-open cleaner. Final text (HUD subtitle, chat bubble, admission) is the cleaned one.
      if(alreadyCleanTranscript(finalText)) {
        if(ack?.id){sidecar.latency?.stage?.(ack.id,{cleaner_ms:0});sidecar.latency?.transcript?.(ack.id,{raw:text.trim(),cleaned:finalText});}
      } else if(cleanTranscript)try {
        cleaned=await boundedOperation(()=>cleanTranscript({raw:finalText,context,signal}),{timeoutMs:700,signal});valid();
        const next=typeof cleaned?.cleaned==='string'?cleaned.cleaned.trim():'';
        if(next && next.length<=4096 && !unsupportedChatControl.test(next))finalText=next;
        if(ack?.id){sidecar.latency?.stage?.(ack.id,{cleaner_ms:cleaned.cleaner_ms});sidecar.latency?.transcript?.(ack.id,{raw:cleaned.raw,cleaned:finalText});}
      } catch {signal.throwIfAborted();}
      if(isASRPromptEcho(finalText,prompt))throw Error('Invalid transcript');
      valid(); // Cleaner failure may fail open; conversation changes must never do so.
      const receipt=await boundedOperation(()=>admit(finalText,{source:'voice',...(Object.keys(timing).length?{timing}:{}),...(ack?{receipt_id:ack.id}:{})},turn),
        {timeoutMs:admissionTimeoutMs,signal,message:'Voice admission timed out; do not replay'});valid();send({type:'result',text:finalText,...(cleaned&&finalText!==text.trim()?{raw:text.trim()}:{}),...receipt});res.end();
    } catch {if(!res.destroyed){res.end(JSON.stringify({type:'error',error:'Voice failed; do not replay an uncertain turn'})+'\n');}}
    finally {abort.abort();stream?.close();clearTimeout(timer);res.off('close',disconnected);busy=false;}
  };
}