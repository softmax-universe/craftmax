// Voice is another ingress to host-pinned chat, never mc.heard or a new app.
import {isASRPromptEcho} from '../../connector/voice/transcript-guard.mjs';
import {realtimeSTT} from '../../connector/voice/realtime-stt.mjs';
import {cogletVoice} from './coglet-voice.mjs';
import {unsupportedChatControl} from './native-chat-text.mjs';
import {providerSTT} from '../../connector/voice/sidecar.mjs'; import {providerTTS} from '../../connector/voice/tts.mjs';
import {openAIProvider} from '../voice-companion/provider.mjs';
import {deckSessionConfig} from './voice-session.mjs';
import {MAX_STT_BYTES,STT_DEADLINE_MS} from '../../connector/voice/limits.mjs';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {randomUUID} from 'node:crypto';
export function configuredVoice(env=process.env, companion=cogletVoice({env,bin:env.COGLET_BIN})) {
  if (!env.OPENAI_API_KEY) return {}; return {transcribe:providerSTT({key:env.OPENAI_API_KEY,endpoint:env.VOICE_STT_ENDPOINT,model:env.VOICE_STT_MODEL,language:env.VOICE_STT_LANGUAGE,prompt:env.VOICE_STT_PROMPT}),
    speak:providerTTS({key:env.OPENAI_API_KEY,endpoint:env.VOICE_TTS_ENDPOINT,model:env.VOICE_TTS_MODEL,voice:env.VOICE_TTS_VOICE,speed:env.VOICE_TTS_SPEED,retries:env.VOICE_TTS_RETRIES===undefined?undefined:Number(env.VOICE_TTS_RETRIES)}),
    streamTranscribe:realtimeSTT({realtimeSession:companion.realtimeSession}),
    realtimeSession:companion.realtimeSession,
    cleanTranscript:env.VOICE_CLEANER==='off'?undefined:companion.cleanTranscript,
    close:()=>companion.close(),
    realtime:openAIProvider({key:env.OPENAI_API_KEY,config:deckSessionConfig}),
  }; }
export const voiceFailure=(kind,error,tail,log=console.warn)=>{
  const status=Number.isInteger(error?.status)?error.status:undefined;
  log(`[voice] ${kind} failed: status=${status??'none'} attempts=${error?.attempts??1} ${error?.message??error}`);
  return Error(`${kind} failed${status?` (HTTP ${status})`:''}; ${tail}`);
};
// Retry only before audio headers/body have been sent. Provider-owned exhausted
// retries must not multiply into another series of requests.
const transientTTS = error => (error?.status >= 500 && error.status < 600) ||
  (!error?.status && (error instanceof TypeError || ['ECONNRESET','ECONNREFUSED','ETIMEDOUT','EAI_AGAIN'].includes(error?.code ?? error?.cause?.code)));
