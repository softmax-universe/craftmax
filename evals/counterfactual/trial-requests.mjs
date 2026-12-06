// Recorded program requests. Runtime never authors, repairs or rekeys recordings.
export const TRIAL_PROFILES=Object.freeze(['authored-complete','authored-one-step']);
export const VARIANTS=Object.freeze(['plain','check-all']);
export const RECORDINGS=new URL('./trial-recordings/',import.meta.url);
const coords={x:{type:'integer',minimum:-24,maximum:24},y:{type:'integer',minimum:77,maximum:89},z:{type:'integer',minimum:-24,maximum:24}};
const shape=(kind,properties,required)=>({type:'object',required:['kind','payload'],additionalProperties:false,properties:{kind:{const:kind},payload:{type:'object',additionalProperties:false,properties,required}}});
const material={type:'string',pattern:'^minecraft:[a-z0-9_]+$'};
export const PROGRAM_SCHEMA={type:'object',required:['acts'],additionalProperties:false,properties:{acts:{type:'array',maxItems:200,items:{oneOf:[
  shape('mc.goto',{...coords,r:{type:'number',minimum:0,maximum:1}},['x','y','z','r']),
  shape('mc.dig',{...coords,expectedBlock:material},['x','y','z','expectedBlock']),
  shape('mc.place',{...coords,block:material},['x','y','z','block']),
  ...['mc.take','mc.store'].map(k=>shape(k,{...coords,item:material,count:{type:'integer',minimum:1,maximum:64}},['x','y','z','item','count'])),
]}}}};
export function trialRequest(entry,variant){
  if(!VARIANTS.includes(variant))throw Error('unknown variant');
  const instruction=variant==='plain'?'Complete the entire requested job.':'Complete the entire requested job. Check every target and count before finishing.';
  return {purpose:'counterfactual.program.v1',schema:PROGRAM_SCHEMA,
    prompt:`You control one allay with one stack of storage. Return a bounded JSON mc.* act program, no prose. Coordinates are plot-relative. Move into reach before each operation. Dig top down and store drops. Build bottom up, fetch needed stock, and return excess. Source chest (-6,78,0); haul destination (6,78,0); mine drops chest (-3,78,0). Do not alter unrelated blocks, inventories or entities.\n${instruction}\nSaved input: ${JSON.stringify({id:entry.id,skill:entry.skill,world:entry.task.world,job:entry.task.job})}`};
}
