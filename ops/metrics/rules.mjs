// JSON is also YAML; emitted files are consumed unchanged by Prometheus/promtool.
import {readFileSync, writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export function rules(p) {
  const required = ['rejects','escalations','replySeconds','fallbackShare','modelErrors','spendUsd'];
  if (!p || Object.keys(p).length !== required.length || required.some(k => typeof p[k] !== 'number' || !Number.isFinite(p[k]) || p[k] <= 0)
    || p.fallbackShare >= 1 || p.replySeconds >= 60) throw new TypeError('Supply explicit positive alert policy thresholds');
  const sum = metric => `sum by(server,kind) (increase(craftmax_${metric}[5m]))`;
  const hist = metric => `histogram_quantile(0.95, sum by(server,kind,surface,le) (rate(craftmax_${metric}_bucket[5m])))`;
  // Only fresh server observations suppress helper latency; stale/absent data is unknown.
  const lag = '(max by(server) (craftmax_server_mspt) > 50) and on(server) (time() - max by(server) (craftmax_server_health_at_seconds) < 30) and on(server) (time() - max by(server) (craftmax_server_health_at_seconds) >= 0)';
  const specs = [
    ['ServerLagging', lag, 'warning', 'server-lagging'],
    ['ConnectionDown', 'craftmax_connection_up == 0', 'critical', 'connection-down'],
    ['RejectSpike', `${sum('actions_total{source="adapter",status="rejected"}')} > ${p.rejects}`, 'warning', 'reject-spike'],
    ['StuckRate', `${sum('escalations_total')} > ${p.escalations}`, 'warning', 'stuck-rate'],
    ['ReplyLatency', `(${hist('reply_latency_seconds')} > ${p.replySeconds}) unless on(server) (${lag})`, 'warning', 'reply-latency'],
    ['VillagerFallback', `${sum('villager_answers_total{outcome="fallback"}')} / ${sum('villager_answers_total')} > ${p.fallbackShare}`, 'warning', 'villager-fallback'],
    ['ModelErrors', `${sum('model_requests_total{outcome="error"}')} > ${p.modelErrors}`, 'warning', 'model-errors'],
    ['SpendRate', `${sum('model_spend_usd_total')} > ${p.spendUsd}`, 'warning', 'spend-rate'],
    ['MinorFilterHit', `${sum('filter_hits_total{class="minor"}')} > 0`, 'critical', 'minor-filter-hit'],
    ['MetricsMissing', 'up{job="craftmax"} == 0', 'critical', 'metrics-missing'],
  ];
  const coverage = ['helper_seconds_total','active_owner_day_observations_total'].map((denom,i) => ({
    record: `craftmax_cost_${i===0?'helper':'owner'}_coverage`,
    expr: `(craftmax_model_spend_usd_total * 0 + 1) and on(server,kind) (timestamp(craftmax_model_spend_usd_total) == on(server,kind) timestamp(craftmax_${denom})) and on(server,kind) (timestamp(craftmax_model_spend_usd_total) == on(server,kind) timestamp(craftmax_scope_info)) and on(server,kind) (time() - timestamp(craftmax_scope_info) < 15)`
  }));
  return {groups:[{name:'craftmax', interval:'15s', rules:[...coverage,...specs.map(([name,expr,severity,section]) => ({
    alert:`Craftmax${name}`, expr, for: name === 'ServerLagging' ? '2m' : name === 'MinorFilterHit' ? '0s' : '30s',
    labels:{severity}, annotations:{summary:`Craftmax ${section}`,runbook_url:`ops/metrics/README.md#${section}`}
  }))]}]};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 4) throw new Error('usage: node ops/metrics/rules.mjs POLICY.json OUTPUT.yml');
  writeFileSync(process.argv[3], JSON.stringify(rules(JSON.parse(readFileSync(process.argv[2]))),null,2)+'\n');
}
