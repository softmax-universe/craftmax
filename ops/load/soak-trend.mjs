// Offline point-sample audit only: never grants launch or physical soak clearance.
import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const MAX_BYTES=16*1024*1024, MAX_SAMPLES=100000;
const MAX_TIME=366*24*3600000;
export const METRICS=['rss','heapUsed','openFds','logBytes'];
const validNumber=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER;
function invalid(){throw Error('Invalid trend input or thresholds');}

export function validateOptions(options) {
  if(!options||typeof options!=='object')invalid();
  const {warmupMs,minDurationMs,maxGapMs,minCoverage,maxSlopes}=options;
  if(!validNumber(warmupMs)||warmupMs>MAX_TIME||!validNumber(minDurationMs)||
    minDurationMs<=0||minDurationMs>MAX_TIME||!validNumber(maxGapMs)||maxGapMs<=0||
    maxGapMs>MAX_TIME||!validNumber(minCoverage)||minCoverage<=0||minCoverage>1)invalid();
  if(!maxSlopes||!METRICS.every(k=>Object.hasOwn(maxSlopes,k)&&validNumber(maxSlopes[k])))invalid();
  return {warmupMs,minDurationMs,maxGapMs,minCoverage,
    maxSlopes:Object.fromEntries(METRICS.map(k=>[k,maxSlopes[k]]))};
}

export function parseCapture(text) {
  if(typeof text!=='string'||Buffer.byteLength(text)>MAX_BYTES)invalid();
  try {return JSON.parse(text);}catch {invalid();}
}

// Fit ordinary least squares on actual timestamps, not sample indices.
function slope(points,key) {
  const origin=points[0].elapsedMs, baseline=points[0][key];
  const xs=points.map(p=>(p.elapsedMs-origin)/3600000), ys=points.map(p=>p[key]-baseline);
  const meanX=xs.reduce((a,b)=>a+b,0)/xs.length,meanY=ys.reduce((a,b)=>a+b,0)/ys.length;
  let numerator=0,denominator=0;
  for(let i=0;i<xs.length;i++){
    numerator+=(xs[i]-meanX)*(ys[i]-meanY);denominator+=(xs[i]-meanX)**2;
  }
  const result=numerator/denominator;
  return Number.isFinite(result)?result:null;
}

