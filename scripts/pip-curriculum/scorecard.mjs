import { evaluateEpisode as evaluateCogletEpisode, uniqueEvents, timestamp, MILESTONES } from './vendor/coglet/scorecard.mjs';
import { checkCapture } from '../../evals/build-quality/checks.mjs';
import { findViolations } from '../smoke-coglet/audit.mjs';
export { uniqueEvents };
import { evaluateFactory } from './factory.mjs';

const quantile = (values, q) => values.length ? [...values].sort((a,b)=>a-b)[Math.ceil(values.length*q)-1] : null;
const finite = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const array = value => Array.isArray(value) ? value : [];
const parityChecks = ['worldParity','timelineParity','goalSynthesized','detailsStable'];

export function evaluateEpisode(episode) {
  if (!episode || episode.version !== 1 || !Array.isArray(episode.events)) throw new TypeError('expected episode version 1 with events');
  const events = uniqueEvents(episode.events), defects = [], missing = [];
  // CraftMax measures only the model-port stream, retaining all observed turn stages.
  const hops = events.filter(e=>e.type==='bus').map(e=>e.data?.event).filter(Boolean);
  const generic = evaluateCogletEpisode({
    ...episode, expectedCoglets:undefined, parityChecks,
    // Pip replay assigns supplied events to the episode. The live snapshot adapter clips history on ingress.
    events:[
      ...events.filter(e=>['error','coglet.status'].includes(e.type)).map(e=>({...e,time:undefined,at:undefined})),
      // Non-model-port completions still count as bus hops for reliability.
      ...hops.map(event=>({type:'bus',data:{event:event.type==='llm.complete' && event.to!=='model-port' ? {ok:event.ok} : event}})),
    ],
    usage:array(episode.usage).filter(u=>u.component==='model-port'),
  });
  const {totalErrors:errors,failedBusHops:failedHops,cogletHealth} = generic.reliability;
  const {durationMs,promptTokens,modelLatencyMs,llmRounds} = generic.efficiency;
  const defect = (code, count = 1, detail) => {
    const category = code.startsWith('ui-') ? 'ui-memory-parity' : code==='world-quality' ? 'world-quality' : code==='observer-error' ? 'observation' : 'reliability';
    if (count) defects.push({code, category, severity:'error', reason:code.replaceAll('-',' '), evidence:detail ?? null, count});
  };
  const chat = events.filter(e=>e.type==='chat.message').map(e=>e.data ?? {});
  const replies = [...new Map(chat.filter(m=>['assistant','cogent'].includes(m.role)).map((m,i)=>[m.id ?? `event-${i}`,m])).values()];
  const countText = re => replies.filter(m=>re.test(m.text ?? '')).length;
  const planValidationAborts = countText(/I couldn['’]t use that plan/i);
  const ownerTextGateRewrites = countText(/inside your claim/i);
  const uncertainReceiptHardStops = events.filter(e=>(e.type==='intent.report' && e.data?.status==='uncertain') ||
    (e.type==='bus' && e.data?.publisher==='native/product' && e.data?.event?.args?.intent_status==='uncertain')).length;
  // A chat ID is an upsert, not another bubble. Different IDs with the same request/body/role/text are duplicates.
  const bubbleKeys = new Set(); let duplicateChatBubbles = 0;
  for (const m of replies) {
    const key = JSON.stringify([m.body,m.message_id,m.role,m.text]);
    if (bubbleKeys.has(key)) duplicateChatBubbles++; else bubbleKeys.add(key);
  }
  const turnRows=new Map(array(episode.initial?.latency).map(t=>[t.id,t]));
  for(const e of events)if(e.type==='turn.latency')turnRows.set(e.data.id,e.data);
  const turnLatency=Object.fromEntries([...MILESTONES,'preflight_ms','llm_ttft_ms','llm_total_ms','prompt_tokens','cached_tokens','adapter_ms'].map(key=>{
    const values=[...turnRows.values()].map(t=>t[key]).filter(finite);
    return [key,{samples:values.length,p50:quantile(values,.5),p95:quantile(values,.95)}];
  }));
  // Native telemetry has 9 guests/ports and 5 read-only memory projections.
  const {healthy,total,errors:cogletErrors,unhealthy} = cogletHealth;
  const health = {healthy,total,target:14,errors:cogletErrors,unhealthy};
  if (!total) missing.push('coglet health');
  else defect('coglet-health', healthy!==14 || total!==14 || cogletErrors>0 ? 1:0,health);
  defect('plan-validation-abort',planValidationAborts); defect('owner-text-gate-rewrite',ownerTextGateRewrites);
  defect('uncertain-receipt-hard-stop',uncertainReceiptHardStops); defect('duplicate-chat-bubble',duplicateChatBubbles);
  defect('error',errors); defect('failed-bus-hop',failedHops);
  for (const key of ['wall-clock duration','prompt token usage']) if (generic.coverage.missing.includes(key)) missing.push(key);
  // Only adapter-source receipts count as effects. trace.action and action.result may mirror the same wire ID.
  const receipts = new Map();
  for (const e of events) {
    const d=e.data ?? {};
    if (e.type==='trace.action' && d.phase==='result' && d.source==='adapter') receipts.set(`${d.body}:${d.id}`,{...d,result:d.receipt?.result ?? d.result});
    if (e.type==='action.result' && d.receipt?.source==='adapter') receipts.set(`${d.body}:${d.wire_id ?? d.receipt.id ?? d.id}`,{...d,...d.receipt,result:d.receipt.result});
  }
  let blocksChanged=0, queryRounds=0, wastedQueryRounds=0; const lastQueries=new Map();
  for (const d of receipts.values()) {
    const changed=array(d.result?.evidence?.changed).filter(c=>c.from!==c.to);
    blocksChanged+=changed.length;
    if (changed.length) lastQueries.clear();
    if (d.op==='mc.query') {
      queryRounds++;
      const key=JSON.stringify([d.body,d.args ?? {}]), result=JSON.stringify(d.result);
      if (lastQueries.get(key)===result) wastedQueryRounds++;
      lastQueries.set(key,result);
    }
  }
  const worldResults = array(episode.captures).map(({capture,caseSpec})=> {
    try { return checkCapture(capture,caseSpec); }
    catch(error) { return {pass:false,error:error.message}; }
  });
  const worldApplicable = episode.worldApplicable === true || worldResults.length>0;
  if (worldApplicable && !worldResults.length) missing.push('build-quality capture');
  worldResults.forEach((r,i)=>defect('world-quality',r.pass?0:1,{capture:i,...r}));
  const ui = episode.ui;
  if (!ui) missing.push('S8 UI and memory parity');
  else {
    for (const v of findViolations(array(ui.snapshots))) defect('ui-field',1,v);
    for (const issue of generic.defects.filter(d=>d.code==='ui-check')) defect(issue.code,issue.count,issue.evidence);
    if (generic.coverage.missing.includes('completed S8 audit')) missing.push('completed S8 audit');
    for (const field of parityChecks) {
      if (generic.defects.some(d=>d.code===`ui-${field}`)) defect(`ui-${field}`);
      else if (generic.coverage.missing.includes(`S8:${field}`)) missing.push(field);
    }
  }
  if (!llmRounds) missing.push('model-port rounds and latency');
  else if (modelLatencyMs.samples!==llmRounds) missing.push('model-port latency samples');
  for (const issue of generic.defects.filter(d=>d.category==='observation')) defect(issue.code,issue.count,issue.evidence);
  const factory = evaluateFactory(episode, episode.events.filter(e => e && typeof e.type === 'string'));
  if (factory) { defects.push(...factory.defects); missing.push(...factory.missing); }
  return {factory,version:1, schema:'pip-episode-scorecard/v1', episode:{id:episode.id ?? null,level:episode.level ?? null}, passed:!defects.length && !missing.length, status:defects.length?'fail':missing.length?'incomplete':'pass',
    reliability:{planValidationAborts,ownerTextGateRewrites,uncertainReceiptHardStops,duplicateChatBubbles,
      totalErrors:errors,failedBusHops:failedHops,cogletHealth:health},
    efficiency:{turnLatency,durationMs,llmRounds,modelPortLatencyMs:modelLatencyMs,
      promptTokens,
      blocksChanged,blocksPerSecond:durationMs>0?blocksChanged/(durationMs/1000):null,queryRounds,wastedQueryRounds,
      wastedQueryDefinition:'identical adapter query args/result repeated without intervening observed block changes'},
    worldQuality:{status:worldResults.length?(worldResults.every(r=>r.pass)?'pass':'fail'):worldApplicable?'incomplete':'not-applicable',captures:worldResults},
    uiMemoryParity:ui ?? {checked:false},coverage:{events:events.length,missing},defects};
}

export function scorecardMarkdown(card) {
  const lines=['# Episode Scorecard', '', `Episode: ${card.episode.id ?? 'unnamed'} (level ${card.episode.level ?? 'unspecified'})`, `Status: ${card.status}`, '',
    '## Reliability', ...Object.entries(card.reliability).map(([k,v])=>`- ${k}: ${typeof v==='object'?JSON.stringify(v):v}`),
    '', '## Efficiency', ...Object.entries(card.efficiency).map(([k,v])=>`- ${k}: ${typeof v==='object'?JSON.stringify(v):v}`),
    '', `## World Quality: ${card.worldQuality.status}`, '', '## UI & Memory Parity',
    `- checked: ${card.uiMemoryParity.checked}`, '', '## Defects', ...card.defects.map(d=>`- ${d.code}: ${d.count}`),
    '', '## Missing Evidence', ...card.coverage.missing.map(m=>`- ${m}`)];
  return lines.join('\n')+'\n';
}
