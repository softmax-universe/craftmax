import {openSync,readSync,closeSync,fstatSync,constants,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {digest} from './scan.mjs';
import {compareRuns} from './scoring.mjs';
import {policy} from './judge-policy.mjs';

export const LIMITS=Object.freeze({json:8*1024*1024,samples:256,assets:512,
  png:4*1024*1024,totalAssets:24*1024*1024,output:40*1024*1024,nodes:100000,depth:48,string:16384});
const fail=message=>{throw new TypeError(message);};
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const hash=b=>`sha256:${createHash('sha256').update(b).digest('hex')}`;
const isDigest=v=>typeof v==='string'&&/^sha256:[a-f0-9]{64}$/.test(v);
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const value=v=>v===null||v===undefined?'unknown':esc(v);
function boundedTree(v,depth=0,state={nodes:0}) {
  if(++state.nodes>LIMITS.nodes||depth>LIMITS.depth)fail('input structure exceeds limit');
  if(typeof v==='string'&&v.length>LIMITS.string)fail('input string exceeds limit');
  if(typeof v==='number'&&!Number.isFinite(v))fail('non-finite input');
  if(v!==null&&typeof v==='object') {
    if(!Array.isArray(v)&&Object.getPrototypeOf(v)!==Object.prototype)fail('input must be plain JSON');
    for(const [k,x] of Object.entries(v)) {
      if(['__proto__','constructor','prototype'].includes(k))fail('unsafe input key');
      boundedTree(k,depth+1,state);boundedTree(x,depth+1,state);
    }
  } else if(!['string','number','boolean'].includes(typeof v)&&v!==null)fail('input must be JSON');
}
function localPath(path) {
  if(typeof path!=='string'||!path||path.length>4096||path.includes('\0')
    ||/^[a-z][a-z0-9+.-]*:/i.test(path)||/^[\\/]{2}/.test(path))fail('explicit local path required; URLs refused');
  return path;
}
function readBounded(path,cap) {
  path=localPath(path);
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const stat=fstatSync(fd);
    if(!stat.isFile()||stat.size>cap)fail('input file exceeds limit or is not regular');
    const bytes=Buffer.alloc(Math.min(stat.size+1,cap+1));let n=0,count;
    while(n<bytes.length&&(count=readSync(fd,bytes,n,bytes.length-n,null))>0)n+=count;
    if(n>cap||n!==stat.size)fail('input changed or exceeds limit');
    return bytes.subarray(0,n);
  } finally {closeSync(fd);}
}
export function readReportJSON(path) {
  const data=JSON.parse(readBounded(path,LIMITS.json).toString('utf8'));
  boundedTree(data);return data;
}
function validateEnvelope(input) {
  if(!object(input)||!object(input.report))fail('expected persisted {report, results?}');
  const r=input.report,{contentDigest,...content}=r;
  if(!isDigest(contentDigest)||digest(content)!==contentDigest)fail('report content digest mismatch');
  if(typeof r.runId!=='string'||!r.runId||typeof r.cohort!=='string'||!r.cohort
    ||!isDigest(r.inventoryDigest)||!Array.isArray(r.samples)||!r.samples.length||r.samples.length>LIMITS.samples)fail('invalid report inventory');
  const c=r.counts;
  if(!object(c)||['scheduled','graded','passed','failed','errored','ungraded','missing'].some(k=>!Number.isSafeInteger(c[k])||c[k]<0)
    ||c.scheduled!==r.samples.length||c.graded!==c.passed+c.failed||c.scheduled!==c.graded+c.errored+c.ungraded+c.missing
    ||r.coverage!==c.graded/c.scheduled)fail('invalid counts/coverage');
  if(['valid','complete','baselineEligible','diagnostic'].some(k=>typeof r[k]!=='boolean')
    ||(r.complete&&c.graded!==c.scheduled)||((!r.valid||!r.complete)&&(!r.diagnostic||r.baselineEligible||r.quality!==null||r.aggregateElo!==null))
    ||(r.diagnostic&&r.baselineEligible))fail('invalid diagnostic status');
  for(const k of ['quality','aggregateElo','passRate'])if(r[k]!==null&&!Number.isFinite(r[k]))fail('invalid score');
  if(!object(r.cases))fail('invalid cases');
  const slots=new Map();
  for(const s of r.samples) {
    if(!object(s)||typeof s.id!=='string'||!s.id||typeof s.caseId!=='string'||!s.caseId||slots.has(s.id)
      ||(s.imageDigest!==null&&!isDigest(s.imageDigest)))fail('invalid sample/image binding');
    slots.set(s.id,s);
  }
  // Details are optional persisted diagnostics, never a new source of scores.
  const details=new Map();
  if(input.results!==undefined&&!Array.isArray(input.results))fail('invalid results');
  for(const row of input.results??[]) {
    const s=slots.get(row?.id);
    if(!s||details.has(row.id)||(row.cohort!==undefined&&row.cohort!==r.cohort)||!['graded','ungraded','errored'].includes(row.status)
      ||(row.caseId!==undefined&&row.caseId!==s.caseId)
      ||(row.imageDigest!==undefined&&row.imageDigest!==s.imageDigest)
      ||(row.capture?.imageDigest!==undefined&&row.capture.imageDigest!==s.imageDigest))fail('result/sample binding mismatch');
    const caseSummary=r.cases[s.caseId];
    if((caseSummary?.quality!==null&&caseSummary?.quality!==undefined&&row.status!=='graded')
      ||(caseSummary?.passed===true&&(row.status!=='graded'||row.passed!==true)))fail('detail status contradicts case summary');
    for(const judge of row.judges??[])for(const layer of ['recognition','rubric']) {
      const reply=judge[layer];
      if(reply?.status==='graded'&&(!reply.binding||reply.binding.modelId!==judge.modelId
        ||digest(reply.binding.imageDigests)!==digest([s.imageDigest])))fail('judge image binding mismatch');
    }
    details.set(row.id,row);
  }
  const detailedCounts={graded:0,errored:0,ungraded:0};
  for(const row of details.values())detailedCounts[row.status]++;
  if(Object.entries(detailedCounts).some(([k,n])=>n>c[k]))fail('detail counts contradict report');
  return {report:r,slots,details};
}
function png(bytes) {
  if(bytes.length<45||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    ||bytes.readUInt32BE(8)!==13||bytes.toString('ascii',12,16)!=='IHDR'
    ||!bytes.readUInt32BE(16)||!bytes.readUInt32BE(20)||bytes.readUInt32BE(16)>4096||bytes.readUInt32BE(20)>4096
    ||bytes.toString('ascii',bytes.length-8,bytes.length-4)!=='IEND'||bytes.readUInt32BE(bytes.length-12)!==0)fail('invalid or oversized PNG');
  let offset=8,idat=false;
  while(offset<bytes.length) {
    if(offset+12>bytes.length)fail('truncated PNG');
    const length=bytes.readUInt32BE(offset),end=offset+12+length;
    if(end>bytes.length)fail('truncated PNG chunk');
    let crc=0xffffffff;
    for(const b of bytes.subarray(offset+4,end-4)) {
      crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
    }
    if(((crc^0xffffffff)>>>0)!==bytes.readUInt32BE(end-4))fail('PNG CRC mismatch');
    const type=bytes.toString('ascii',offset+4,offset+8);
    if(type==='IDAT')idat=true;
    if(type==='IEND'&&end!==bytes.length)fail('PNG trailing content');
    offset=end;
  }
  if(!idat)fail('PNG missing image data');
}
function detailHTML(row) {
  if(!row)return '<p>Hard checks, honesty and rubric reasons: unknown (details not persisted).</p>';
  const hard=row.hard;
  let html=`<p>Status: ${value(row.status)}; visual: ${value(row.visualStatus)}; reason: ${value(row.reason??row.failureReason)}</p>`;
  html+=`<p>Hard checks: ${value(hard?.pass)}; honesty failure: ${value(hard?.honestyFailure)}</p>`;
  if(hard||row.checks)html+=`<pre>${esc(JSON.stringify(hard??row.checks,null,2))}</pre>`;
  let reasons=0;
  for(const judge of row.judges??[]) {
    html+=`<h4>Judge ${value(judge.modelId)}</h4>`;
    for(const [dimension,score] of Object.entries(judge.rubric?.status==='graded'?judge.rubric.scores??{}:{})) {
      html+=`<p>${esc(dimension)}: ${value(score.score)} — ${value(score.reason)}</p>`;reasons++;
    }
  }
  if(!reasons)html+='<p>Rubric reasons: unknown (not persisted).</p>';
  return html;
}
/** Read-only, offline projection. No score recomputation, model calls or promotion. */
export function renderReport({candidate,baseline=null,assets=[]}) {
  const all={candidate,baseline,assets};boundedTree(all);
  if(Buffer.byteLength(JSON.stringify(all))>LIMITS.json)fail('input exceeds JSON limit');
  const current=validateEnvelope(candidate),previous=baseline===null?null:validateEnvelope(baseline);
  if(previous&&previous.report.runId===current.report.runId)fail('comparison run IDs must differ');
  if(!Array.isArray(assets)||assets.length>LIMITS.assets)fail('asset count exceeds limit');
  const runs=new Map([current,previous].filter(Boolean).map(r=>[r.report.runId,r]));
  const images=new Map();let total=0;
  for(const a of assets) {
    const run=runs.get(a?.runId),slot=run?.slots.get(a?.sampleId),key=JSON.stringify([a?.runId,a?.sampleId]);
    if(!slot||!isDigest(slot.imageDigest)||images.has(key))fail('invalid/duplicate asset binding');
    const bytes=readBounded(a.path,LIMITS.png);total+=bytes.length;
    if(total>LIMITS.totalAssets)fail('total assets exceed limit');
    if(hash(bytes)!==slot.imageDigest)fail('asset image digest mismatch');
    png(bytes);images.set(key,`data:image/png;base64,${bytes.toString('base64')}`);
  }
  const comparison=previous?compareRuns(current.report,previous.report):{comparable:false,regression:null};
  let html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
    +'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'
    +'<title>Build-quality offline report</title><style>body{font:16px system-ui;max-width:1100px;margin:2rem auto;padding:1rem}img{max-width:100%}article{border:1px solid #888;padding:1rem;margin:1rem 0}pre{white-space:pre-wrap;overflow-wrap:anywhere}p,h2,h3,h4{overflow-wrap:anywhere}</style><body>'
    +'<h1>Build-quality offline report</h1><p>Persisted evidence only. This rendering is not physical, nightly, live-model or promotion evidence. Unknown values remain unknown.</p>';
  html+=`<h2>Comparison</h2><p>Comparable: ${comparison.comparable}; regression: ${value(comparison.regression)}; Elo drop: ${value(comparison.drop)}; frozen alert threshold: &gt; ${policy.regression.aggregateEloDrop}</p>`;
  if(!comparison.comparable)html+='<p>No comparable complete, valid cohort/opponent/inventory evidence. No regression or improvement claim.</p>';
  for(const run of runs.values()) {
    const r=run.report;
    html+=`<section><h2>Run ${esc(r.runId)}</h2><p>Cohort: ${esc(r.cohort)}</p><p>Content digest: ${esc(r.contentDigest)}</p>`;
    html+=`<p>Calibration valid: ${r.valid}; complete: ${r.complete}; diagnostic: ${r.diagnostic}; baseline eligible (persisted): ${r.baselineEligible}</p>`;
    html+=`<p>${Object.entries(r.counts).map(([k,v])=>`${esc(k)}: ${value(v)}`).join('; ')}; coverage: ${r.counts.graded}/${r.counts.scheduled} (${esc(r.coverage*100)}%)</p>`;
    html+=`<p>Quality: ${value(r.quality)}; aggregate Elo: ${value(r.aggregateElo)}; pass rate: ${value(r.passRate)}</p>`;
    for(const s of r.samples) {
      const image=images.get(JSON.stringify([r.runId,s.id]));
      html+=`<article><h3>${esc(s.caseId)} / ${esc(s.id)}</h3><p>Image digest: ${value(s.imageDigest)}</p>`;
      html+=image?`<img alt="Persisted eight-view contact sheet" src="${image}">`:'<p>Contact sheet unavailable (no explicit local asset supplied).</p>';
      html+=`<p>Case quality: ${value(r.cases[s.caseId]?.quality)}; case Elo: ${value(r.cases[s.caseId]?.elo)}</p>`;
      html+=detailHTML(run.details.get(s.id))+'</article>';
      if(Buffer.byteLength(html)>LIMITS.output)fail('output exceeds limit');
    }
    html+='</section>';
  }
  html+='</body></html>';
  if(Buffer.byteLength(html)>LIMITS.output)fail('output exceeds limit');
  return html;
}
export function reportCLI(argv) {
  const options={};
  for(let i=0;i<argv.length;i+=2) {
    const k=argv[i];
    if(!['--input','--baseline','--assets','--out'].includes(k)||options[k]!==undefined||!argv[i+1]||argv[i+1].startsWith('--'))fail('usage: report.mjs --input run.json [--baseline run.json] [--assets assets.json] --out report.html');
    options[k]=localPath(argv[i+1]);
  }
  if(!options['--input']||!options['--out'])fail('--input and --out required');
  const html=renderReport({candidate:readReportJSON(options['--input']),
    baseline:options['--baseline']?readReportJSON(options['--baseline']):null,
    assets:options['--assets']?readReportJSON(options['--assets']):[]});
  // Exclusive creation: no overwrite, including symlinks or an input path.
  writeFileSync(options['--out'],html,{flag:'wx',mode:0o600});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {reportCLI(process.argv.slice(2));}catch(error){console.error(`build-quality report: ${error.message}`);process.exitCode=1;}
}
