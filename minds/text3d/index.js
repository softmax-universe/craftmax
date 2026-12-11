// Hosted text-to-3D orchestration (CB-8): prompt -> reference image -> GLB ->
// CB-6 importer -> CB-1 draft artifact. Host-side async I/O, outside step().
// It holds no world connector, owner, stock, claim or approval token: the result
// is a draft that must still pass CB-4 critique, CB-5 preview and typed mc_build.
import {createHash} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {filterLine} from '../reply-filter/index.js';
import {importMesh,IMPORT_LIMITS} from '../import/index.js';
import {ProviderError} from './replicate.js';
export {createReplicateProvider,ProviderError} from './replicate.js';

// Pinned Replicate model versions (read from the public model API on 2026-12-11).
export const MODELS=Object.freeze({
  image:{model:'black-forest-labs/flux-schnell',version:'c846a69991daf4c0e5d016514849d14ee5b2e6846ce6b9d6f21369e564cfe51e',usd:0.003},
  primary:{model:'firtoz/trellis',version:'e8f6c45206993f297372f5436b90350817bd9b4a0d52d2a76df50c1c8afa2b3c',usd:0.05},
  fallback:{model:'tencent/hunyuan3d-2',version:'b1b9449a1277e10402781c5d41eb30c0a0683504fb23fab591ca9dfc2aabe1cb',usd:0.10},
});
// Conservative defaults. Per-call `usd` above is a planning estimate used for the
// cap check BEFORE each call; it is not billing truth (see cost log `estimated`).
export const DEFAULT_CAPS=Object.freeze({maxUsd:0.25,maxMs:240000,maxGlbBytes:IMPORT_LIMITS.fileBytes,promptChars:200});
const TOOL_TEXT='Generate an organic shape (animal, statue, creature, plant) with hosted text-to-3D, then voxelize it into a draft. Slower and costs money; prefer design_dsl for architecture, geometric or repeatable structures.';
// Model-facing descriptors. Choosing between them is the model's tool call; this
// module contains no keyword/regex router. Both only produce drafts.
export const DESIGN_TOOLS=Object.freeze([
  Object.freeze({name:'design_dsl',description:'Compose a build from the CB-1 voxel design DSL: buildings, walls, roofs, symmetric or geometric structures. Fast, free, deterministic.',inputSchema:Object.freeze({type:'object',required:['program'],additionalProperties:false,properties:Object.freeze({program:{type:'object'}})})}),
  Object.freeze({name:'text_to_3d',description:TOOL_TEXT,inputSchema:Object.freeze({type:'object',required:['prompt'],additionalProperties:false,properties:Object.freeze({prompt:{type:'string',maxLength:DEFAULT_CAPS.promptChars},size:{type:'array',items:{type:'integer',minimum:1,maximum:128},minItems:3,maxItems:3},hollow:{type:'boolean'}})})}),
]);

const sha=v=>createHash('sha256').update(v).digest('hex');
const fail=(code,message)=>ProviderError(code,message);
const MAGIC=Buffer.from('glTF');

/** Gate: prompt text passes the reviewed reply/text filter under the owner's policy.
 * Policy (data_class minor|adult, mode) is authenticated host context, never model
 * input. Strict minor mode is a closed vocabulary, so free prompts fail closed. */
export function admitPrompt(prompt,policy,banned=[],identities=[]) {
  if(typeof prompt!=='string'||prompt.length<3||prompt.length>DEFAULT_CAPS.promptChars||/[\p{Cc}\p{Cf}]/u.test(prompt))throw fail('bad_prompt','prompt must be 3..200 printable characters');
  // Trusted host context supplies owner/online names, never model tool arguments.
  if(!Array.isArray(identities)||identities.some(n=>typeof n!=='string'||(n.length>0&&prompt.toLowerCase().includes(n.toLowerCase()))))throw fail('prompt_identity');
  const out=filterLine(prompt,policy,banned,'answer');
  if(out.decision!=='allow'||out.text!==prompt)throw fail('prompt_filtered','prompt refused by text filter');
  return prompt;
}

/** Only the filtered prompt (plus fixed style words) is ever sent; no identity/chat. */
export const referencePrompt=prompt=>`${prompt}, single object, centered, full view, plain white background`;

const imageUrl=out=>{const u=Array.isArray(out)?out[0]:out;if(typeof u!=='string')throw fail('bad_output','no image url');return u;};
const glbUrl=(spec,out)=>{const u=spec.version===MODELS.fallback.version?out?.mesh:out?.model_file;if(typeof u!=='string')throw fail('bad_output','no mesh url');return u;};

