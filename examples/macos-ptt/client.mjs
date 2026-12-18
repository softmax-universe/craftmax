// Loopback-only client: no credentials, redirects, admission retries or history replay.
// HTTP chunks may split a sample. Forward complete samples immediately, in <=100ms
// frames, retaining at most one odd byte rather than buffering the whole reply.
export async function* pcmChunks(body,signal) {
  let bytes=0,tail=Buffer.alloc(0);
  try {for await(const chunk of body){
    signal?.throwIfAborted();bytes+=chunk.length;
    if(bytes>2_000_000)throw Error('PCM response too large');
    const data=tail.length?Buffer.concat([tail,chunk]):Buffer.from(chunk);
    const end=data.length-(data.length%2);
    for(let offset=0;offset<end;offset+=4800){
      signal?.throwIfAborted();yield data.subarray(offset,Math.min(offset+4800,end));
    }
    tail=data.subarray(end);
  }
  if(!bytes || tail.length)throw Error('Empty or truncated PCM');
  } finally {await body.cancel().catch(()=>{});}
}

import {capturePCM} from './capture.mjs';
import {MAX_STT_BYTES,STT_DEADLINE_MS} from './limits.mjs';
export function deckOrigin(value='http://127.0.0.1:25800') {
  const u=new URL(value);
  if(u.protocol!=='http:' || !['127.0.0.1','localhost','[::1]'].includes(u.hostname) ||
     u.username || u.password || u.origin!==value)throw Error('Expected exact HTTP loopback origin');
  return u.origin;
}
export async function bounded(response,limit) {
  if(!response.ok){await response.body?.cancel();throw Error(`Deck HTTP ${response.status}; do not replay an uncertain turn`);}
  const parts=[];let bytes=0;
  try {for await(const chunk of response.body){bytes+=chunk.length;if(bytes>limit)throw Error('Deck response too large');parts.push(chunk);}}
  finally {await response.body?.cancel().catch(()=>{});}
  return Buffer.concat(parts);
}
export class DeckClient {
  constructor({origin,transport=fetch}={}){this.origin=deckOrigin(origin);this.transport=transport;}
  request(path,{signal,timeoutMs=20000,...options}={}) {
    return this.transport(this.origin+path,{...options,headers:{Origin:this.origin,...options.headers},
      redirect:'error',signal:AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(timeoutMs)])});
  }
  capture(options) {
    return capturePCM(this.origin, {
      ...options,
      fallback: (audio, timing, signal) => this.transcribe(audio, signal ?? options?.signal, options?.turn, timing),
    });
  }
  async roster(signal) {
    const r=await this.request('/api/overview',{signal});
    return JSON.parse((await bounded(r,1_048_576)).toString());
  }
  async selectHelper(body,signal) {
    const r=await this.request('/api/helper',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({body}),signal});
    const value=JSON.parse((await bounded(r,4096)).toString());
    if(value.error || value.body!==body)throw Error('Helper switch not confirmed');
    return value;
  }
  async prewarm(signal) {
    const r=await this.request('/api/voice/prewarm',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',signal});
    return JSON.parse((await bounded(r,4096)).toString());
  }
  async hud(value) {
    // Short, bounded and independent of recording/admission. No retries or response retention.
    try {
      const r=await this.request('/api/voice/hud',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(value),signal:AbortSignal.timeout(750)});
      await r.body?.cancel();
    } catch {} // Older decks and unavailable optional HUDs are harmless.
  }
  async transcribe(audio,signal,turn,timing={}) {
    if(!Buffer.isBuffer(audio) || audio.length<=44 || audio.length>MAX_STT_BYTES ||
       audio.toString('ascii',0,4)!=='RIFF' || audio.toString('ascii',8,12)!=='WAVE')throw Error('Invalid/oversized WAV');
    const r=await this.request('/api/voice/stt',{method:'POST',headers:{'Content-Type':'audio/wav',...(timing.t_ptt_press?{'X-Craftmax-Ptt-Press':String(timing.t_ptt_press),'X-Craftmax-Ptt-Release':String(timing.t_ptt_release)}:{}),...(turn?{'X-Craftmax-Voice-Turn':turn}:{})},body:audio,signal,timeoutMs:STT_DEADLINE_MS});
    const value=JSON.parse((await bounded(r,16384)).toString());
    if(value.error || value.accepted!==true || typeof value.text!=='string')throw Error('Deck did not confirm chat admission; do not replay');
    return value;
  }
  async chat(text,signal,turn,timing) {
    if(typeof text!=='string' || !text.trim() || text.length>4096)throw Error('Invalid transcript');
    const body=JSON.stringify({text,source:'voice',timing});
    if(Buffer.byteLength(body)>16384)throw Error('Transcript too large');
    const r=await this.request('/api/chat',{method:'POST',headers:{'Content-Type':'application/json',...(turn?{'X-Craftmax-Voice-Turn':turn}:{})},body,signal});
    const value=JSON.parse((await bounded(r,16384)).toString());
    if(value.error || value.accepted!==true)throw Error('Deck did not confirm chat admission; do not replay');
    return {...value,text};
  }

  async speak(id,signal) {
    if(typeof id!=='string' || !id || id.length>1024)throw Error('Invalid reply ID');
    const lifetime=new AbortController();
    signal=AbortSignal.any([...(signal?[signal]:[]),lifetime.signal]);
    const r=await this.request('/api/voice/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,format:'pcm'}),signal});
    if(!r.ok || r.headers.get('content-type')!=='audio/pcm;rate=24000;channels=1;format=s16le'){
      await r.body?.cancel();throw Error('Expected 24 kHz s16le mono PCM');
    }
    const chunks=pcmChunks(r.body,signal);
    // Iterator.return() alone queues behind a pending next(); abort the HTTP
    // transport first so a native failure also releases a stalled network read.
    chunks.cancel=reason=>lifetime.abort(reason);
    return chunks;
  }
  async stream(onEvent,signal) {
    // Stream lifetime is session-bound, unlike individual HTTP requests.
    const r=await this.transport(this.origin+'/api/stream',{headers:{Origin:this.origin},redirect:'error',signal});
    if(!r.ok || !r.headers.get('content-type')?.startsWith('text/event-stream')){
      await r.body?.cancel();throw Error('Deck stream unavailable');
    }
    const decoder=new TextDecoder();let pending='';
    try {for await(const chunk of r.body){
      pending+=decoder.decode(chunk,{stream:true}).replaceAll('\r\n','\n');
      if(Buffer.byteLength(pending)>1_048_576)throw Error('Deck event too large');
      let end;while((end=pending.indexOf('\n\n'))>=0){
        const frame=pending.slice(0,end);pending=pending.slice(end+2);
        const lines=frame.split('\n'),type=lines.find(l=>l.startsWith('event:'))?.slice(6).trim();
        const data=lines.filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');
        if(type && data)onEvent(type,JSON.parse(data));
      }
    }} finally {await r.body?.cancel().catch(()=>{});}
    if(!signal.aborted)throw Error('Deck stream closed');
  }
}
