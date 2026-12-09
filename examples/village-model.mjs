// Explicit opt-in demo host adapter. No credentials/provider defaults in minds/.
import {accountCall} from '../minds/model-port/usage.js';
export function openAIBackend({env=process.env, fetchImpl=fetch, usageLogger}={}) {
  if(!env.OPENAI_API_KEY || !env.LLM_MODEL)throw Error('Set OPENAI_API_KEY and LLM_MODEL for the village demo');
  const base=new URL(env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1');
  if(base.username || base.password || base.search || base.hash
    || (base.protocol!=='https:' && !(base.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(base.hostname))))
    throw Error('LLM endpoint must use HTTPS (HTTP allowed only on loopback)');
  const usageMetadata={component:'village',provider:env.LLM_PROVIDER ?? (base.hostname==='api.openai.com'?'openai':'openai-compatible'),
    model:env.LLM_MODEL,billing_mode:env.LLM_BILLING_MODE ?? 'api'};
  return {usageMetadata, async complete(request, {onUsage, signal}={}) {
    return accountCall(usageMetadata, async report => {
    const response=await fetchImpl(`${base.href.replace(/\/$/,'')}/chat/completions`,{
      method:'POST', redirect:'error', signal:signal ? AbortSignal.any([signal,AbortSignal.timeout(8_000)]) : AbortSignal.timeout(8_000),
      headers:{authorization:`Bearer ${env.OPENAI_API_KEY}`,'content-type':'application/json'},
      body:JSON.stringify({model:env.LLM_MODEL,temperature:0.6,max_tokens:64,
        response_format:{type:'json_object'},
        messages:[{role:'system',content:'You direct a Minecraft village. Select a line ID from the supplied vocabulary. Output only {"line":"ID"}.'},
          {role:'user',content:request.prompt}]}),
    });
    if(!response.ok)throw Error('Village model request failed'); // never log provider error/key
    // Bound streamed bytes, including chunked responses without Content-Length.
    const reader=response.body.getReader(); let bytes=0, text='';
    const decoder=new TextDecoder();
    try {
      while(true) {
        const {value,done}=await reader.read(); if(done)break;
        bytes+=value.byteLength; if(bytes>16_384)throw Error('Village model response too large');
        text+=decoder.decode(value,{stream:true});
      }
      text+=decoder.decode();
    } finally {await reader.cancel();}
    const responseBody=JSON.parse(text);
    report({usage:responseBody.usage, model:responseBody.model ?? env.LLM_MODEL});
    return JSON.parse(responseBody.choices[0].message.content);
    }, {logger:usageLogger,onUsage});
  }};
}
