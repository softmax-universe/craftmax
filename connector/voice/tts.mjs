// OpenAI-compatible audio egress. Credentials and endpoint are host configuration only.
export function providerTTS({key, endpoint='https://api.openai.com/v1/audio/speech',
  model='gpt-4o-mini-tts', voice='alloy', speed=1.25, transport=fetch,
  retries=2, backoffMs=250, sleep=ms=>new Promise(r=>setTimeout(r,ms))}) {
  if (!key || new URL(endpoint).protocol !== 'https:') throw Error('HTTPS TTS and server key required');
  if (!['number','string'].includes(typeof speed) || String(speed).trim()==='' || !Number.isFinite(Number(speed)))
    throw Error('Finite TTS speed required');
  speed=Math.max(0.5,Math.min(2.0,Number(speed)));
  if (!Number.isInteger(retries) || retries < 0 || retries > 2)
    throw Error('TTS retries must be an integer from 0 to 2');
  if (!Number.isFinite(backoffMs) || backoffMs < 0 || backoffMs > 2000)
    throw Error('TTS backoff must be between 0 and 2000 ms');
  return async (text,{signal,format='mp3'}) => {
    if (!['mp3','pcm'].includes(format)) throw Error('Unsupported TTS format');
    // Bounded retry for transient provider/network faults only (429, 5xx, transport
    // errors). Auth/validation failures (other 4xx) are not retried. The real HTTP
    // status is preserved on the error (never the provider body or credentials).
    let response, failure;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt) await sleep(backoffMs * 2 ** (attempt - 1));
      signal?.throwIfAborted();
      failure = undefined;
      try {
        response = await transport(endpoint,{method:'POST',signal,redirect:'error',
          headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},
          body:JSON.stringify({model,voice,speed,input:text,response_format:format,
            ...(model==='gpt-4o-mini-tts'?{instructions:'Speak briskly, naturally, and concisely.'}:{})})});
      } catch (error) {
        if (signal?.aborted) throw error;
        failure = Object.assign(Error('TTS failed (network error)'),{attempts:attempt+1,cause:error?.code ?? error?.name});
        continue;
      }
      if (response.ok) break;
      failure = Object.assign(Error(`TTS failed (HTTP ${response.status})`),{status:response.status,attempts:attempt+1});
      try { await response.body?.cancel(); } catch { /* Preserve the HTTP failure if cleanup fails. */ }
      if (response.status !== 429 && response.status < 500) break;
    }
    if (failure) throw failure;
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
