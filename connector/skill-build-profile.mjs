// Host-owned typed objective/admission. Generated code never supplies witnesses,
// approval, cleanup or arbitrary world predicates.
import {buildRequest} from '../driver/src/creative-build-job.mjs';
import {validateContract} from '../skills/cogent/schema.mjs';
import {LiveTrialError} from '../skills/cogent/live-trial.mjs';
const fail=message=>{throw new LiveTrialError(message,{fatal:true});};
const same=(a,b)=>['x','y','z'].every(k=>a?.[k]===b?.[k]);
const palette=['minecraft:stone','minecraft:quartz_block','minecraft:bricks','minecraft:dirt'];
const pos={x:{type:'integer'},y:{type:'integer'},z:{type:'integer'}};
export const skillBuildActuator={name:'mc_learn_composition',description:'Learn/reuse a bounded creative goto/place composition (2..8 ordered steps, max 4 placements). Requires live creative mode and exact owner-approved mc.preview placements, then pass its single-use approval ID. Only stone, quartz_block, bricks or dirt. Discover coordinates; never invent them. Fresh explicit scan must prove every target air and support known; missing scan cells are UNKNOWN. Real unique Adapter receipts AND fresh world deltas qualify Skill-Memory. At most 3 trials; any attempted block mutation failure stops without digging or retry and requires reconciliation. Reuse still requires new approval and empty targets. No survival, arbitrary prose goals or model-owned verification. Report face_text; missing primitives use factory_ticket.',args:{type:'object',additionalProperties:false,required:['body','approval','steps'],properties:{body:{type:'string',pattern:'^h_[0-9A-Za-z_-]+$',maxLength:72},approval:{type:'string',pattern:'^[A-Za-z0-9_-]{1,128}$'},steps:{type:'array',minItems:2,maxItems:8,items:{oneOf:[{type:'object',additionalProperties:false,required:['kind','x','y','z'],properties:{kind:{const:'goto'},...pos}},{type:'object',additionalProperties:false,required:['kind','x','y','z','block'],properties:{kind:{const:'place'},...pos,block:{enum:palette}}}]}}}}};
export function buildProfile(input,body) {
  if(!input||Object.keys(input).sort().join(',')!=='approval,body,steps'||input.body!==body||!Array.isArray(input.steps)||input.steps.length<2||input.steps.length>8)throw Error('invalid typed composition');
  const steps=input.steps.map(s=>{
    if(!s||!['goto','place'].includes(s.kind)||Object.keys(s).sort().join(',')!==(s.kind==='goto'?'kind,x,y,z':'block,kind,x,y,z'))throw Error('invalid composition step');
    const {kind,...args}=s;
    validateContract({body,deadline_s:10,args},`ops/mc.${kind}.json`);
    if(kind==='place'&&!palette.includes(s.block))throw Error('invalid composition palette');
    return {...s};
  });
  const placements=steps.filter(s=>s.kind==='place').map(({kind,...p})=>p);
  if(!steps.some(s=>s.kind==='goto')||!placements.length||placements.length>4||new Set(placements.map(p=>JSON.stringify([p.x,p.y,p.z]))).size!==placements.length)throw Error('composition requires goto and unique bounded placements');
  const request=buildRequest({placements,approval:input.approval},{creative:true});
  return {steps,placements,request,ops:['mc.goto','mc.place'],requiredOps:['mc.goto','mc.place','mc.query','mc.preview']};
}
export function composeComposition({request}) {
  const steps=request.steps.map((s,i)=>`if(mem.next===${i}){mem.next=${i+1};return {act:${JSON.stringify({...s,...(s.kind==='goto'?{r:1}:{}),timeout:10,tag:`step-${i}`})}};}`).join('\n');
  return `export default {id:${JSON.stringify(request.skillId)},description:'Verified typed goto/place composition',requiredOps:['mc.goto','mc.place'],phrases:['composition ${request.skillId}'],step(obs,mem){if(mem.next===undefined)mem.next=0;if(obs.act&&obs.act.status!=='done')return {failed:'primitive refused'};${steps}\nreturn {done:true};}};`;
}
export function observedBlock(state,p) {
  const matches=state.data.scan.filter(b=>same(b.pos,p));
  // Ambiguous/omitted coverage is not evidence of air.
  return matches.length===1?matches[0].block:null;
}
export function checkBuildBaseline(profile,state) {
  for(const p of profile.placements) {
    if(observedBlock(state,p)!=='minecraft:air')fail('target is not explicitly observed air; reconcile or rescan');
    const below={x:p.x,y:p.y-1,z:p.z};
    if(!palette.includes(observedBlock(state,below)))fail('explicit inert support required');
  }
}
export function checkPlaced(state,p) {
  if(observedBlock(state,p)!==p.block)fail('fresh scan does not prove exact placed block; no rollback or retry');
}
export function checkPlaceReceipt(receipt,p) {
  const changed=receipt.evidence.changed;
  return receipt.status==='done'&&receipt.code==='placed'&&Array.isArray(changed)&&changed.length===1&&same(changed[0].pos,p)&&changed[0].from==='minecraft:air'&&changed[0].to===p.block;
}
