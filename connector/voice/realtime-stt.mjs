// Server-only transcription socket; PCM is 24 kHz signed little-endian mono.
import {WebSocket} from 'ws';
import {properNamePrompt,isASRPromptEcho} from './voice-context.mjs';
export function realtimeSTT({key,model='gpt-4o-mini-transcribe',connect=(url,options)=>new WebSocket(url,options),timeoutMs=4000}={}) {
  if(!['gpt-4o-transcribe','gpt-4o-mini-transcribe'].includes(model))throw Error('Unsupported Realtime STT model');
  return ({onPartial=()=>{},signal,prompt}={}) => {
    const biased=properNamePrompt(prompt);
    const ws=connect('wss://api.openai.com/v1/realtime?intent=transcription',{
      headers:{Authorization:`Bearer ${key}`},maxPayload:65536,handshakeTimeout:timeoutMs});
    let failed,ready=false,closed=false,bytes=0,next=0;
    const pending=[],segments=new Map();
    let resolveReady,rejectReady,wake;
    const readiness=new Promise((resolve,reject)=>{resolveReady=resolve;rejectReady=reject;});
    // A socket can fail before the first append/finish consumer attaches.
    readiness.catch(()=>{});
    const text=()=>[...segments.values()].sort((a,b)=>a.index-b.index).map(s=>s.text).join(' ').trim();
    const fail=()=>{if(closed || failed)return;clearTimeout(timer);failed=Error('Realtime transcription unavailable');rejectReady(failed);wake?.();ws.terminate();};
    const send=value=>{if(ws.bufferedAmount>256000)throw Error('Realtime backpressure');ws.send(JSON.stringify(value));};
    const commit=()=>{if(bytes>=4800){send({type:'input_audio_buffer.commit'});pending.push(next++);bytes=0;}};
    const timer=setTimeout(fail,timeoutMs);timer.unref();
    ws.on('open',()=>{try {send({type:'session.update',session:{type:'transcription',audio:{input:{format:{type:'audio/pcm',rate:24000},transcription:{model,...(biased?{prompt:biased}:{})},turn_detection:null}}}});}catch{fail();}});
    ws.on('message',raw=>{try {
      const e=JSON.parse(raw);
      if(e.type==='error' || e.type==='conversation.item.input_audio_transcription.failed'){fail();return;}
      if(e.type==='session.updated'){ready=true;clearTimeout(timer);resolveReady();}
      if(e.type==='input_audio_buffer.committed'){
        const index=pending.shift();if(index===undefined)throw Error('Unexpected commit');
        segments.set(e.item_id,{index,text:'',done:false});
      }
      if(e.type==='conversation.item.input_audio_transcription.delta' || e.type==='conversation.item.input_audio_transcription.completed'){
        const s=segments.get(e.item_id);if(!s)throw Error('Unknown transcription item');
        if(e.type.endsWith('.completed')){s.text=e.transcript;s.done=true;}else s.text+=e.delta??'';
        if(typeof s.text!=='string' || text().length>4096)throw Error('Transcript limit');
        onPartial(text());wake?.();
      }
    }catch{fail();}});
    ws.on('error',fail);ws.on('close',()=>{if(!closed)fail();});
    const abort=()=>{closed=true;clearTimeout(timer);rejectReady(Error('Cancelled'));wake?.();ws.terminate();};
    signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
    return {
      async append(pcm){if(!Buffer.isBuffer(pcm) || !pcm.length || pcm.length>4800 || pcm.length%2)throw Error('Invalid PCM frame');await readiness;signal?.throwIfAborted();if(failed || closed)throw failed??Error('Closed');
        send({type:'input_audio_buffer.append',audio:pcm.toString('base64')});bytes+=pcm.length;
        // Manual PTT: commit one-second segments so deltas arrive during a hold.
        if(bytes>=48000)commit();
      },
      async finish(){await readiness;signal?.throwIfAborted();if(failed || closed)throw failed??Error('Closed');
        // OpenAI requires >=100 ms per commit. Pad only the final short tail.
        if(bytes && bytes<4800){send({type:'input_audio_buffer.append',audio:Buffer.alloc(4800-bytes).toString('base64')});bytes=4800;}
        commit();
        const end=Date.now()+timeoutMs;
        while(pending.length || [...segments.values()].some(s=>!s.done)){
          if(failed || closed)throw failed??Error('Closed');signal?.throwIfAborted();
          const left=end-Date.now();if(left<=0)throw Error('Realtime final timeout');
          await new Promise(resolve=>{const t=setTimeout(resolve,left);wake=()=>{clearTimeout(t);resolve();};});
        }
        if(!ready || !text())throw Error('Empty transcript');return isASRPromptEcho(text(),biased)?'':text();
      },
      close(){closed=true;clearTimeout(timer);rejectReady(Error('Closed'));wake?.();signal?.removeEventListener('abort',abort);ws.terminate();},
    };
  };
}
export function pcmWav(pcm){
  const h=Buffer.alloc(44);h.write('RIFF');h.writeUInt32LE(pcm.length+36,4);h.write('WAVEfmt ',8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(24000,24);h.writeUInt32LE(48000,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(pcm.length,40);return Buffer.concat([h,pcm]);
}
