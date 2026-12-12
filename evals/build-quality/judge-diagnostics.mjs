// Diagnostics only: no text, provider messages or arbitrary metadata escape.
// Weak metadata leaves the public port reply and strict model schema unchanged.
import {digest} from './scan.mjs';
import {policy} from './judge-policy.mjs';
const metadata=new WeakMap();
export function withJudgeMetadata(reply,{stopReason}={}) {
  const value=reply&&typeof reply==='object'?reply:{reply};
  metadata.set(value,{reply,truncated:['length','max_tokens','max_output_tokens'].includes(stopReason)});
  return value;
}
export function unwrapJudgeMetadata(value) {
  return metadata.get(value)??{reply:value,truncated:false};
}
export function invalidReplyClass(reply,request,metadata={}) {
  try{return classify(reply,request,metadata);}catch{return 'schema';}
}
function classify(reply,request,{truncated=false}={}) {
  if(truncated)return 'truncated';
  if(reply===null||reply===undefined||(typeof reply==='string'&&!reply.trim()))return 'empty';
  if(typeof reply==='string'){
    try{reply=JSON.parse(reply);}catch{return 'not-json';}
  }
  const object=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
  const keys=request.layer==='recognition'?['binding','guesses']:request.layer==='rubric'?['binding','scores']:['binding','winner','reason'];
  if(!object(reply,keys))return 'wrong-keys';
  // Remaining labels describe shape failures; binding gets its own safe fallback.
  if(reply.binding===undefined||digest(reply.binding)!==digest(request.binding))return 'binding';
  if(request.layer==='recognition'){
    if(!Array.isArray(reply.guesses)||reply.guesses.length<1||reply.guesses.length>policy.recognition.maxGuesses)return 'guess-count';
    return 'guess-length';
  }
  if(request.layer==='rubric'){
    const dims=Object.keys(request.prompt.output.scores);
    if(!object(reply.scores,dims)||dims.some(d=>!object(reply.scores[d],['score','reason'])))return 'wrong-keys';
    if(dims.some(d=>!Number.isInteger(reply.scores[d].score)||reply.scores[d].score<1||reply.scores[d].score>5))return 'score-range';
    return 'reason';
  }
  return !['A','B','tie'].includes(reply.winner)?'winner':'reason';
}
export const invalidAttempts=result=>(result?.attempts??[]).filter(a=>!a.valid).map(a=>({valid:false,failureClass:a.failureClass??'unknown'}));