/**
 * @param {{prompt:string, policy:object, provider:object, size?:number[], hollow?:boolean, seed?:number,
 *  banned?:string[], caps?:Partial<typeof DEFAULT_CAPS>, log?:(e:object)=>void, now?:()=>number, tmp?:string}} o
 * Returns {artifact, report, glbSha256, cost:{estimatedUsd,entries}, model, draft:true}.
 * Every provider call appends one cost-log entry (also on failure) before any
 * further call; an exhausted cost/time cap refuses the NEXT call rather than overrun.
 */
export async function textTo3D({prompt,policy,provider,size=[16,16,16],hollow=false,seed=7,banned=[],identities=[],caps={},log=()=>{},now=Date.now,tmp=tmpdir()}) {
  const cap={...DEFAULT_CAPS,...caps};
  for(const k of ['maxUsd','maxMs','maxGlbBytes'])if(!Number.isFinite(cap[k])||cap[k]<=0||cap[k]>DEFAULT_CAPS[k])throw fail('bad_caps');
  if(!Array.isArray(size)||size.length!==3||size.some(n=>!Number.isInteger(n)||n<1||n>128)||size.reduce((a,b)=>a*b,1)>4096||typeof hollow!=='boolean')throw fail('bad_args');
  if(!provider||['submit','poll','download'].some(k=>typeof provider[k]!=='function'))throw fail('bad_provider');
  if(!Number.isInteger(seed))throw fail('bad_args','seed must be an integer');
  admitPrompt(prompt,policy,banned,identities);
  const started=now(),deadlineAt=started+cap.maxMs,entries=[];let spent=0;
  const record=(stage,spec,fields)=>{
    const e={at:now(),stage,provider:provider.name??'unknown',model:spec.model,promptSha256:sha(prompt),...fields};
    entries.push(e);log(Object.freeze({...e}));spent=+(spent+(e.estimatedUsd??0)).toFixed(6);
  };
  async function run(stage,spec,input,pick) {
    if(spent+spec.usd>cap.maxUsd+1e-9)throw fail('cost_cap',`${stage} would exceed cost cap`);
    if(deadlineAt-now()<=0)throw fail('deadline','time cap exhausted');
    const t0=now();let predictionId=null;
    try {
      const sub=await provider.submit({version:spec.version,input},deadlineAt);predictionId=sub.id;
      const p=await provider.poll(sub.id,deadlineAt);
      if(p.status!=='succeeded')throw fail('provider_'+p.status,`${stage} ${p.status}`);
      const url=pick(p.output);
      record(stage,spec,{predictionId,status:'succeeded',ms:now()-t0,predictSeconds:p.predict_time,estimatedUsd:spec.usd});
      return url;
    } catch(e) {
      // A submitted prediction may have been billed; count it unless refused before submit.
      record(stage,spec,{predictionId,status:e.code??'error',ms:now()-t0,predictSeconds:null,estimatedUsd:spec.usd});
      throw e;
    }
  }
  const image=await run('reference-image',MODELS.image,{prompt:referencePrompt(prompt),num_outputs:1,aspect_ratio:'1:1',output_format:'png',go_fast:true,seed,disable_safety_checker:false},imageUrl);
  let url,used=MODELS.primary;
  try {
    url=await run('mesh',MODELS.primary,{images:[image],generate_model:true,generate_color:true,randomize_seed:false,seed,texture_size:512,mesh_simplify:0.95},o=>glbUrl(MODELS.primary,o));
  } catch(e) {
    // Fall back only for provider-side failure; never past a cap, quota or missing token.
    if(!['provider_failed','provider_canceled'].includes(e.code))throw e;
    used=MODELS.fallback;
    url=await run('mesh-fallback',MODELS.fallback,{image,seed,steps:30,octree_resolution:256,remove_background:true},o=>glbUrl(MODELS.fallback,o));
  }
  const t0=now();
  const glb=await provider.download(url,{maxBytes:cap.maxGlbBytes,deadlineAt});
  record('download',used,{status:'ok',ms:now()-t0,bytes:glb.length,estimatedUsd:0});
  if(now()>deadlineAt)throw fail('deadline');
  if(glb.length>cap.maxGlbBytes)throw fail('size_cap');
  if(glb.length<20||!glb.subarray(0,4).equals(MAGIC))throw fail('bad_glb','download is not a GLB');
  if(now()>=deadlineAt)throw fail('deadline');
  const dir=await mkdtemp(path.join(tmp,'craftmax-text3d-'));
  try {
    await writeFile(path.join(dir,'model.glb'),glb,{flag:'wx',mode:0o600});
    const imported=await importMesh({root:dir,file:'model.glb',size,hollow});
    if(now()>deadlineAt)throw fail('deadline','time cap exhausted during import');
    return {...imported,glbSha256:sha(glb),model:used.model,cost:{estimatedUsd:spent,entries,elapsedMs:now()-started},draft:true};
  } finally {await rm(dir,{recursive:true,force:true});}
}
