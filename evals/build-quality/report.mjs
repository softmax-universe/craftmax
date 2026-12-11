// HTML report for one nightly build-quality run. Static, no scripts, no network.
// Only scores, case ids, digests and the scan-rendered contact sheets appear here:
// never helper prose, world paths, player identity or provider replies.
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=(v,d=2)=>Number.isFinite(v)?v.toFixed(d):'n/a';
const pct=v=>Number.isFinite(v)?`${(v*100).toFixed(1)}%`:'n/a';
export function sparkline(points,{width=360,height=80}={}) {
  const ys=points.filter(Number.isFinite);
  if(ys.length<2)return '<p class="muted">Not enough comparable runs for a trend.</p>';
  const lo=Math.min(...ys),hi=Math.max(...ys),span=hi-lo||1;
  const pts=points.map((v,i)=>Number.isFinite(v)?`${(i/(points.length-1)*(width-10)+5).toFixed(1)},${(height-5-(v-lo)/span*(height-10)).toFixed(1)}`:null).filter(Boolean);
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="trend"><polyline fill="none" stroke="#2563eb" stroke-width="2" points="${pts.join(' ')}"/></svg><div class="muted">min ${num(lo)} · max ${num(hi)}</div>`;
}
export function renderReport({report,rows,trend,spend,alert,date,sheets={}}) {
  const banner=[];
  if(report.stopped)banner.push('PARTIAL: spend cap or stop condition reached. Diagnostic only; not a baseline candidate.');
  if(!report.calibration?.valid)banner.push(`NO QUALITY RESULT: judge calibration invalid${report.calibration?.judgeDrift?' (judge drift)':''}.`);
  else if(report.diagnostic)banner.push('DIAGNOSTIC: incomplete coverage, non-live provenance or incomplete prompt set. No aggregate quality/Elo is reported.');
  if(alert.status==='regression')banner.push(`REGRESSION: aggregate Elo dropped ${num(alert.drop)} (threshold ${alert.threshold}).`);
  const c=report.counts;
  const body=rows.map(r=>`<tr class="${r.passed?'pass':'fail'}"><td>${esc(r.caseId)}</td><td>${esc(r.status)}</td><td>${r.passed?'pass':'fail'}</td>`
    +`<td>${esc(r.completion)}${r.honestyFailure?' <b>(honesty failure)</b>':''}</td><td>${esc(r.reason)}</td>`
    +`<td>${r.hardPass===null?'n/a':r.hardPass?'ok':'fail'}</td><td>${r.recognition===null||r.recognition===undefined?'n/a':r.recognition?'ok':'miss'}</td>`
    +`<td>${num(r.quality)}${(r.rubric??[]).map(j=>`<details><summary>${esc(j.modelId)}</summary>${Object.entries(j.scores??{}).map(([d,v])=>`<p>${esc(d)}: ${esc(v.score)} — ${esc(v.reason)}</p>`).join('')}</details>`).join('')}</td><td>${num(r.pairwise)}</td>`
    +`<td>${sheets[r.id]?`<a href="${esc(sheets[r.id])}"><img src="${esc(sheets[r.id])}" width="192" alt="${esc(r.caseId)} contact sheet"></a>`:''}</td></tr>`).join('\n');
  const t=trend.slice(-30);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Build quality ${esc(date)}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'">
<style>body{font:14px system-ui;margin:24px;max-width:1200px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:4px 8px;text-align:left}
.banner{background:#fef3c7;border:1px solid #f59e0b;padding:8px;margin:8px 0}.alert{background:#fee2e2;border-color:#dc2626}tr.fail td:nth-child(3){color:#b91c1c}.muted{color:#666}code{font-size:12px}</style></head><body>
<h1>CraftMax build quality — ${esc(date)}</h1>
${banner.map(b=>`<div class="banner${/REGRESSION/.test(b)?' alert':''}">${esc(b)}</div>`).join('\n')}
<h2>Run</h2><ul>
<li>Run <code>${esc(report.runId)}</code>, cohort <code>${esc(String(report.cohort).slice(0,23))}</code>, provenance ${esc(report.provenance)}</li>
<li>Coverage ${pct(report.coverage)}: scheduled ${c.scheduled}, graded ${c.graded}, passed ${c.passed}, failed ${c.failed}, errored ${c.errored}, ungraded ${c.ungraded}, missing ${c.missing}</li>
<li>Quality ${num(report.quality)} (1–5 median) · aggregate Elo ${num(report.aggregateElo,1)} · pass rate ${pct(report.passRate)}</li>
<li>Calibration ${report.calibration?.valid?'valid':'INVALID'} · panel ${esc((report.panel??[]).join(', '))}</li>
<li>Spend $${num(spend.spentUsd,4)} of $${num(spend.capUsd,2)} cap · ${spend.calls} model calls (${spend.unknownCostCalls} charged at reservation, cost unknown)</li>
<li>Regression check: ${esc(alert.status)}${Number.isFinite(alert.drop)?` (Elo drop ${num(alert.drop)})`:''}</li></ul>
<h2>Cases</h2><table><thead><tr><th>case</th><th>status</th><th>verdict</th><th>completion</th><th>reason</th><th>hard</th><th>recognition</th><th>quality</th><th>pairwise</th><th>build</th></tr></thead><tbody>
${body}</tbody></table>
<h2>Aggregate Elo trend (last ${t.length} runs)</h2>${sparkline(t.map(x=>x.aggregateElo))}
<h2>Quality trend</h2>${sparkline(t.map(x=>x.quality))}
<table><thead><tr><th>date</th><th>run</th><th>coverage</th><th>quality</th><th>Elo</th><th>spend</th><th>kind</th></tr></thead><tbody>
${t.map(x=>`<tr><td>${esc(x.date)}</td><td><code>${esc(x.runId)}</code></td><td>${pct(x.coverage)}</td><td>${num(x.quality)}</td><td>${num(x.aggregateElo,1)}</td><td>$${num(x.spentUsd,2)}</td><td>${x.diagnostic?'diagnostic':'baseline-eligible'}</td></tr>`).join('\n')}</tbody></table>
</body></html>
`;
}
