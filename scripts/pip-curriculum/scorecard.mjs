import { checkCapture } from '../../evals/build-quality/checks.mjs';
import { findViolations } from '../smoke-coglet/audit.mjs';

const quantile = (values, q) => values.length ? [...values].sort((a,b)=>a-b)[Math.ceil(values.length*q)-1] : null;
const finite = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const time = value => typeof value === 'number' ? value : Date.parse(value);
const array = value => Array.isArray(value) ? value : [];
export function uniqueEvents(events) {
  const seen = new Set();
  return array(events).filter(e => {
    if (!e || typeof e.type !== 'string') throw new TypeError('episode event requires type');
    if (e.id == null) return true;
    const key = `${e.server_session ?? ''}:${e.id}`;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}

export function evaluateEpisode(episode) {
  if (!episode || episode.version !== 1 || !Array.isArray(episode.events)) throw new TypeError('expected episode version 1 with events');
  const events = uniqueEvents(episode.events), defects = [], missing = [];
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
  const bubbles = new Map(), bubbleKeys = new Set(); let duplicateChatBubbles = 0;
  for (const [i,m] of replies.entries()) bubbles.set(m.id ?? `event-${i}`,m);
  for (const m of bubbles.values()) {
    const key = JSON.stringify([m.body,m.message_id,m.role,m.text]);
    if (bubbleKeys.has(key)) duplicateChatBubbles++; else bubbleKeys.add(key);
  }
  const hops = events.filter(e=>e.type==='bus').map(e=>e.data?.event).filter(Boolean);
  const rounds = hops.filter(h=>h.to==='model-port' && h.type==='llm.complete');
  const latencies = rounds.map(h=>h.ms).filter(finite);
  const turnRows=new Map(array(episode.initial?.latency).map(t=>[t.id,t]));
  for(const e of events)if(e.type==='turn.latency')turnRows.set(e.data.id,e.data);
  const turnLatency=Object.fromEntries(['input_to_hud_ms','submit_to_ack_ms','submit_to_first_reply_ms','submit_to_first_action_ms','preflight_ms','llm_ttft_ms','llm_total_ms','prompt_tokens','cached_tokens','adapter_ms'].map(key=>{
    const values=[...turnRows.values()].map(t=>t[key]).filter(finite);
    return [key,{samples:values.length,p50:quantile(values,.5),p95:quantile(values,.95)}];
  }));
  const errors = events.filter(e=>e.type==='error').length;
  const failedHops = hops.filter(h=>h.ok===false).length;
  const coglets = new Map(array(episode.initial?.coglets).map(c=>[c.name,c]));
  for (const e of events) if (e.type==='coglet.status') coglets.set(e.data.name,e.data);
  const nodes = [...coglets.values()];
  // Native telemetry has 9 guests/ports plus 5 read-only memory projections. A projection is healthy only when available.
  const healthy = nodes.filter(c=>c.health==='healthy' || (c.health==='projected' && c.available===true)).length;
  const cogletErrors = nodes.reduce((n,c)=>n+(finite(c.errors)?c.errors:0),0);
  const health = {healthy, total:nodes.length, target:14, errors:cogletErrors,
    unhealthy:nodes.filter(c=>!(c.health==='healthy' || (c.health==='projected' && c.available===true))).map(c=>c.name)};
  if (!nodes.length) missing.push('coglet health');
  else defect('coglet-health', healthy!==14 || nodes.length!==14 || cogletErrors>0 ? 1:0,health);
  defect('plan-validation-abort',planValidationAborts); defect('owner-text-gate-rewrite',ownerTextGateRewrites);
  defect('uncertain-receipt-hard-stop',uncertainReceiptHardStops); defect('duplicate-chat-bubble',duplicateChatBubbles);
  defect('error',errors); defect('failed-bus-hop',failedHops);
  const start = time(episode.startedAt), end = time(episode.endedAt);
  const durationMs = Number.isFinite(start) && Number.isFinite(end) && end>=start ? end-start : null;
  if (durationMs===null) missing.push('wall-clock duration');
  const usage = array(episode.usage).filter(u=>u.component==='model-port' && (!Number.isFinite(start) || time(u.timestamp)>=start) && (!Number.isFinite(end) || time(u.timestamp)<=end));
  const prompts = usage.map(u=>u.prompt_tokens).filter(finite);
  if (!usage.length || prompts.length!==usage.length || usage.length!==rounds.length) missing.push('prompt token usage');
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
    for (const v of array(ui.violations)) defect('ui-check',1,v);
    if (ui.checked!==true) missing.push('completed S8 audit');
    for (const field of ['worldParity','timelineParity','goalSynthesized','detailsStable']) {
      if (ui[field]===false) defect('ui-'+field);
      else if (ui[field]!==true) missing.push(field);
    }
  }
  if (!rounds.length) missing.push('model-port rounds and latency');
  else if (latencies.length!==rounds.length) missing.push('model-port latency samples');
  for (const issue of array(episode.observerErrors)) defect('observer-error',1,issue);
  return {version:1, schema:'pip-episode-scorecard/v1', episode:{id:episode.id ?? null,level:episode.level ?? null}, passed:!defects.length && !missing.length, status:defects.length?'fail':missing.length?'incomplete':'pass',
    reliability:{planValidationAborts,ownerTextGateRewrites,uncertainReceiptHardStops,duplicateChatBubbles,
      totalErrors:errors,failedBusHops:failedHops,cogletHealth:health},
    efficiency:{turnLatency,durationMs,llmRounds:rounds.length,modelPortLatencyMs:{samples:latencies.length,p50:quantile(latencies,.5),p95:quantile(latencies,.95)},
      promptTokens:{samples:prompts.length,total:prompts.length?prompts.reduce((a,b)=>a+b,0):null,first:prompts[0]??null,last:prompts.at(-1)??null,
        growth:prompts.length?prompts.at(-1)-prompts[0]:null,peak:prompts.length?Math.max(...prompts):null},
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
