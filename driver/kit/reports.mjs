import {writeFileSync,renameSync} from 'node:fs';
import {join} from 'node:path';
import {capabilityLevels} from './capability-levels.mjs';
export const escape = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c])).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'');
export function writeReports(out, report, {publicOutput=false}={}) {
  // Publish each sanitized checkpoint atomically. The isolated CI harness opts
  // into host-readable output; ordinary operator reports remain private.
  const publish=(name,text)=>{
    const temp=join(out,name+'.tmp');
    writeFileSync(temp,text,{mode:publicOutput?0o644:0o600});
    renameSync(temp,join(out,name));
  };
  report={...report,capabilities:capabilityLevels(report.suites)};
  const suites=report.suites;
  const xml=suites.map(s=>{
    const cases=s.checks.length ? s.checks : [{name:s.name,status:'skipped',reason:s.reason}];
    return `<testsuite name="${escape(s.name)}" tests="${cases.length}" failures="${cases.filter(c=>c.status==='fail').length}" skipped="${cases.filter(c=>c.status==='skipped').length}">${cases.map(c=>`<testcase classname="${escape(s.name)}" name="${escape(c.name)}">${c.status==='fail'?`<failure message="check failed">${escape(JSON.stringify(c.error))}</failure><system-out>${escape(s.wire ?? '')}</system-out>`:c.status==='skipped'?`<skipped message="${escape(c.reason ?? 'not selected')}"/>`:''}</testcase>`).join('')}</testsuite>`;
  }).join('\n');
  publish('junit.xml',`<?xml version="1.0" encoding="UTF-8"?>\n<testsuites>${xml}</testsuites>\n`);
  const rows=suites.map(s=>`<section><h2>${escape(s.name)}: ${escape(s.status)}</h2><p>${escape(s.section)} ${escape(s.reason ?? '')}</p><ul>${s.checks.map(c=>`<li>${escape(c.status)}: ${escape(c.name)}${c.status==='fail'?`<pre>${escape(JSON.stringify(c.error,null,2))}</pre>`:''}</li>`).join('')}</ul>${s.status==='fail'?`<details open><summary>Wire transcript (suite window; up to 4 MiB per process)</summary><pre>${escape(s.wire || 'No wire messages captured; setup or transport failed before a connector message.')}</pre></details><details><summary>Diagnostics</summary><pre>${escape(s.diagnostics)}</pre></details>`:''}</section>`).join('\n');
  const capabilities=`<h2>Capability evidence levels</h2><p>Report-scoped only, not production reliability. Advertisement and receipts do not prove completion; skipped checks never qualify. Unobserved operations remain unknown.</p><table><tr><th>Operation / body / connection</th><th>Level</th><th>Evidence</th></tr>${report.capabilities.map(c=>`<tr><td>${escape(c.op)} / ${escape(c.body)} / ${escape(c.connection)}</td><td>${escape(c.level ?? 'unknown')}</td><td>${escape(c.reason)}<details><summary>Attribution</summary><pre>${escape(JSON.stringify(c.evidence,null,2))}</pre></details></td></tr>`).join('')}</table>`;
  publish('report.html',`<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Adapter conformance report</title><style>body{font:16px system-ui;max-width:1000px;margin:2em auto}pre{white-space:pre-wrap;overflow-wrap:anywhere}section{border-top:1px solid #999}</style><h1>Adapter conformance report</h1><p>Kit ${escape(report.version)}. ${escape(report.status)}. Only selected checks ran; skipped is not passing.</p>${capabilities}${rows}</html>`);
  publish('report.json',JSON.stringify(report,null,2)+'\n');
}
