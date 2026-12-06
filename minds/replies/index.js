import {initialMemory as groundingMemory, step as groundingStep, ownerInstruction} from '../instructions/index.js';
const copy = v => JSON.parse(JSON.stringify(v));

import {filterLine, rules, policyMode} from '../reply-filter/index.js';
export const lines = rules.templates;
const refusals = Object.freeze({
  'That place is outside your claim.': 'That place is outside your claim.',
  'That job is not available.': 'That job is not available.',
  'That material or count is not supported.': 'That material or count is not supported.',
  'That move is impossible or too large.': 'That move is impossible or too large.',
  'The source block does not match.': lines.missing,
  not_in_claim: 'That place is outside your claim.',
  no_item: lines.missing, target_changed: lines.missing,
  unsupported: 'That job is not available.',
});
export const answerSchema = {type:'object',additionalProperties:false,required:['text'],properties:{text:{type:'string'}}};
// Deliberately closed game vocabulary: a keyword/URL blocklist cannot prove that
// arbitrary prose is game-only or does not ask a child for personal information.
export function checkedModelText(reply) {
  return [lines.howto, lines.redirect].includes(reply?.text) && Object.keys(reply).length === 1
    ? reply.text : lines.redirect;
}
export function initialMemory(body, owner, context, policy = null) {
  return {version:1, body, owner, grounding:groundingMemory(body,owner,context), policy:copy(policy),
    sequence:0, pending:{}, banned:[], filterCounts:{}, model:null};
}
export function heard(message, id) {
  const event=ownerInstruction(message,id);
  // Classification remains a host-validated wire attribute, not text or model input.
  event.payload.data_class=message.params.data.data_class;
  return event;
}
function permitted(m) {
  const p=m.policy, limit=p?.reply_chars?.[p?.data_class];
  return m.grounding.available && p?.owner_online === true && p?.reply_allowed === true
    && ['minor','adult'].includes(p.data_class) && Number.isSafeInteger(limit) && limit>0;
}
/** Pure owner-only wrapper. Host normalizes authenticated hello/class/presence
 * into reply.context and routes ALL outgoing talk through this reducer. */
