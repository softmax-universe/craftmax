// Opt-in subscription runner. Model IDs form a NEW cohort, never default-panel history.
import {plannedPaperPort} from './planned-paper-port.mjs';
import {liveHelper,STOCK} from './live-helper.mjs';
import {accountCall,createUsageLogger} from '../../minds/model-port/usage.js';
export const panel=[{provider:'anthropic',modelId:'claude-sonnet-5-5',role:'primary'},{provider:'openai',modelId:'gpt-6.1-sol',role:'second'}];
export async function provision({signal,ledger}){
 signal.throwIfAborted();
 const endpoint='http://100.104.201.88:8765/v1/chat/completions',key=process.env.POOL_LLM_API_KEY;
 if(!key)throw Error('subscription pool credential unavailable');
 const logger=createUsageLogger({path:process.env.CRAFTMAX_USAGE_LOG}),helperModel='gpt-6-luna';
 const plan=liveHelper({ledger,endpoint,key,modelId:helperModel,prices:{input:0,output:0},billingMode:'subscription'});
 const port={mode:'live',async complete(request,{signal}={}){
  const hold=ledger.reserve(0);if(!hold)throw Error('spend cap reached');let cost=null;
  try{return await accountCall({component:'build-quality-judge',provider:request.provider,model:request.modelId,billing_mode:'subscription'},async report=>{
   // The pool passes content blocks through to each vendor's native API.
   const labels=request.layer==='pairwise'?['Image A:','Image B:']:['Scanned build contact sheet (eight labelled views):'];
   const content=request.images.flatMap((im,i)=>[{type:'text',text:labels[i]},request.provider==='anthropic'?{type:'image',source:{type:'base64',media_type:im.mimeType,data:im.data}}:{type:'image_url',image_url:{url:`data:${im.mimeType};base64,${im.data}`}}]);
   content.push({type:'text',text:JSON.stringify(request.prompt)+'\nReply with ONLY one JSON object matching "output". No prose, no code fence.'});
   const res=await fetch(endpoint,{method:'POST',headers:{authorization:`Bearer ${key}`,'content-type':'application/json'},body:JSON.stringify({model:request.modelId,max_completion_tokens:3000,messages:[{role:'user',content}]}),signal:AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(60000)])});
   if(!res.ok)throw Error(`subscription judge status ${res.status}`);
   const json=await res.json();if(json.model!==request.modelId)throw Error('subscription judge identity mismatch');
   report({usage:json.usage});cost=0;
   const text=json.choices?.[0]?.message?.content??'',match=text.match(/\{[\s\S]*\}/);
   // As in liveJudgePort, bind the reply to this call, not a model echo.
   return {...JSON.parse(match?.[0]??text),binding:request.binding};
  },{logger});}finally{hold.settle(cost);}
 }};
 return {spendLedger:ledger,helperModelIds:[helperModel],criticModelIds:[],panel,port,
  physicalPort:plannedPaperPort({mode:'live-paper',plan,stock:()=>STOCK})};
}
