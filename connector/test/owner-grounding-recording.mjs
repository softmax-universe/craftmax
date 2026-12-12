// Authored synthetic regression decisions, not a live-model accuracy claim.
import { groundingGuide } from '../capability-catalog.mjs';
export const outputSchema={type:'object',additionalProperties:false,required:['kind','reply','op','args','selection'],properties:{
  selection:{enum:['block','owner','adjacent','ask']},kind:{enum:['action','ask']},reply:{type:'string'},op:{enum:['mc.dig','mc.goto','mc.fill_area',null]},
  args:{type:'object',additionalProperties:false,properties:Object.fromEntries([
    ...['x','y','z','x2','y2','z2','r'].map(k=>[k,{type:'number'}]),['block',{type:'string'}],['expectedBlock',{type:'string'}]])}}};
export const snapshot={version:1,presence_epoch:'fixture-owner-presence',stop_epoch:'fixture-owner-stop',captured_at:1000,pos:{x:0.5,y:78,z:0.5},yaw:0,pitch:0,look:{x:0,y:0,z:1},
  looking_at:{x:0,y:79,z:3,block:'minecraft:oak_log',face:'north',distance:2.5},entity:null,
  under_feet:{x:0,y:77,z:0,block:'minecraft:stone'}};
export const cases=[
  {name:'break',line:'Pip, break that',snapshot,reply:{selection:'block',kind:'action',reply:'I will break the oak log at 0 79 3.',op:'mc.dig',args:{x:0,y:79,z:3,expectedBlock:'minecraft:oak_log'}}},
  {name:'come',line:'Pip, come here',snapshot:{...snapshot,looking_at:null},reply:{selection:'owner',kind:'action',reply:'I will come to your cell at 0 78 0.',op:'mc.goto',args:{x:0,y:78,z:0,r:1}}},
  {name:'pillar',line:'Pip, build a pillar there',snapshot:{...snapshot,looking_at:{x:3,y:77,z:0,block:'minecraft:stone',face:'up',distance:3}},reply:{selection:'adjacent',kind:'action',reply:'I will build the dirt pillar on the stone top face at 3 78 0.',op:'mc.fill_area',args:{x:3,y:78,z:0,x2:3,y2:79,z2:0,block:'minecraft:dirt'}}},
  {name:'nothing',line:'Pip, break that',snapshot:{...snapshot,looking_at:null},reply:{selection:'ask',kind:'ask',reply:'Which block do you mean? Please point at it.',op:null,args:{}}},
];
export function groundingRequest(source,line,context) {
  // The golden decision prompt deliberately projects semantic command facts.
  // Timestamps/angles are still forwarded intact by transport tests, but do not
  // select an authored decision recording. No cached state enters this prompt.
  const ordered=value=>Array.isArray(value)?value.map(ordered):value&&typeof value==='object'?
    Object.fromEntries(Object.keys(value).sort().map(k=>[k,ordered(value[k])])):value;
  const s=ordered(context.owner_snapshot);
  return {purpose:'owner-deictic-regression',schema:outputSchema,prompt:JSON.stringify({guide:groundingGuide,source,line,
    owner_snapshot:s===null?null:{version:s.version,pos:s.pos,looking_at:s.looking_at===null?null:Object.fromEntries(['x','y','z','block','face'].map(k=>[k,s.looking_at[k]])),entity:s.entity,under_feet:s.under_feet}})};
}
