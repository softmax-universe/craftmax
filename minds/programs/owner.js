// Opt-in checked owner grounding -> program machine. No host I/O.
import {checkOutput,resolvePlace,outputSchema as groundingSchema} from '../instructions/index.js';
import {promptInput} from '../instructions/observations.js';
import {initialMemory as programMemory,step as programStep} from './index.js';
const copy=v=>JSON.parse(JSON.stringify(v));
const object=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties});
const destination=groundingSchema.oneOf[0].properties.params.properties.to;
export const outputSchema={oneOf:[...groundingSchema.oneOf,
  object({type:{const:'job'},kind:{const:'come'},params:object({to:destination})})]};
const inside=(p,c)=>p && ['x','y','z'].every(k=>Number.isSafeInteger(p[k]) && c?.min?.[k]<=p[k] && p[k]<=c?.max?.[k]);
export function checkOwnerOutput(reply,input) {
  if (reply?.kind!=='come') return checkOutput(reply,input);
  const bad={type:'decline',reason:'That come instruction is not available or safe.'};
  if (reply.type!=='job' || Object.keys(reply).sort().join()!=='kind,params,type'
    || !reply.params || Object.keys(reply.params).join()!=='to' || !input.capabilities.includes('come')) return bad;
  const to=resolvePlace(reply.params.to,input);
  if (!to) return input.clarification ? bad : {type:'ask',question:'Which place should I come to?'};
  if (!inside(to,input.claim)) return bad;
  return {type:'job',kind:'come',params:{to}};
}
export function compileJob(job) {
  const go=p=>({act:'mc.goto',args:{...p,r:1}});
  if (job.kind==='come') return {version:1,do:go(job.params.to),until:{positionAt:job.params.to,radius:3}};
  const {from,to,block}=job.params;
  const nodes=[go(from),{act:'mc.dig',args:{...from,expectedBlock:block}},go(to),{act:'mc.place',args:{...to,block,face:'top'}}];
  return {version:1,do:nodes.reduceRight((right,left)=>right?{join:'&&',left,right}:left,null),until:{blockAt:to,is:block}};
}
function kit(c) {return {claim:c.claim,capabilities:c.acts??[],allowed_blocks:c.allowed_blocks};}
export function initialMemory(body,owner,context) {
  return {version:1,body,owner,context:copy(context),sequence:0,seen:[],pending:null,clarification:null,
    outcome:null,intents:{},machine:programMemory(body,owner,kit(context))};
}
export function step(event,memory) {
  const m=copy(memory),actions=[];
  const emit=(kind,payload)=>{const a={kind,body:m.body,correlation_id:`${m.body}:program-owner:${++m.sequence}`,payload:copy(payload)};actions.push(a);return a;};
  const say=text=>emit('mc.reply',{text});
  const machine=e=>{const out=programStep({...e,body:m.body},m.machine);m.machine=out.memory;actions.push(...out.actions);};
  if (event.body!==m.body || !m.machine.available) return {actions,memory:m};
  if (event.kind==='body.gone' || event.kind==='safety.kill' || event.kind==='instruction.cancel') {
    m.pending=null;m.clarification=null;
    machine(event.kind==='instruction.cancel'?{kind:'owner.stop',payload:{player:m.owner}}:event);
    return {actions,memory:m};
  }
  if (m.machine.killed || m.machine.exhausted) return {actions,memory:m};
  if (event.kind==='instruction.context') m.context=copy(event.payload);
  // Recheck intent capability and all resolved endpoints using CURRENT authorization.
  const allowed=id=>{
    const i=Object.hasOwn(m.intents,id)?m.intents[id]:null;
    if (!i) return false;
    const result=checkOwnerOutput(i.reply,{...i.input,...m.context});
    return result.type==='job' && JSON.stringify(compileJob(result))===JSON.stringify(i.program);
  };
  if (m.machine.queued && !allowed(m.machine.queued.id)) {m.machine.queued=null;say('The queued instruction is no longer allowed.');}
  const active=m.machine.job;
  machine({kind:'program.context',payload:{...kit(m.context),
    ...((active && ['running','checking'].includes(active.status) && !allowed(active.id))?{capabilities:[]}: {})}});
  if (event.kind==='instruction.context') return {actions,memory:m};
  if (event.kind==='owner.stop') {
    if (event.payload?.player===m.owner) {m.pending=null;m.clarification=null;machine(event);}
  } else if (event.kind==='owner.instruction') {
    const p=event.payload;
    if (p?.player!==m.owner || typeof p.id!=='string'||!p.id||p.id.length>128||m.seen.includes(p.id)
      || typeof p.line!=='string'||!p.line.trim()||p.line.length>1000) return {actions,memory:m};
    // Stop is a pinned, exact owner command. No model/act/ledger gate may delay it.
    if (/^(?:pip[, :]\s*)?stop[.!]?$/i.test(p.line.trim())) {
      m.pending=null;m.clarification=null;machine({kind:'owner.stop',payload:{player:m.owner}});return {actions,memory:m};
    }
    if (m.seen.length>=128) {say('The instruction ledger is full.');return {actions,memory:m};}
    m.seen.push(p.id);
    const earlier=m.clarification;m.clarification=null;m.pending=null;
    let input={...copy(m.context),line:p.line,owner_pos:copy(p.owner_pos??null),looking_at:copy(p.looking_at??null),
      region:copy(p.region??null),current_job:null,clarification:null};
    if (earlier) input={...earlier.input,...m.context,clarification:{line:p.line,owner_pos:copy(p.owner_pos??null),looking_at:copy(p.looking_at??null)}};
    const projected=promptInput(input);
    projected.capabilities=m.context.capabilities.filter(k=>['move-block','come'].includes(k));
    const request=emit('llm.complete',{purpose:'program-owner-grounding',schema:outputSchema,prompt:JSON.stringify({
      instruction:'Interpret the owner line as move-block, come, ask, decline, status/how-to, or stop. Use supplied place references only. Never write actions or claim completion.',input:projected})});
    m.pending={correlation_id:request.correlation_id,input,id:p.id};
  } else if (event.kind==='llm.reply' && m.pending && event.correlation_id===m.pending.correlation_id) {
    const p=m.pending;m.pending=null;
    const result=checkOwnerOutput(event.payload?.reply,{...p.input,...m.context});m.outcome=result;
    if (result.type==='job') {
      // No raw program can cross this seam; only canonical checked jobs compile.
      Object.defineProperty(m.intents,p.id,{value:{reply:copy(event.payload.reply),input:p.input,program:compileJob(result)},enumerable:true,configurable:true,writable:true});
      machine({kind:'program.context',payload:kit(m.context)});
      machine({kind:'program.offer',payload:{id:p.id,player:m.owner,program:compileJob(result)}});
    } else if (result.type==='stop') {m.clarification=null;machine({kind:'owner.stop',payload:{player:m.owner}});}
    else if (result.type==='ask') {m.clarification={input:p.input};say(result.question);}
    else if (result.type==='decline') say(result.reason);
    else say(result.topic==='status'?`Job status: ${m.machine.job?.status??'idle'}.`:'I can move one block or come to a checked place in your claim.');
  } else if (['mc.result','mc.state','mc.stuck'].includes(event.kind)) machine(event);
  // Keep only active/queued intent descriptors; admission IDs are never evicted.
  const keep=[m.machine.job?.id,m.machine.queued?.id];
  for (const id of Object.keys(m.intents)) if (!keep.includes(id)) delete m.intents[id];
  return {actions,memory:m};
}
