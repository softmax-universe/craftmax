// Bounded, model-pluggable design-only helper. No transcript or server identity leaves the host.
import {parseDesign} from '../../minds/design/index.js';
import {accountCall,parseUsage,estimateCost,createUsageLogger} from '../../minds/model-port/usage.js';
export const HELPER_MODEL='gpt-4.1-mini';
const price={input:0.4,output:1.6};
export const STOCK=Object.freeze({'minecraft:white_wool':384,'minecraft:black_wool':192,'minecraft:oak_planks':384,'minecraft:stone_bricks':384,'minecraft:red_wool':192,'minecraft:green_wool':192});
const instruction=`You design small recognizable Minecraft voxel sculptures. Return ONLY JSON: {"version":1,"parts":[...]}, or {"type":"refused"|"question","reason":"..."}.
Parts have unique id and op. box/ellipsoid/sphere/cylinder/cone: min:[x,y,z],size:[x,y,z],block. sphere sizes equal; cylinder/cone vertical y. Optional shell:true. line: from,to,block. group: children. Each op can translate:[x,y,z] or mirror:{axis:"x"|"y"|"z",at:integer,keep:true}. Parts compose last-writer-wins. No code, URLs or imports.
Fit all cells within [0,0,0]..[11,11,11]. y=0 touches the ground. Use connected, supported forms: no floating components. Design all sides, not just front. Distinct named parts, recognizable proportions, contrasting details; never just a cuboid. Four-legged animals need four separated legs supporting one torso, head, muzzle and contrasting features. Buildings need an actual open 1x2 doorway into hollow interior. Use ONLY provided stock and no more than its counts. Keep sculptures compact (prefer 100-250 cells) so physical building finishes in ten minutes. No request for more material unless truly impossible.`;
export function liveHelper({ledger,env=process.env,fetchImpl=globalThis.fetch,modelId=HELPER_MODEL,endpoint='https://api.openai.com/v1/chat/completions',key=env.OPENAI_API_KEY,prices=price,billingMode='metered',logger=createUsageLogger({path:env.CRAFTMAX_USAGE_LOG,prices:{[`openai:${modelId}`]:prices}})}={}){
 if(!ledger)throw Error('shared ledger required');
 return async function plan({request,stock,signal}){
  if(!key)throw Error('helper provider unavailable');
  const text=JSON.stringify({instruction,request,stock});
  // Conservative UTF-8 byte bound (BPE tokens cannot exceed bytes), plus fixed framing.
  const maxTokens=6000,hold=ledger.reserve(((Buffer.byteLength(text)+1024)*prices.input+maxTokens*prices.output)/1e6);
  if(!hold)throw Error('spend cap reached');
  let usd=null;
  try{return await accountCall({component:'build-quality-helper',provider:'openai',model:modelId,billing_mode:billingMode},async report=>{
   const res=await fetchImpl(endpoint,{method:'POST',headers:{authorization:`Bearer ${key}`,'content-type':'application/json'},
    body:JSON.stringify({model:modelId,max_completion_tokens:maxTokens,response_format:{type:'json_object'},messages:[{role:'user',content:text}]}),
    signal:AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(60000)])});
   if(!res.ok)throw Error(`helper provider status ${res.status}`);
   const json=await res.json();if(json.model!==undefined&&json.model!==modelId)throw Error('helper model identity mismatch');report({usage:json.usage});usd=estimateCost(parseUsage(json.usage),prices);
   let parsed;try{parsed=JSON.parse(json.choices?.[0]?.message?.content);}catch{return {type:'failed'};}
   if(['question','refused'].includes(parsed.type))return {type:parsed.type};
   let artifact;try{artifact=parseDesign(JSON.stringify(parsed));}catch{return {type:'failed'};}
   if(['x','y','z'].some(a=>artifact.bounds.min[a]<0||artifact.bounds.max[a]>11))return {type:'failed'};
   const used={};for(const p of artifact.cells)used[p.block]=(used[p.block]??0)+1;
   if(Object.entries(used).some(([b,n])=>!stock[b]||n>stock[b]))return {type:'refused'};
   return {artifact};
  },{logger});}finally{hold.settle(usd);}
 };
}
