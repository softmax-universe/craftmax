import { evaluateEpisode as evaluateCogletEpisode, uniqueEvents, timestamp, MILESTONES } from './vendor/coglet/scorecard.mjs';
import { checkCapture } from '../../evals/build-quality/checks.mjs';
import { findViolations } from './ui-audit.mjs';
export { uniqueEvents };
import { evaluateFactory } from './factory.mjs';

const quantile = (values, q) => values.length ? [...values].sort((a,b)=>a-b)[Math.ceil(values.length*q)-1] : null;
const finite = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const array = value => Array.isArray(value) ? value : [];
const parityChecks = ['worldParity','timelineParity','goalSynthesized','detailsStable'];

// Live-play latency / anti-spin budgets (overridable per episode via episode.latencyBudget).
export const DEFAULT_BUDGET = Object.freeze({ submit_to_first_reply_ms: 8000, submit_to_first_action_ms: 20000, maxRedundantQuerySpin: 2 });
const MUTATING_OP = /^mc\.(place|fill_area|blueprint|build|break|fill|structure)/;
const opName = d => d.op ?? d.method;

// Longest run of adjacent identical mc.query calls (same body and args), counting repeats only.
export function querySpin(rows) {
  let last = null, run = 0, longest = 0, redundant = 0;
  for (const d of rows) {
    const key = opName(d) === 'mc.query' ? JSON.stringify([d.body, d.args ?? {}]) : null;
    if (key !== null && key === last) { run++; redundant++; } else run = 0;
    longest = Math.max(longest, run); last = key;
  }
  return { redundant, longestRun: longest };
}
// Goals the runtime already cancelled or superseded must never run again.
export function zombieGoals(rows, { forbidFollowAfterBuild = false } = {}) {
  const zombies = [], cancelled = new Set(), built = new Set();
  for (const d of rows) {
    const id = `${d.body}:${d.id}`, op = opName(d);
    if (d.phase === 'result' && /cancel|abort|preempt/i.test(String(d.status ?? d.result?.status ?? ''))) { cancelled.add(id); continue; }
    if (cancelled.has(id) && d.phase === 'dispatch-attempt') zombies.push({ kind: 'cancelled-id-reactivated', id: d.id, op });
    else if (forbidFollowAfterBuild && d.phase === 'dispatch-attempt' && op === 'mc.follow' && built.has(d.body)) zombies.push({ kind: 'follow-after-build', id: d.id, op });
    if (d.phase === 'dispatch-attempt' && MUTATING_OP.test(op ?? '')) built.add(d.body);
  }
  return zombies;
}

// Collapse mirrored action.result/trace.action rows by wire ID and phase.
export function normalizeActions(events) {
  const rows = [], terminals = new Set();
  for (const e of events.filter(e => ['trace.action','action.result'].includes(e.type))) {
    const d=e.data ?? {}, r=d.receipt ?? {};
    const row={...d, id:d.wire_id ?? r.id ?? d.id, phase:e.type==='action.result'?'result':d.phase,
      status:d.status ?? r.result?.status ?? r.status};
    const key = `${row.body}:${row.id}`;
    // Dispatch attempts are separate occurrences, even with reused wire IDs.
    if (row.phase === 'dispatch-attempt') { terminals.delete(key); rows.push(row); }
    else if (!terminals.has(key)) { terminals.add(key); rows.push(row); }
  }
  return rows;
}
export function liveGates({ latency, actions = [], budget: overrides, forbidFollowAfterBuild = false, actionRequired = true }) {
  const budget = { ...DEFAULT_BUDGET, ...overrides };
  for (const [key,value] of Object.entries(budget)) if (!finite(value)) throw Error(`Invalid latency budget: ${key}`);
  const defects = [];
  for (const key of ['submit_to_first_reply_ms','submit_to_first_action_ms']) {
    if (key === 'submit_to_first_action_ms' && !actionRequired && latency[key] == null) continue;
    if (!finite(latency[key]) || latency[key] > budget[key]) defects.push({code:'latency-budget', key, value:latency[key], budget:budget[key]});
  }
  const spin = querySpin(actions.filter(d => d.phase === 'dispatch-attempt'));
  if (spin.longestRun > budget.maxRedundantQuerySpin) defects.push({code:'mc-query-spin', ...spin});
  const zombies = zombieGoals(actions,{forbidFollowAfterBuild});
  if (zombies.length) defects.push({code:'zombie-goal-resurrection', zombies});
  return { passed: !defects.length, latency, spin, zombieGoalResurrections:zombies.length, budget, defects };
}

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
  // Resident daemon exposes 7 canonical Coglets; legacy 14-node fixtures have 9 guests/ports + 5 memory projections.
  const {healthy,total,errors:cogletErrors,unhealthy} = cogletHealth;
  const target = (episode.initial?.mode === 'resident' || episode.mode === 'resident') ? 7 : 14;
  const health = {healthy,total,target,errors:cogletErrors,unhealthy};
  if (!total) missing.push('coglet health');
  else defect('coglet-health', healthy!==target || total!==target || cogletErrors>0 ? 1:0,health);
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
  const budget = { ...DEFAULT_BUDGET, ...episode.latencyBudget };
  const orderedTurns = [...turnRows.values()];
  // Every submitted turn matters; an early fast reply must not hide a slow interrupt.
  const firstTurn = key => { const values = orderedTurns.map(t => t[key]).filter(finite); return values.length ? Math.max(...values) : null; };
  const slow = [];
  const perEpisodeLatency = Object.fromEntries(['submit_to_first_reply_ms','submit_to_first_action_ms'].map(key => {
    const value = firstTurn(key);
    if (episode.latencyBudget?.[key] !== undefined &&
        (!orderedTurns.length || orderedTurns.some(t => !finite(t[key]) || t[key] < 0))) missing.push(`latency:${key}`);
    if (value !== null && value > budget[key]) slow.push({ key, value, budget: budget[key] });
    return [key, value];
  }));
  for (const s of slow) defect('latency-budget', 1, s);
  const actionRows = normalizeActions(events);
  const requests = actionRows.filter(d=>d.phase==='dispatch-attempt');
  const spin = querySpin(requests.length ? requests : actionRows.filter(d=>d.phase==='result'));
  if (spin.longestRun > budget.maxRedundantQuerySpin) defect('mc-query-spin', 1, { ...spin, max: budget.maxRedundantQuerySpin });
  const zombies = zombieGoals(actionRows,{forbidFollowAfterBuild:episode.forbidFollowAfterBuild===true||episode.perturb==='follow-to-build-preempt'});
  defect('zombie-goal-resurrection', zombies.length, zombies);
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
      submit_to_first_reply_ms:perEpisodeLatency.submit_to_first_reply_ms,submit_to_first_action_ms:perEpisodeLatency.submit_to_first_action_ms,
      redundantConsecutiveQueries:spin.redundant,longestQuerySpinRun:spin.longestRun,zombieGoalResurrections:zombies.length,latencyBudget:budget,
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
