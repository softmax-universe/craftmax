#!/usr/bin/env node
import {spawn} from 'node:child_process';
import {readFileSync, existsSync, mkdirSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir, homedir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sections, SUITES} from './suites.mjs';
import {redact} from './trace.mjs';
import {writeReports} from './reports.mjs';
import {capabilityEvidence} from './capability-levels.mjs';
import {childEnvironment} from './environment.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const version=JSON.parse(readFileSync(join(here,'version.json'))).version;
const expand=p=>p.replace(/^~(?=\/)/,homedir());
let active;
for(const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>{if(active) kill(active);process.exit(signal==='SIGINT'?130:143);});
function kill(child) {try {process.kill(-child.pid,'SIGKILL');} catch {child.kill('SIGKILL');}}
function child(args, env, timeout=600000) {
  return new Promise(resolve=>{
    env={...env}; delete env.NODE_TEST_CONTEXT;
    const c=spawn(process.execPath,args,{env,detached:process.platform!=='win32',stdio:['ignore','pipe','pipe']});active=c;
    let stdout='',stderr='',problem='';
    const timer=setTimeout(()=>{problem='suite exceeded wall-clock limit';kill(c);},timeout);
    for(const [stream,key] of [[c.stdout,'out'],[c.stderr,'err']]) stream.on('data',data=>{
      if(key==='out') stdout+=data; else stderr+=data;
      if(stdout.length+stderr.length>16*1024*1024) {problem='suite exceeded output limit';kill(c);}
    });
    c.on('error',e=>{problem=e.message;});
    c.on('close',(code,signal)=>{clearTimeout(timer);active=null;resolve({code:code ?? 1,stdout,stderr,problem:problem || (signal ? `terminated by ${signal}` : '')});});
  });
}
async function main() {
  const args=process.argv.slice(2), selected=[];
  let list=false,config,transport='ws',out;
  for(let i=0;i<args.length;i++) {
    const a=args[i];
    if(a==='--list') list=true;
    else if(['--suite','--config','--transport','--out'].includes(a)) {
      const v=args[++i];if(!v || v.startsWith('--')) throw new Error(`missing value for ${a}`);
      if(a==='--suite') selected.push(v);else if(a==='--config') config=resolve(v);else if(a==='--transport') transport=v;else out=resolve(v);
    } else throw new Error(`unknown argument ${a}`);
  }
  if(transport!=='ws') throw new Error('only --transport ws is implemented; unsupported transports never silently fall back');
  for(const s of selected) if(!SUITES.includes(s)) throw new Error(`unknown suite ${s}`);
  const want=selected.length?[...new Set(selected)]:SUITES;
  for(const s of want) if(!existsSync(join(here,'../conformance',`${s}.test.mjs`))) throw new Error(`required suite ${s} is missing`);
  if(list) {
    // Discover actual registrations, including generated cases, without invoking any callback.
    for(const s of want) {
      const env={...process.env,CRAFTMAX_CONFIG:join(here,'config.sample.json'),ADAPTER_TOKEN:'inventory-only',CRAFTMAX_KIT_TRACE:''};
      const r=await child(['--no-warnings','--experimental-loader',join(here,'discover-loader.mjs'),join(here,'../conformance',`${s}.test.mjs`)],env,30000);
      if(r.code!==0) throw new Error(`inventory import failed for ${s}`);
      const checks=r.stdout.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
      if(!checks.length || checks.some(c=>typeof c.check!=='string')) throw new Error(`empty or invalid inventory for ${s}`);
      for(const c of checks) console.log(JSON.stringify({suite:s,check:c.check,section:sections[s]}));
    }
    return;
  }
  if(!config) throw new Error('--config is required (use a disposable test server only)');
  let cfg;
  try {cfg=JSON.parse(readFileSync(config,'utf8'));} catch(e) {throw new Error(e.code ?? 'invalid JSON configuration file');}
  const secrets=[process.env.ADAPTER_TOKEN,process.env.RCON_PASSWORD];
  for(const p of [process.env.ADAPTER_TOKEN===undefined ? process.env.ADAPTER_TOKEN_FILE ?? cfg.token_file : null, process.env.RCON_PASSWORD===undefined ? cfg.rcon?.password_file : null]) if(p) secrets.push(readFileSync(expand(p),'utf8').trim());
  const testEnv=childEnvironment(cfg);
  if(new URL(testEnv.CRAFTMAX_PROXY_URL).protocol!=='ws:') throw new Error('config URL must use the selected ws transport');
  out=out ?? resolve(`kit-report-${Date.now()}`);
  const reportOptions={publicOutput:process.env.CRAFTMAX_KIT_PUBLIC_REPORTS==='1'};
  mkdirSync(out,{recursive:false,mode:reportOptions.publicOutput?0o755:0o700});
  const temp=mkdtempSync(join(tmpdir(),'kit-evidence-'));
  const report={version,status:'pass',suites:[]};
  try {
    for(const s of SUITES) {
      const suite={name:s,section:sections[s],status:'skipped',reason:'not selected',checks:[]};report.suites.push(suite);
      if(!want.includes(s)) continue;
      delete suite.reason;
      const trace=join(temp,`${s}.jsonl`);
      const r=await child(['--test','--test-concurrency=1','--test-reporter',join(here,'reporter.mjs'),join(here,'../conformance',`${s}.test.mjs`)],{...testEnv,CRAFTMAX_CONFIG:config,CRAFTMAX_KIT_TRACE:trace});
      const clean=text=>redact(text,secrets.filter(Boolean));
      suite.diagnostics=clean(r.stderr+'\n'+r.problem);
      let events=[];
      try {events=redact(r.stdout.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line)),secrets.filter(Boolean));}
      catch {suite.diagnostics+='\nInvalid test event stream';}
      suite.diagnostics+='\n'+events.filter(e=>['test:stdout','test:stderr','test:diagnostic'].includes(e.type)).map(e=>e.data.message).join('\n');
      for(const e of events.filter(e=>['test:pass','test:fail'].includes(e.type) && e.data.nesting===0)) {
        suite.checks.push({name:e.data.name,status:e.data.skip || e.data.todo?'skipped':e.type==='test:pass'?'pass':'fail',reason:e.data.skip || e.data.todo,error:e.data.details?.error});
      }
      if(!suite.checks.length || (r.code!==0 && !suite.checks.some(c=>c.status==='fail'))) suite.checks.push({name:'suite execution',status:'fail',error:suite.diagnostics || 'runner did not complete'});
      suite.status=suite.checks.some(c=>c.status==='fail')?'fail':suite.checks.every(c=>c.status==='skipped')?'skipped':'pass';
      const wire=existsSync(trace)?clean(readFileSync(trace,'utf8')):'';
      suite.capabilityEvidence=capabilityEvidence(wire);
      if(suite.status==='fail') {report.status='fail';suite.wire=wire;}
      console.log(`${s}: ${suite.status}; ${suite.checks.filter(c=>c.status==='pass').length} passed, ${suite.checks.filter(c=>c.status==='fail').length} failed, ${suite.checks.filter(c=>c.status==='skipped').length} skipped`);
      // Keep completed suite evidence even if a later suite or job is terminated.
      writeReports(out,{...report,status:'incomplete'},reportOptions);
    }
    if(report.status!=='fail' && report.suites.filter(s=>want.includes(s.name)).some(s=>s.checks.some(c=>c.status==='skipped') || s.status==='skipped')) report.status='incomplete';
    writeReports(out,report,reportOptions);
    console.log(`Reports: ${out}`);
    process.exitCode=report.status==='pass'?0:1;
  } finally {rmSync(temp,{recursive:true,force:true});}
}
main().catch(e=>{console.error(`kit: ${e.code ?? e.message}`);process.exitCode=2;});
