// OpenAI-compatible audio egress. Credentials and endpoint are host configuration only.
export function providerTTS({key, endpoint='https://api.openai.com/v1/audio/speech',
  model='gpt-4o-mini-tts', voice='alloy', speed=1.25, transport=fetch}) {
  if (!key || new URL(endpoint).protocol !== 'https:') throw Error('HTTPS TTS and server key required');
  if (!['number','string'].includes(typeof speed) || String(speed).trim()==='' || !Number.isFinite(Number(speed)))
    throw Error('Finite TTS speed required');
  speed=Math.max(0.5,Math.min(2.0,Number(speed)));
  return async (text,{signal,format='mp3'}) => {
    if (!['mp3','pcm'].includes(format)) throw Error('Unsupported TTS format');
    const response = await transport(endpoint,{method:'POST',signal,redirect:'error',
      headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},
      body:JSON.stringify({model,voice,speed,input:text,response_format:format,
        ...(model==='gpt-4o-mini-tts'?{instructions:'Speak briskly, naturally, and concisely.'}:{})})});
    if (!response.ok) {await response.body?.cancel();throw Error('TTS failed');}
    // PCM is raw 24 kHz signed 16-bit LE mono, not a WAV container. Bound it
    // incrementally; cancellation/backpressure propagate to the provider body.
    if (format === 'pcm') {
      let bytes=0;
      return response.body.pipeThrough(new TransformStream({
        transform(chunk,controller) {
          bytes+=chunk.byteLength;if(bytes>2_000_000)throw Error('TTS response limit');
          controller.enqueue(chunk);
        },
        flush() {if(!bytes)throw Error('Empty TTS response');},
      }),{signal});
    }
    const reader=response.body.getReader(), parts=[];let bytes=0;
    try {
      while (true) {
        const {done,value}=await reader.read();if(done)break;
        bytes+=value.length;if(bytes>2_000_000)throw Error('TTS response limit');parts.push(value);
      }
    } finally {await reader.cancel().catch(()=>{});}
    if (!bytes) throw Error('Empty TTS response');
    return Buffer.concat(parts);
  };
}
