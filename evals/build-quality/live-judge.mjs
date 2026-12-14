// Live vision judge transport behind the BQ-2 port: complete(request,{signal}) -> reply.
// Keys come only from the process environment (operator token broker injects them
// into this one command). Nothing but images, request text and the rubric is sent.
// Error bodies are never read, logged or returned: they may echo request content.
import {bindJudgeReply} from './judge-reply.mjs';
import {withJudgeMetadata} from './judge-diagnostics.mjs';
import {accountCall,parseUsage,estimateCost,createUsageLogger,DEFAULT_PRICES} from '../../minds/model-port/usage.js';
export const JUDGE_PRICES=Object.freeze({
  ...DEFAULT_PRICES,
  'anthropic:claude-sonnet-4-5-20250929':{input:3,output:15},
  'anthropic:claude-sonnet-5-5':{input:2,output:10},
  'openai:gpt-5.1':{input:1.25,output:10}
});
const KEYS={anthropic:'ANTHROPIC_API_KEY',openai:'OPENAI_API_KEY'};
const URLS={anthropic:'https://api.anthropic.com/v1/messages',openai:'https://api.openai.com/v1/chat/completions'};
function parts(request) {
  const text=`${JSON.stringify(request.prompt)}\nReply with ONLY one JSON object shaped exactly like the value of the "output" field above: its top-level keys are the keys inside "output". Do not repeat "instruction" or wrap the answer in "output". No prose, no code fence.`;
  const labels=request.layer==='pairwise'?['Image A:','Image B:']:['Scanned build contact sheet (eight labelled views):'];
  return {text,labels};
}
function body(request,{maxTokens}) {
  const {text,labels}=parts(request);
  if(request.provider==='anthropic') {
    const content=request.images.flatMap((im,i)=>[{type:'text',text:labels[i]},{type:'image',source:{type:'base64',media_type:im.mimeType,data:im.data}}]);
    return {model:request.modelId,max_tokens:maxTokens,messages:[{role:'user',content:[...content,{type:'text',text}]}]};
  }
  const content=request.images.flatMap((im,i)=>[{type:'text',text:labels[i]},{type:'image_url',image_url:{url:`data:${im.mimeType};base64,${im.data}`}}]);
  return {model:request.modelId,max_completion_tokens:maxTokens,messages:[{role:'user',content:[...content,{type:'text',text}]}]};
}
function extract(provider,json) {
  const text=provider==='anthropic'?json?.content?.filter(c=>c.type==='text').map(c=>c.text).join(''):json?.choices?.[0]?.message?.content;
  return text;
}
export function liveJudgePort({env=process.env,fetchImpl=globalThis.fetch,ledger,prices=JUDGE_PRICES,
  maxTokens=1500,callTimeoutMs=60000,logger=createUsageLogger({path:env.CRAFTMAX_USAGE_LOG,prices})}={}) {
  if(!ledger)throw new TypeError('spend ledger required');
  if(!Number.isSafeInteger(maxTokens)||maxTokens<1||maxTokens>1500)throw new TypeError('invalid output limit');
  return {
    mode:'live',
    async complete(request,{signal}={}) {
      const {provider,modelId}=request,key=env[KEYS[provider]],price=prices[`${provider}:${modelId}`];
      if(!URLS[provider]||!key||!price)throw new Error('judge provider unavailable');
      // Frozen model context ceilings bound billable input (including vision).
      const contextTokens={'anthropic:claude-sonnet-4-5-20250929':200000,'anthropic:claude-sonnet-5-5':1000000,'openai:gpt-5.1':400000}[`${provider}:${modelId}`];
      if(!contextTokens)throw new Error('judge cost bound unavailable');
      const hold=ledger.reserve((contextTokens*price.input+maxTokens*price.output)/1e6);
      if(!hold)throw new Error('spend cap reached');
      let usd=null;
      try {
        return await accountCall({component:'build-quality-judge',provider,model:modelId,billing_mode:'metered'},async report=>{
          const headers=provider==='anthropic'?{'x-api-key':key,'anthropic-version':'2023-06-01','content-type':'application/json'}
            :{authorization:`Bearer ${key}`,'content-type':'application/json'};
          const res=await fetchImpl(URLS[provider],{method:'POST',headers,body:JSON.stringify(body(request,{maxTokens})),
            signal:AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(callTimeoutMs)])});
          if(!res.ok)throw new Error(`judge provider status ${res.status}`);
          const json=await res.json();
          report({usage:json.usage});usd=estimateCost(parseUsage(json.usage),price);
          const reply=extract(provider,json);
          // The transport, not the model, carries the request binding for this exact call.
          return withJudgeMetadata(bindJudgeReply(reply,request.binding),{stopReason:provider==='anthropic'?json.stop_reason:json.choices?.[0]?.finish_reason});
        },{logger});
      } finally {hold.settle(usd);}
    }
  };
}
