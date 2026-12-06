import {readFileSync} from 'node:fs';
import {isDeepStrictEqual} from 'node:util';
export const recording=JSON.parse(readFileSync(new URL('./replies.json',import.meta.url)));
export const jobFor=id=>({id,kind:'move-block',params:{from:{x:1,y:64,z:1},to:{x:4,y:64,z:1},block:'minecraft:stone'}});
export const quantile=(values,p)=>{if(!values.length)throw new Error('empty samples');const a=[...values].sort((a,b)=>a-b);return a[Math.ceil(p*a.length)-1];};
export async function recordedInstruction(adapter,owner,text){
  const identity=adapter.state(owner.id),seq=adapter.seq;
  await owner.say({text});
  const matches=adapter.events.filter(e=>e.method==='mc.heard'&&e.params.seq>seq&&e.params.body===identity.helper&&e.params.data.player===identity.player&&e.params.data.text===text);
  if(matches.length!==1)throw new Error('recorded instruction identity mismatch');
  return matches[0];
}
export async function whenHelperIdle(jobs,key,instruction){
  if(jobs.has(key))throw new Error('overlapping helper jobs; period too short');
  return await instruction();
}
export function replay(action,index,body){
  const expected=recording[index];
  if(!expected||action.body!==body||!isDeepStrictEqual({kind:action.kind,payload:action.payload},{kind:expected.kind,payload:expected.payload}))throw new Error('unexpected action / body / order');
  if(!new RegExp(`^${body}:[1-9][0-9]*$`).test(action.correlation_id))throw new Error('bad correlation');
  return structuredClone(expected.result);
}
export function validateCompletion(item,expected){
  if(item.run!==expected.run||item.body!==expected.body||item.job!==expected.job||item.actions!==recording.length||expected.index!==recording.length)throw new Error('unexpected completion identity/count');
  if(!Number.isFinite(item.entered)||!Number.isFinite(item.finished)||item.entered<=0||item.finished<item.entered||
    (expected.sent!==undefined&&item.entered<expected.sent))throw new Error('invalid policy timestamps');
  if(item.samples.length!==6||!item.samples.every(s=>Number.isFinite(s.ms)&&s.ms>=0)||!item.sandbox?.bootstrapHidden||!item.sandbox?.databaseHidden)throw new Error('missing step/sandbox evidence');
}
