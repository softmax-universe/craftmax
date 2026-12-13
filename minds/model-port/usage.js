// Host-side accounting only. Never retain prompts, replies, headers or credentials.
import {appendFileSync, mkdirSync, renameSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {randomUUID} from 'node:crypto';

const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
export function parseUsage(response) {
  const u = response?.usage ?? response ?? {};
  // Anthropic input_tokens excludes cache writes/reads; OpenAI's prompt total includes them.
  const input = [count(u.input_tokens), ...['cache_creation_input_tokens','cache_read_input_tokens']
    .map(key => u[key] === undefined ? 0 : count(u[key]))];
  const anthropicInput = input.includes(null) ? null : count(input.reduce((sum,n) => sum+n,0));
  return {
    prompt_tokens: u.prompt_tokens === undefined ? anthropicInput : count(u.prompt_tokens),
    cached_tokens: count(u.prompt_tokens_details?.cached_tokens ?? u.cache_read_input_tokens),
    completion_tokens: count(u.completion_tokens ?? u.output_tokens),
    // OpenAI reasoning is INCLUDED in completion_tokens; never charge twice.
    reasoning_tokens: count(u.completion_tokens_details?.reasoning_tokens ?? u.output_tokens_details?.reasoning_tokens ?? u.reasoning_tokens),
  };
}

// USD / million tokens. Exact model IDs only; host overrides for other models.
export const DEFAULT_PRICES = Object.freeze({
  'openai:gpt-4o-mini': {input:0.15, output:0.60},
  'openai:gpt-4o-mini-2024-07-18': {input:0.15, output:0.60},
  'openai:gpt-4o-2024-08-06': {input:2.50, output:10},
  'openai:gpt-4o-2024-11-20': {input:2.50, output:10},
  'openai:gpt-4o': {input:2.50, output:10},
});
export function estimateCost(tokens, price) {
  if (!price || tokens.prompt_tokens === null || tokens.completion_tokens === null) return null;
  if (![price.input, price.output].every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0))
    throw new TypeError('Prices must be nonnegative USD per million tokens');
  return (tokens.prompt_tokens * price.input + tokens.completion_tokens * price.output) / 1_000_000;
}

export function createUsageLogger({path, metricsPath = path && `${path}.metrics.json`,
  prices = DEFAULT_PRICES, now = Date.now, log = line => console.error(line),
  summaryCalls = 50, summaryMs = 600_000, timers = true, session = randomUUID()} = {}) {
  const totals = {calls:0, cached_tokens:0, prompt_tokens:0, completion_tokens:0, reasoning_tokens:0,
    estimated_usd:0, unknown_usage_calls:0, unknown_reasoning_calls:0, unknown_cost_calls:0};
  let lastSummary = now(), sinceSummary = 0, timer;
  const snapshot = () => ({session, ...totals, complete:totals.unknown_usage_calls === 0 && totals.unknown_reasoning_calls === 0 && totals.unknown_cost_calls === 0});
  const summary = () => {
    clearTimeout(timer);timer=null;
    if (!sinceSummary) return;
    log(`[llm-usage] ${JSON.stringify(snapshot())}`);
    sinceSummary = 0; lastSummary = now();
  };
  if (path) mkdirSync(dirname(path), {recursive:true, mode:0o700});
  if (metricsPath) mkdirSync(dirname(metricsPath), {recursive:true, mode:0o700});
  return {
    snapshot, summary, close() {summary();},
    record({component='model-port', provider='unknown', model='unknown', billing_mode='unknown', usage, status='ok'} = {}) {
      const tokens = parseUsage(usage);
      const cached = (usage?.prompt_tokens_details?.cached_tokens ?? 0)>0 ||
        (usage?.cache_read_input_tokens ?? 0)>0 || (usage?.cache_creation_input_tokens ?? 0)>0;
      const estimated_usd = ['recorded','scripted','local','subscription'].includes(billing_mode) ? 0
        : cached ? null : estimateCost(tokens, prices[`${provider}:${model}`]);
      totals.calls++; sinceSummary++;
      if(timers && !timer){timer=setTimeout(summary,summaryMs);timer.unref();}
      for (const field of ['prompt_tokens','cached_tokens','completion_tokens','reasoning_tokens']) totals[field] += tokens[field] ?? 0;
      if (tokens.prompt_tokens === null || tokens.completion_tokens === null) totals.unknown_usage_calls++;
      if (tokens.reasoning_tokens === null) totals.unknown_reasoning_calls++;
      if (estimated_usd === null) totals.unknown_cost_calls++;
      else totals.estimated_usd += estimated_usd;
      const record = {timestamp:new Date(now()).toISOString(), session, component, provider, model,
        ...tokens, estimated_usd, billing_mode, status, cumulative:snapshot()};
      if (path) appendFileSync(path, `${JSON.stringify(record)}\n`, {mode:0o600});
      if (metricsPath) {
        const temp = `${metricsPath}.${process.pid}.next`;
        writeFileSync(temp, `${JSON.stringify({timestamp:record.timestamp,...snapshot()})}\n`, {mode:0o600});
        renameSync(temp, metricsPath);
      }
      if (sinceSummary >= summaryCalls || now()-lastSummary >= summaryMs) summary();
      return record;
    },
  };
}

let defaultLogger;
export function sessionUsageLogger(env = process.env) {
  if (!defaultLogger) {
    const path = resolve(env.CRAFTMAX_USAGE_LOG ?? `.craftmax/llm-usage-${process.pid}-${randomUUID()}.jsonl`);
    const prices = {...DEFAULT_PRICES, ...JSON.parse(env.CRAFTMAX_LLM_PRICES ?? '{}')};
    defaultLogger = createUsageLogger({path, prices});
    console.error(`[llm-usage] JSONL=${path} metrics=${path}.metrics.json`);
  }
  return defaultLogger;
}

// Nested provider adapters report into the outer call rather than double count.
// onUsage accepts provider usage (not a model reply). Missing usage remains null.
export async function accountCall(metadata, operation, {logger, onUsage} = {}) {
  let observed, status = 'error';
  const report = value => {observed = value; onUsage?.(value);};
  try {const result = await operation(report); status = 'ok'; return result;}
  finally {if (!onUsage) (logger ?? sessionUsageLogger()).record({...metadata, ...observed, status});}
}
