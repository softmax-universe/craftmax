// Opt-in reference build policy. Host-normalized inputs only; no I/O or clocks.
import {initialMemory, step} from '../core/index.js';
const copy = v => JSON.parse(JSON.stringify(v));
const terminal = j => !j || ['done','stopped','needs-help','unsupported'].includes(j.status);
const owner = p => typeof p?.online === 'boolean' && ['on','off'].includes(p.away_work);
const progress = m => ({verified:new Set(m.job?.completed ?? []).size,total:m.job?.placements?.length ?? 0});
export function initialAwayMemory(body) {
  return {core:initialMemory(body),policy:{online:false,away_work:'off',bound:false,sequence:0,episode:null,parked:null,summary:null}};
}
/** The host owns queued dispatch: atomically replace the outbox on `discard`,
 * fence obsolete deliveries, and never retry an uncertain summary. */
export function awayStep(event, memory) {
  const m=copy(memory), p=m.policy, actions=[];
  let discard=false;
  const emit=(kind,payload)=>{
    const a={kind,body:m.core.body,correlation_id:`${m.core.body}:away:${++p.sequence}`,payload};
    actions.push(a);return a;
  };
  const park=reason=>{
    if(p.parked || terminal(m.core.job))return;
    p.parked={reason,...progress(m.core)};
    // Invalidate uncertain work locally. This is the controller's lifecycle
    // barrier, NOT a claim that the authenticated wire route disconnected.
    m.core=step({kind:'transport.disconnected',body:m.core.body,payload:{}},m.core).memory;
    discard=true;
  };
  const report=()=>{
    if(!p.episode)return;
    const {verified,total}=progress(m.core);
    const state=p.parked?.reason ?? (p.episode.done || m.core.job?.status==='done'?'done':m.core.job?.status==='waiting-material'?'materials':terminal(m.core.job)?'stopped':'working');
    const label={done:'Build complete',away_cap:'Build parked at the away cap',owner_away:'Build parked while you were away',stuck:'Build parked because it was stuck',materials:'Build waiting for materials',working:'Build still running'}[state] ?? 'Build stopped safely';
    // Report the last verified count, never a cursor or an uncertain effect.
    const a=emit('mc.reply',{text:`${label}: ${verified} / ${total} cells verified.`});
    p.summary={correlation_id:a.correlation_id,status:'attempted',...progress(m.core)};
    p.episode=null;
  };
  if(event?.body!==m.core.body)return {memory:m,actions,discard,dropText:!p.online};
  if(event.kind==='away.context') {
    if(!p.bound && !m.core.job && owner(event.payload)) {
      p.bound=true;p.online=event.payload.online;p.away_work=event.payload.away_work;
    }
    return {memory:m,actions,discard,dropText:!p.online};
  }
  if(!p.bound && ['body.gone','transport.disconnected'].includes(event.kind)) {
    m.core=step(event,m.core).memory;discard=true;
    if(event.kind==='body.gone')p.parked={reason:'terminal',...progress(m.core)};
    return {memory:m,actions,discard,dropText:!p.online};
  }
  if(!p.bound)return {memory:m,actions,discard,dropText:!p.online};
  if(event.kind==='mc.state' && typeof event.payload?.owner?.online==='boolean') {
    const o=event.payload.owner, wasOnline=p.online;
    p.online=o.online;
    // Legacy/missing/invalid setting never grants offline work.
    p.away_work=o.away_work==='on'?'on':'off';
    if(wasOnline&&!p.online && !terminal(m.core.job)) p.episode={jobId:m.core.job.id};
    if(!p.online && p.away_work==='off') {park('owner_away');discard=true;}
    if(!wasOnline&&p.online)report();
  }
  if(event.kind==='mc.result' && event.correlation_id===p.summary?.correlation_id) {
    if(p.summary.status==='attempted')p.summary.status=event.payload?.status==='done'&&event.payload.code==='shown'?'shown':'not-shown';
    return {memory:m,actions,discard,dropText:!p.online};
  }
  if(['body.gone','transport.disconnected'].includes(event.kind)) {
    // A route lifecycle cannot erase a receipt-settled away completion.
    if(p.episode && m.core.job?.status==='done')p.episode.done=true;
    const out=step(event,m.core);m.core=out.memory;discard=true;
    // Terminal removal is never resumable. Transport recovery still needs the
    // original runtime's fresh authenticated route and current admission.
    if(event.kind==='body.gone')p.parked={reason:'terminal',...progress(m.core)};
    return {memory:m,actions,discard,dropText:!p.online};
  }
  if(event.kind==='away.resume') {
    if(!p.online || !p.parked || p.parked.reason==='terminal')return {memory:m,actions,discard,dropText:!p.online};
    // Same landed strict admission/age/claim/unique-session validation. A host
    // must mint this epoch and supply CURRENT authority, not replay logout data.
    const out=step({kind:'body.appeared',body:event.body,payload:event.payload},m.core);
    m.core=out.memory;actions.push(...out.actions);
    if(out.actions.some(a=>a.kind==='mc.stop'))p.parked=null;
    return {memory:m,actions,discard,dropText:!p.online};
  }
  if(event.kind==='job.start' && (!p.online || p.parked || event.payload?.kind!=='build'))return {memory:m,actions,discard,dropText:!p.online};
  if(p.parked || !p.online&&p.away_work!=='on')return {memory:m,actions,discard,dropText:!p.online};
  const current=m.core.inFlight?.action;
  if(event.kind==='mc.result' && current?.correlation_id===event.correlation_id
    && ['away_cap','owner_away'].includes(event.payload?.code)
    && ['rejected','cancelled'].includes(event.payload?.status)) {
    park(event.payload.code);
    return {memory:m,actions,discard,dropText:!p.online};
  }
  if(!p.online && event.kind==='mc.stuck' && current?.correlation_id===event.correlation_id) {
    park('stuck');emit('mc.stop',{});
    return {memory:m,actions,discard,dropText:!p.online};
  }
  const out=step(event,m.core);m.core=out.memory;
  // Typed builds need no model. Drop private text offline, including done,
  // missing-material and error escalation. Never queue it for later replay.
  actions.push(...out.actions.filter(a=>a.kind.startsWith('mc.') && (p.online||a.kind!=='mc.reply')));
  return {memory:m,actions,discard,dropText:!p.online};
}
