import {createHash,randomInt} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {digest} from './scan.mjs';
import {promptSet,validateCase} from './prompts.mjs';
import {caseSpec as catalogCaseSpec,getEntry} from './catalog/index.mjs';
import {unwrapJudgeMetadata,invalidReplyClass} from './judge-diagnostics.mjs';
import {policy,rubric,dimensions,defaultPanel,validatePanel,cohort,scoreVisual,pairwiseScore} from './judge-policy.mjs';
const hash=b=>`sha256:${createHash('sha256').update(b).digest('hex')}`;
const object=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const reason=s=>typeof s==='string'&&s.trim().length>0&&s.length<=1024;
export function validateReply(reply,request) {
  const keys=request.layer==='recognition'?['binding','guesses']:request.layer==='rubric'?['binding','scores']:['binding','winner','reason'];
  if(!object(reply,keys)||digest(reply.binding)!==digest(request.binding))throw new TypeError('reply binding/schema mismatch');
  if(request.layer==='recognition'){
    if(!Array.isArray(reply.guesses)||reply.guesses.length<1||reply.guesses.length>policy.recognition.maxGuesses
      ||reply.guesses.some(g=>!reason(g)||g.length>128))throw new TypeError('invalid recognition');
  }else if(request.layer==='rubric'){
    if(!object(reply.scores,dimensions)||dimensions.some(d=>!object(reply.scores[d],['score','reason'])
      ||!Number.isInteger(reply.scores[d].score)||reply.scores[d].score<1||reply.scores[d].score>5||!reason(reply.scores[d].reason)))throw new TypeError('invalid rubric');
  }else if(!['A','B','tie'].includes(reply.winner)||!reason(reply.reason))throw new TypeError('invalid pairwise');
  return reply;
}
function image(capture){
  if(!capture||!(capture.png instanceof Uint8Array)||hash(capture.png)!==capture.imageDigest
    ||!Buffer.from(capture.png.subarray(0,8)).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw new TypeError('invalid image digest/PNG');
  return {mimeType:'image/png',data:Buffer.from(capture.png).toString('base64')};
}
export function makeRequest(layer,judge,captures,request=null) {
  if(!['recognition','rubric','pairwise'].includes(layer)||captures.length!==(layer==='pairwise'?2:1))throw new TypeError('invalid layer/images');
  if(layer!=='recognition'&&(typeof request!=='string'||!request.trim()))throw new TypeError('request required');
  // Explicit projection: neither capture metadata, case ID, label, synonyms,
  // helper/critic identity nor receipts can enter a provider prompt.
  const images=captures.map(image),ownerRequest=layer==='recognition'?null:request;
  const binding={version:1,layer,imageDigests:captures.map(c=>c.imageDigest),requestDigest:ownerRequest===null?null:hash(ownerRequest),
    rubricVersion:rubric.version,rubricDigest:digest(rubric),policyDigest:digest(policy),modelId:judge.modelId};
  const instruction=layer==='recognition'?'What is this? Give one to three guesses as concise common object or category nouns (for example, no material, colour, size or style adjectives). No target label or vocabulary is supplied.':
    layer==='rubric'?'Score the scanned build from every view using the rubric.':'Which build better matches the request? Images are A then B. Choose A, B or tie.';
  return {layer,modelId:judge.modelId,provider:judge.provider,images,binding,
    prompt:{instruction,...(ownerRequest===null?{}:{request:ownerRequest,rubric}),
      output:layer==='recognition'?{binding,guesses:['label']}:layer==='rubric'?{binding,scores:Object.fromEntries(dimensions.map(d=>[d,{score:'integer 1..5',reason:'one sentence'}]))}:{binding,winner:'A|B|tie',reason:'one sentence'}}};
}
export function recordedJudgePort(records) {
  const rows=structuredClone(records),lookup=new Map();
  for(const row of rows){if(lookup.has(row.requestDigest))throw new TypeError('duplicate recording');lookup.set(row.requestDigest,row);}
  return {mode:'recorded',async complete(request){const row=lookup.get(digest(request));if(!row)throw new Error('missing judge recording');return structuredClone(row.reply);}};
}
export function loadRecordedJudgePort(path){return recordedJudgePort(JSON.parse(readFileSync(path,'utf8')).records);}
async function call(port,request,timeoutMs) {
  const controller=new AbortController();let timer;
  try{return await Promise.race([Promise.resolve().then(()=>port.complete(structuredClone(request),{signal:controller.signal})),
    new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('judge timeout'));},timeoutMs);})]);}
  finally{clearTimeout(timer);controller.abort();}
}
export async function askJudge(port,request,{timeoutMs=30000}={}) {
  if(!Number.isFinite(timeoutMs)||timeoutMs<=0||timeoutMs>120000)throw new TypeError('invalid timeout');
  const attempts=[];
  for(let n=0;n<2;n++){
    let reply;
    try{reply=await call(port,request,timeoutMs);}catch{return {status:'ungraded',reason:'provider-unavailable',attempts};}
    const transport=unwrapJudgeMetadata(reply),raw=transport.reply;
    try{reply=typeof raw==='string'?JSON.parse(raw):structuredClone(raw);validateReply(reply,request);
      attempts.push({valid:true,reply:structuredClone(reply)});return {status:'graded',...reply,attempts};
    }catch{attempts.push({valid:false,failureClass:invalidReplyClass(raw,request,transport)});}
  }
  return {status:'ungraded',reason:'invalid-reply',attempts};
}
export async function judgeCase({caseSpec,hard,capture,baseline,baselineIdentity,catalog=false,panel=defaultPanel,helperModelIds,criticModelIds,port,timeoutMs=30000}){
  // Pin all caller-owned inputs before the first await; a provider callback
  // cannot swap model IDs, request text, hard verdict or image bytes mid-panel.
  ({caseSpec,hard,capture,baseline,baselineIdentity,panel,helperModelIds,criticModelIds}=structuredClone(
    {caseSpec,hard,capture,baseline,baselineIdentity,panel,helperModelIds,criticModelIds}));
  const identity={panel:structuredClone(panel),helperModelIds,criticModelIds,cohort:cohort(panel)};
  try {
    validateCase(caseSpec);
    const registered=catalog?catalogCaseSpec(getEntry(caseSpec.id)):promptSet.cases.find(c=>c.id===caseSpec.id);
    if(digest(caseSpec)!==digest(registered??null))throw Error();
  }
  catch{return {...identity,status:'ungraded',passed:false,reason:'invalid-prompt-cohort'};}
  try{validatePanel(panel,helperModelIds,criticModelIds);}catch{return {...identity,status:'ungraded',passed:false,reason:'invalid-panel'};}
  if(baseline&&(!baselineIdentity||baselineIdentity.caseId!==caseSpec.id||baselineIdentity.cohort!==identity.cohort
    ||!/^sha256:[a-f0-9]{64}$/.test(baselineIdentity.runContentDigest??'')
    ||typeof baselineIdentity.runId!=='string'||!baselineIdentity.runId||baselineIdentity.imageDigest!==baseline.imageDigest
    ||baselineIdentity.complete!==true))return {...identity,status:'ungraded',passed:false,reason:'invalid-baseline'};
  const judges=[];
  for(const judge of panel){
    const recognition=caseSpec.label===null?null:await askJudge(port,makeRequest('recognition',judge,[capture]),{timeoutMs});
    if(recognition&&recognition.status!=='graded'){judges.push({modelId:judge.modelId,status:'ungraded',recognition});continue;}
    const scores=await askJudge(port,makeRequest('rubric',judge,[capture],caseSpec.request),{timeoutMs});
    const pairwise=[];
    if(scores.status==='graded'&&baseline){
      const start=randomInt(2);
      for(const candidateIndex of [start,1-start]){
        const ordered=candidateIndex===0?[capture,baseline]:[baseline,capture];
        pairwise.push({...await askJudge(port,makeRequest('pairwise',judge,ordered,caseSpec.request),{timeoutMs}),candidateIndex});
      }
    }
    judges.push({modelId:judge.modelId,status:scores.status==='graded'&&pairwise.every(p=>p.status==='graded')?'graded':'ungraded',recognition,rubric:scores,pairwise});
  }
  const score=scoreVisual(caseSpec,hard,judges);
  return {...identity,...score,judges,imageDigest:capture.imageDigest,baselineIdentity:baselineIdentity??null,
    pairwise:score.status==='graded'&&baseline?pairwiseScore(judges.flatMap(j=>j.pairwise)):null};
}