export function analyzeCapture(capture,options) {
  const config=validateOptions(options);
  if(!capture||typeof capture!=='object'||Array.isArray(capture)||
    !Array.isArray(capture.samples)||capture.samples.length>MAX_SAMPLES||
    (Object.hasOwn(capture,'truncated')&&typeof capture.truncated!=='boolean'))invalid();
  const samples=capture.samples;
  let previous=-1;
  for(const s of samples){
    if(!s||typeof s!=='object'||Array.isArray(s)||!validNumber(s.elapsedMs)||
      s.elapsedMs>MAX_TIME||s.elapsedMs<=previous)invalid();
    previous=s.elapsedMs;
    for(const key of METRICS){
      if(s[key]!==undefined&&s[key]!==null&&(!validNumber(s[key])||
        (key==='openFds'&&!Number.isSafeInteger(s[key]))))invalid();
    }
  }
  const first=samples[0]?.elapsedMs??null,last=samples.at(-1)?.elapsedMs??null;
  const cutoff=first===null?null:first+config.warmupMs;
  const points=cutoff===null?[]:samples.filter(s=>s.elapsedMs>=cutoff);
  const durationMs=last===null?0:Math.max(0,last-cutoff);
  const globalUnknowns=[];
  if(capture.truncated===true)globalUnknowns.push('capture-declared-truncated');
  if(capture.status!==undefined&&capture.status!=='passed-fixture-only')globalUnknowns.push('capture-status-not-successful-fixture');
  if(points.length<2)globalUnknowns.push('fewer-than-two-post-warmup-samples');
  if(durationMs<config.minDurationMs)globalUnknowns.push('post-warmup-duration-below-caller-minimum');
  const metrics={};
  for(const key of METRICS){
    const present=points.filter(s=>s[key]!==undefined&&s[key]!==null);
    let coveredMs=0,maxObservedGapMs=0;
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],gap=b.elapsedMs-a.elapsedMs;
      maxObservedGapMs=Math.max(maxObservedGapMs,gap);
      if(gap<=config.maxGapMs&&a[key]!=null&&b[key]!=null)coveredMs+=gap;
    }
    const coverage=durationMs>0?coveredMs/durationMs:0;
    const unknowns=[...globalUnknowns];
    if(present.length<2)unknowns.push('fewer-than-two-metric-samples');
    if(present.length!==points.length)unknowns.push('missing-metric-samples');
    if(coverage<config.minCoverage)unknowns.push('coverage-below-caller-minimum');
    // Cumulative bytes must not silently hide rotation/reset as negative growth.
    if(key==='logBytes'&&present.some((s,i)=>i>0&&s[key]<present[i-1][key]))unknowns.push('log-counter-decreased');
    const slopePerHour=present.length>=2?slope(present,key):null;
    if(slopePerHour===null)unknowns.push('slope-unavailable');
    // Relative-only roundoff allowance: exact limits should not fail by a few
    // floating-point ulps. No absolute floor that could hide tiny real growth.
    const limit=config.maxSlopes[key];
    const roundoff=8*Number.EPSILON*Math.max(Math.abs(slopePerHour??0),limit);
    const exceeds=slopePerHour!==null&&slopePerHour-limit>roundoff;
    metrics[key]={unit:key==='openFds'?'descriptors/hour':'bytes/hour',sampleCount:present.length,
      missingCount:points.length-present.length,durationMs:present.length<2?0:present.at(-1).elapsedMs-present[0].elapsedMs,
      coveredMs,coverage,maxObservedGapMs,slopePerHour,maxSlopePerHour:config.maxSlopes[key],
      status:exceeds?'exceeds-threshold':unknowns.length?'unknown':'within-threshold',unknowns};
  }
  const statuses=Object.values(metrics).map(m=>m.status);
  const status=statuses.includes('exceeds-threshold')?'exceeds-threshold':statuses.includes('unknown')?'unknown':'within-thresholds';
  return {version:1,scope:'offline point-sample trend audit; caller thresholds are not approved launch gates',
    status,exitCode:status==='exceeds-threshold'?1:status==='unknown'?3:0,config,
    sampleCount:samples.length,excludedWarmupCount:samples.length-points.length,
    captureDurationMs:first===null?0:last-first,postWarmupDurationMs:durationMs,
    postWarmupFirstMs:points[0]?.elapsedMs??null,postWarmupLastMs:points.at(-1)?.elapsedMs??null,
    metrics,acceptance:{'T-SOAK-24h':'not-qualified',physicalExecution:'not-verified',
      continuous24hObserved:durationMs>=24*3600000?'timestamps-span-only-not-continuity-proof':'not-observed'},
    unknowns:['capture-provenance-not-verified','between-sample-peaks-unknown','helper-loss-not-measured','physical-work-not-verified']};
}

export async function readCapture(path) {
  // Open once, refuse pipes/devices, and bound the read even if the file grows.
  const handle=await open(path,constants.O_RDONLY|constants.O_NONBLOCK);
  try {
    const stat=await handle.stat();
    if(!stat.isFile()||stat.size>MAX_BYTES)invalid();
    const buffer=Buffer.alloc(MAX_BYTES+1);
    let count=0;
    while(count<buffer.length){
      const {bytesRead}=await handle.read(buffer,count,buffer.length-count,null);
      if(!bytesRead)break;
      count+=bytesRead;
    }
    if(count>MAX_BYTES)invalid();
    return parseCapture(new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,count)));
  } finally {await handle.close();}
}

export function parseArgs(args) {
  const names={'--input':'input','--warmup-ms':'warmupMs','--min-duration-ms':'minDurationMs',
    '--max-gap-ms':'maxGapMs','--min-coverage':'minCoverage','--max-rss-per-hour':'rss',
    '--max-heap-per-hour':'heapUsed','--max-fds-per-hour':'openFds','--max-log-bytes-per-hour':'logBytes'};
  const values={};
  for(let i=0;i<args.length;i+=2){
    const key=names[args[i]],raw=args[i+1];
    if(!Object.hasOwn(names,args[i])||Object.hasOwn(values,key)||!raw)invalid();
    if(key!=='input'&&!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw))invalid();
    values[key]=key==='input'?raw:Number(raw);
  }
  if(!values.input)invalid();
  return {input:values.input,options:validateOptions({...values,maxSlopes:Object.fromEntries(METRICS.map(k=>[k,values[k]]))})};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try {
    const {input,options}=parseArgs(process.argv.slice(2));
    const report=analyzeCapture(await readCapture(input),options);
    console.log(JSON.stringify(report,null,2));process.exitCode=report.exitCode;
  } catch {
    // Do not reflect paths, raw payloads, credentials or parser/OS exception text.
    console.error('Invalid trend input/arguments or unreadable file. See ops/load/soak-trend.README.md.');
    process.exitCode=2;
  }
}