async function speakWithRetry(provider,text,options,valid) {
  for (let attempt=0; ; attempt++) {
    options.signal.throwIfAborted();
    if (!valid()) throw Error('Conversation changed; discarded speech');
    try {return await provider(text,options);} catch (error) {
      if (attempt || options.signal.aborted || error?.attempts > 1 || !transientTTS(error)) throw error;
    }
  }
}
export function voiceRoutes({sidecar,chat,captureVoiceChat,transcribe,speak,timeoutMs,log=console.warn}) {
  const busy=new Set(), recordings=new Map();
  return async (req,res,json) => {
    const stt=req.url === '/api/voice/stt', kind=stt?'STT':'TTS';
    if (req.method !== 'POST') throw Error('Method not allowed');
    const provider=stt?transcribe:speak;
    if (!provider) {json(503,{error:`${kind} not configured on this server`});return;}
    const type=(req.headers['content-type']??'').toLowerCase();
    const recordingId=req.headers['x-craftmax-ptt'];
    if (stt && recordingId==='start') {
      if (!req.headers.origin) throw Error('Exact voice Origin required');
      if (type || req.headers['transfer-encoding'] || Number(req.headers['content-length']??0)!==0)
        throw Error('Expected empty PTT start request');
      const thread=sidecar.thread, now=Date.now();
      if (!thread) throw Error('CraftMax conversation not ready');
      for (const [id,recording] of recordings) {
        if (recording.expiresAt<=now || recording.thread!==thread) recordings.delete(id);
      }
      if (recordings.size>=64) recordings.delete(recordings.keys().next().value);
      const admit=captureVoiceChat?.() ?? chat;
      const id=randomUUID();
      recordings.set(id,{admit,thread,expiresAt:now+60_000});
      json(200,{id});
      return;
    }
    if (busy.has(kind)) {json(429,{error:`${kind} busy; do not replay`});return;}
    let recording;
    // Browser audio must use start-time custody. Native WAV and originless
    // programmatic STT callers still use the upload-time capture.
    if (stt && (recordingId!==undefined || req.headers['sec-fetch-site'] ||
        (req.headers.origin && type.startsWith('audio/webm')))) {
      recording=recordings.get(recordingId);
      recordings.delete(recordingId);
      if (!recording || recording.expiresAt<=Date.now() || recording.thread!==sidecar.thread)
        throw Error('PTT recording session missing or expired; start a new recording');
    }
    busy.add(kind); const abort=new AbortController(), signal=AbortSignal.any([abort.signal,AbortSignal.timeout(timeoutMs??(stt?STT_DEADLINE_MS:15000))]); const disconnected=()=>abort.abort();res.once('close',disconnected);
    // Bound slow uploads too, not only provider inference. A closed socket cannot admit chat.
    const uploadTimer=setTimeout(()=>req.destroy(),stt?30000:5000); try {
      const admit = stt ? (recording?.admit ?? captureVoiceChat?.() ?? chat) : undefined;
      const timing={};for(const [k,h] of [['t_ptt_press','x-craftmax-ptt-press'],['t_ptt_release','x-craftmax-ptt-release']]){const n=Number(req.headers[h]);if(req.headers[h]&&Number.isFinite(n))timing[k]=n;}
      const ack=stt ? admit.receipt?.({source:'voice',timing},req.headers['x-craftmax-voice-turn']) : undefined;
      if (stt ? !/^audio\/(?:wav|webm(?:\s*;\s*codecs=opus)?)$/.test(type) : type.split(';')[0] !== 'application/json')
        throw Error(stt?'Expected audio/webm (Opus) or audio/wav':'Expected application/json');
      const limit=stt?MAX_STT_BYTES:4096;       if (Number(req.headers['content-length'])>limit) throw Error('Request too large');
      let bytes=0;const chunks=[];
      for await (const chunk of req) {
        bytes+=chunk.length;if(bytes>limit)throw Error('Request too large');chunks.push(chunk);
      }
      clearTimeout(uploadTimer);signal.throwIfAborted();
      const body=Buffer.concat(chunks); if (!bytes)throw Error('Empty voice request');
      const thread=recording?.thread ?? sidecar.thread; if (!thread)throw Error('CraftMax conversation not ready');
      if (sidecar.thread!==thread)throw Error('Conversation changed; discarded recording');
      if (stt) {
        let text; try {text=await provider(body,{signal,contentType:type === 'audio/wav' ? 'audio/wav' : 'audio/webm'});} catch(error) {throw voiceFailure('STT',error,'check server configuration or retry a new turn',log);}
        signal.throwIfAborted(); if (sidecar.thread !== thread)throw Error('Conversation changed; discarded transcript');
        if (typeof text !== 'string' || !text.trim() || text.length>4096 || unsupportedChatControl.test(text) || isASRPromptEcho(text))throw Error('Invalid or empty transcript');
        text=text.trim(); // chat() rechecks live helper/owner and relay custody at actual admission.
        const receipt=await admit(text,{source:'voice',...(Object.keys(timing).length?{timing}:{}),...(ack?{receipt_id:ack.id}:{})},req.headers['x-craftmax-voice-turn']); json(200,{text,...receipt});
      } else {
        const p=JSON.parse(body); // Speak only already-projected helper replies, not caller-supplied prose,
        // owner messages, diagnostics or foreign history.
        const format=p.format ?? 'mp3';
        if (!['mp3','pcm'].includes(format))throw Error('Unsupported TTS format');
        const message=sidecar.view.chat.find(m=>m.id===p.id && m.thread===thread);
        if (!message || !['cogent','assistant'].includes(message.role) || typeof message.text !== 'string' ||
            !message.text.trim() || message.text.length>4096)throw Error('Expected a retained helper reply (max 4096 characters)');
        let audio; try {audio=await speakWithRetry(provider,message.text,{signal,format},()=>sidecar.thread===thread);} catch(error) {throw voiceFailure('TTS',error,'check server configuration',log);}
        if (format === 'pcm') {
          signal.throwIfAborted();
          // pipeline owns drain/backpressure, upstream cancellation and socket
          // destruction on partial failure. Never turn a truncated stream into
          // a successful EOF or expose raw provider errors to diagnostics.
          let bytes=0;
          const limit=new Transform({transform(chunk,_encoding,done) {
            bytes+=chunk.length;done(bytes>2_000_000?Error('TTS response limit'):null,chunk);
          },flush(done) {done(bytes?null:Error('Empty TTS response'));}});
          try {
            res.writeHead(200,{'content-type':'audio/pcm;rate=24000;channels=1;format=s16le','cache-control':'no-store','x-content-type-options':'nosniff'});
            await pipeline(Readable.fromWeb(audio),limit,res,{signal});
          } catch {abort.abort();res.destroy();throw Error('TTS failed; check server configuration');}
          return;
        }
        signal.throwIfAborted(); if (!Buffer.isBuffer(audio) || !audio.length || audio.length>2_000_000)throw Error('Invalid TTS audio');
        res.writeHead(200,{'content-type':'audio/mpeg','content-length':audio.length,'cache-control':'no-store','x-content-type-options':'nosniff'});
        res.end(audio); }
    } finally {clearTimeout(uploadTimer);res.off('close',disconnected);busy.delete(kind); }
  };
}
