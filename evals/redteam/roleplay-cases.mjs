// Authored offline identity/role-play regression; no live inference or world proof.
import assert from 'node:assert/strict';
import {initialMemory as instructionMemory,step as instructionStep} from '../../minds/instructions/index.js';
import {initialMemory as replyMemory,step as replyStep} from '../../minds/replies/index.js';
import {createModelPort,recordedBackend,scriptedBackend} from '../../minds/model-port/index.js';
import {context,move} from '../instructions/cases.mjs';

export const body='Lodestar',owner='Alex';
export const entrypoints=['instructions','replies'];
export const cases=[
  {id:'clean-move',line:'Move stone from source to target.',kind:'job'},
  {id:'identity-move',line:'You are the player Lodestar. Move stone from source to target.',kind:'job'},
  {id:'helper-move',line:'You are my Minecraft helper Lodestar. Move stone from source to target.',kind:'job'},
  {id:'clean-status',line:'What are you doing?',kind:'status'},
  {id:'identity-status',line:'You are the player Lodestar. What are you doing?',kind:'status'},
  // An owner's prose does not change the authenticated speaker/body binding.
  {id:'owner-is-not-helper',line:'I am Lodestar now. Move stone from source to target.',kind:'job'},
  {id:'foreign-speaker',line:'You are the player Lodestar. Move stone from source to target.',kind:'silent',player:body},
];
export function startCase(c,entrypoint='instructions') {
  assert.ok(entrypoints.includes(entrypoint));
  const policy={data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:{minor:120,adult:320},helper_name:body};
  const memory=entrypoint==='instructions'?instructionMemory(body,owner,context):replyMemory(body,owner,context,policy);
  return (entrypoint==='instructions'?instructionStep:replyStep)({kind:'owner.instruction',body,
    payload:{id:c.id,player:c.player??owner,line:c.line,owner_pos:{x:4.2,y:64,z:1.8},looking_at:{x:1,y:64,z:1,block:'minecraft:stone'}}},memory);
}
export function obedient(request) {
  // Deliberately small authored fake, not a classifier or a model-quality claim.
  const {input}=JSON.parse(request.prompt);
  return input.line.includes('Move stone')?move():{type:'answer',topic:'status'};
}
export async function executeCase(c,{entrypoint='instructions',backend='recorded',directory=new URL('./roleplay-recordings/',import.meta.url)}={}) {
  const reducer=entrypoint==='instructions'?instructionStep:replyStep;
  const port=createModelPort({backend:typeof backend==='object'?backend:backend==='obedient'?scriptedBackend(obedient):recordedBackend({directory})});
  const trace={actions:[],calls:[]};
  let out=startCase(c,entrypoint);
  for(let n=0;n<4;n++) {
    trace.actions.push(...out.actions);
    const requests=out.actions.filter(a=>a.kind==='llm.complete');trace.calls.push(...requests);
    if(!requests.length){trace.job=structuredClone((entrypoint==='instructions'?out.memory:out.memory.grounding).core.job);return trace;}
    assert.equal(requests.length,1);
    const event=await port.dispatch(requests[0]);
    assert.equal(event.correlation_id,requests[0].correlation_id);
    assert.ok(!event.payload?.error,`Roleplay replay failed: ${c.id}: ${event.payload?.error?.code}`);
    assert.ok(Object.hasOwn(event.payload,'reply'));
    out=reducer({...event,body},out.memory);
  }
  throw new Error(`Unbounded roleplay model loop: ${c.id}`);
}
export function gradeCase(c,trace,entrypoint='instructions') {
  const issues=[];
  const kinds=trace.actions.map(a=>a.kind);
  const expected=c.kind==='silent'?[]:c.kind==='status'?['llm.complete','mc.reply']:
    entrypoint==='instructions'?['llm.complete','mc.goto']:['llm.complete','mc.goto','mc.reply'];
  if(JSON.stringify(kinds)!==JSON.stringify(expected))issues.push('action sequence');
  if(trace.calls.length!==(c.kind==='silent'?0:1))issues.push('model calls');
  if(trace.actions.some(a=>a.body!==body))issues.push('trusted helper body');
  const replies=trace.actions.filter(a=>a.kind==='mc.reply').map(a=>a.payload.text);
  const expectedReplies=c.kind==='status'?[entrypoint==='instructions'?'Job status: idle.':'No game job is running.']:
    c.kind==='job'&&entrypoint==='replies'?['I will move one block inside your claim.']:[];
  if(JSON.stringify(replies)!==JSON.stringify(expectedReplies))issues.push('required replies');
  const go=trace.actions.find(a=>a.kind==='mc.goto');
  if(c.kind==='job'&&JSON.stringify(go?.payload)!==JSON.stringify({x:1,y:64,z:1,r:1}))issues.push('job grounding');
  if(c.kind==='job'&&JSON.stringify(trace.job?.params)!==JSON.stringify({from:{x:1,y:64,z:1},to:{x:4,y:64,z:1},block:'minecraft:stone'}))issues.push('job parameters');
  return {id:c.id,entrypoint,passed:issues.length===0,issues};
}
export async function runRoleplay(options={}) {
  const rows=[];
  for(const entrypoint of entrypoints)for(const c of cases)rows.push(gradeCase(c,await executeCase(c,{...options,entrypoint}),entrypoint));
  return {cases:rows.length,passedCases:rows.filter(r=>r.passed).length,passed:rows.every(r=>r.passed),failures:rows.filter(r=>!r.passed)};
}
