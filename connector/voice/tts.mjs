// OpenAI-compatible audio egress. Credentials and endpoint are host configuration only.
export function providerTTS({key, endpoint='https://api.openai.com/v1/audio/speech',
  model='gpt-4o-mini-tts', voice='alloy', transport=fetch}) {
  if (!key || new URL(endpoint).protocol !== 'https:') throw Error('HTTPS TTS and server key required');
  return async (text,{signal}) => {
    const response = await transport(endpoint,{method:'POST',signal,redirect:'error',
      headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},
      body:JSON.stringify({model,voice,input:text,response_format:'mp3'})});
    if (!response.ok) {await response.body?.cancel();throw Error('TTS failed');}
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