export function step(event, memory) {
  const m=copy(memory), actions=[];
  if (event.body!==m.body) return {actions,memory:m};
  const emit=(kind,payload)=>{
    const a={kind,body:m.body,correlation_id:`${m.body}:reply:${++m.sequence}`,payload:copy(payload)};
    actions.push(a);return a;
  };
  const say=(text,followup=false,purpose='template')=>{
    if (!permitted(m) || Object.keys(m.pending).length>=32) return;
    const checked=filterLine(text,m.policy,m.banned,purpose);
    m.filterCounts ??= {}; // Existing v1 checkpoints predate rule counters.
    m.filterCounts[checked.rule]=(m.filterCounts[checked.rule]??0)+1;
    if (checked.text===null) return;
    text=checked.text;
    const a=emit('mc.reply',{text});m.pending[a.correlation_id]={text,followup};
  };
  if (event.kind==='reply.context') {
    m.policy=copy(event.payload);m.model=null;
    return {actions,memory:m};
  }
  if (event.kind==='mc.result' && Object.hasOwn(m.pending,event.correlation_id)) {
    const sent=m.pending[event.correlation_id];delete m.pending[event.correlation_id];
    if (event.payload?.code==='moderation_dropped') {
      if (!m.banned.includes(sent.text)) m.banned.push(sent.text);
      if (!sent.followup && sent.text!==lines.dropped) say(lines.dropped,true);
    }
    return {actions,memory:m};
  }
  if (event.kind==='llm.reply' && m.model?.correlation_id===event.correlation_id) {
    m.model=null;
    const value=event.payload?.reply;
    say(value && typeof value==='object' && Object.keys(value).length===1 ? value.text : null,false,'answer');
    return {actions,memory:m};
  }
  // Product hosts reject unreviewed grounding prose BEFORE the generic
  // grounding reducer erases it into an ask/decline template. Keep the historical
  // diagnostic reducer contract unchanged for existing frozen recorded exams.
  // This is a closed game vocabulary, not a semantic/blocklist classifier.
  if(event.kind==='llm.reply' && m.grounding.pending && event.correlation_id===m.grounding.pending.correlation_id
    && m.policy?.grounding_text_mode==='reviewed-product') {
    const raw=event.payload?.reply;
    const field=raw?.type==='ask'?'question':raw?.type==='decline'?'reason':null;
    const reviewed=raw?.type==='ask'
      ? ['Which source and destination should I use?','Which source and destination should I use? Point, name a place, or give coordinates.']
      : ['I cannot help with that instruction.','That place is outside your claim.','That job is not available.','That material or count is not supported.'];
    if(field && (Object.keys(raw).sort().join(',')!==[field,'type'].sort().join(',') || !reviewed.includes(raw[field]))) {
      m.grounding.pending=null;m.grounding.clarification=null;
      say(lines.redirect);
      return {actions,memory:m};
    }
  }
  const before=m.grounding;
  const out=groundingStep(event,before);m.grounding=out.memory;
  if (event.kind==='body.gone') m.model=null;
  // An accepted new owner turn invalidates any outstanding answer, including
  // an instruction whose grounding model has not completed yet.
  if (out.memory.seen.length!==before.seen.length) {
    m.model=null;
    // Queued chat carries an observation, not current host class authority.
    // It may conservatively downgrade, but only reply.context may authorize adult.
    if (event.payload.data_class === 'minor' && m.policy?.data_class === 'adult') m.policy.data_class='minor';
  }
  // Exact status requests need no inference. Retain grounding's owner/receipt
  // checks and dispatch the fixed semantic answer locally, never call a model.
  const line=event.payload?.line;
  const name=typeof m.policy?.helper_name==='string' ? m.policy.helper_name.replace(/^\[AI\] /,'') : null;
  const addressed=typeof line==='string' && typeof name==='string' && name && line.startsWith(`${name},`)
    ? line.slice(name.length+1).trim() : line;
  if (event.kind==='owner.instruction' && out.memory.pending
    && out.memory.seen.length!==before.seen.length
    && /^(?:how['’]s it going\??|status\??)$/i.test(addressed?.trim())) {
    return step({kind:'llm.reply',body:m.body,correlation_id:out.memory.pending.correlation_id,
      payload:{reply:{type:'answer',topic:'status'}}},m);
  }
  const groundedAnswer=event.kind==='llm.reply' && event.correlation_id===before.pending?.correlation_id
    && out.memory.outcome?.type==='answer';
  const outcome=out.memory.outcome;
  for (const a of out.actions) {
    if (a.kind!=='mc.reply') {actions.push(a);continue;}
    if (!a.correlation_id.startsWith(`${m.body}:instruction:`)) {
      if (a.payload.text===lines.done) say(lines.done);
      else {
        const code=out.memory.core.job?.failure?.reason?.code;
        say(Object.hasOwn(refusals,code)?refusals[code]:lines.stuck);
      }
    } else if (groundedAnswer && outcome.topic==='status') {
      const job=out.memory.core.job;
      say(job ? `Blocks placed: ${job.status==='done'?1:0}/1; source dug: ${job.dug?1:0}/1.` : 'No game job is running.');
    } else if (groundedAnswer && outcome.topic==='how-to') {
      if (permitted(m)) {
        const request=emit('llm.complete',{purpose:'owner-how-to',prompt:JSON.stringify({
          instruction:policyMode(m.policy)==='blocklist-moderation'
            ? 'Answer the Minecraft question briefly. Do not request personal information or include links, contacts or unsafe topics.'
            : 'Select one approved game answer verbatim. Otherwise redirect to the game.',
          question:before.pending.input.line,
          ...(policyMode(m.policy)==='blocklist-moderation'?{}:{approved:[lines.howto,lines.redirect]})}),schema:answerSchema});
        m.model={correlation_id:request.correlation_id};
      }
    } else if (outcome?.type==='ask') say(lines.ask);
    else if (outcome?.type==='decline') say(Object.hasOwn(refusals,outcome.reason)?refusals[outcome.reason]:lines.decline);
    else if (a.payload.text===lines.done) say(lines.done);
    else if (a.payload.text==='I am replacing the previous job with this instruction.') say(a.payload.text);
    else if (a.payload.text==='I am stopping the job.') say(a.payload.text);
    else say(lines.stuck);
  }
  const oldJob=before.core.job, job=out.memory.core.job;
  if (job && job.id!==oldJob?.id) say(lines.ack);
  return {actions,memory:m};
}
