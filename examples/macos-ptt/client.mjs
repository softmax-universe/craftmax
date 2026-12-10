// Loopback-only client: no credentials, redirects, automatic retries or history replay.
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
  request(path,{signal,...options}={}) {
    return this.transport(this.origin+path,{...options,headers:{Origin:this.origin,...options.headers},
      redirect:'error',signal:AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(20000)])});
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
  async transcribe(audio,signal,turn) {
    if(!Buffer.isBuffer(audio) || audio.length<=44 || audio.length>1_000_000 ||
       audio.toString('ascii',0,4)!=='RIFF' || audio.toString('ascii',8,12)!=='WAVE')throw Error('Invalid/oversized WAV');
    const r=await this.request('/api/voice/stt',{method:'POST',headers:{'Content-Type':'audio/wav',...(turn?{'X-Craftmax-Voice-Turn':turn}:{})},body:audio,signal});
    const value=JSON.parse((await bounded(r,16384)).toString());
    if(value.error || value.accepted!==true || typeof value.text!=='string')throw Error('Deck did not confirm chat admission; do not replay');
    return value;
  }
  async chat(text,signal,turn) {
    if(typeof text!=='string' || !text.trim() || text.length>4096)throw Error('Invalid transcript');
    const body=JSON.stringify({text,source:'voice'});
    if(Buffer.byteLength(body)>16384)throw Error('Transcript too large');
    const r=await this.request('/api/chat',{method:'POST',headers:{'Content-Type':'application/json',...(turn?{'X-Craftmax-Voice-Turn':turn}:{})},body,signal});
    const value=JSON.parse((await bounded(r,16384)).toString());
    if(value.error || value.accepted!==true)throw Error('Deck did not confirm chat admission; do not replay');
    return {...value,text};
  }
  async speak(id,signal) {
    if(typeof id!=='string' || !id || id.length>1024)throw Error('Invalid reply ID');
    const r=await this.request('/api/voice/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id}),signal});
    if(r.headers.get('content-type')!=='audio/mpeg'){await r.body?.cancel();throw Error('Expected MP3');}
    const audio=await bounded(r,2_000_000);if(!audio.length)throw Error('Empty MP3');return audio;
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
    if(!signal.aborted)throw Error('Deck stream closed; relaunch to reconnect (no replay)');
  }
}
