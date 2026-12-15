// Reporting only: wire claims are not independent world observations.
import {validateMessage, opNames} from '../src/schema.mjs';
const knownOps=new Set(opNames());
const levels=['available','connected','acting','completed','reliable'];

// Keep attributable, sanitized facts, not another copy of chat/world transcripts.
export function capabilityEvidence(text) {
  const evidence=[], sessions=new Map();
  let incomplete=false;
  for(const [index,line] of text.split('\n').entries()) {
    if(!line.trim()) continue;
    let r; try {r=JSON.parse(line);} catch {incomplete=true;continue;}
    if(!r || typeof r!=='object' || Array.isArray(r)) {incomplete=true;continue;}
    if(r.message?.type==='trace_overflow') incomplete=true;
    const {connection,pid,direction,message:m}=r;
    if(typeof connection!=='string' || !Number.isInteger(pid)) continue;
    const key=JSON.stringify([pid,connection]);
    let s=sessions.get(key);
    if(!s) {s={hello:null,connected:false,bodies:new Map(),requests:new Map(),epoch:0};sessions.set(key,s);}
    const add=fact=>evidence.push({source:`wire:${index+1}`,connection:key,epoch:s.epoch,...fact});
    if(direction==='out' && m?.method==='hello') {
      s.epoch++;s.hello=m.id;s.connected=false;s.bodies.clear();s.requests.clear();continue;
    }
    if(direction==='in' && m?.id===s.hello && validateMessage('to_runtime',m).ok && !m.error && m.result?.version) {
      s.connected=true;continue;
    }
    if(direction==='transport' && m?.closed) {s.connected=false;s.bodies.clear();s.requests.clear();continue;}
    if(direction==='in' && m?.method==='body.appeared' && validateMessage('to_runtime',m).ok) {
      const {body,data}=m.params;
      s.epoch++;
      for(const [id,req] of s.requests) if(req.request.body===body) s.requests.delete(id);
      s.bodies.set(body,{ops:new Set(data.capabilities.ops),epoch:s.epoch});
      for(const op of data.capabilities.ops) add({kind:'advertised',body,op,connected:s.connected});
      continue;
    }
    if(direction==='in' && m?.method==='body.gone' && validateMessage('to_runtime',m).ok) {
      s.bodies.delete(m.params?.body);
      for(const [id,req] of s.requests) if(req.request.body===m.params?.body) s.requests.delete(id);
      continue;
    }
    if(direction==='out' && knownOps.has(m?.method) && validateMessage('to_adapter',m).ok) {
      const request={op:m.method,body:m.params.body,id:m.id,epoch:s.bodies.get(m.params.body)?.epoch};
      const previous=s.requests.get(m.id);
      if(previous) {
        // A cached/reused ID is never a repeat trial, even with identical args.
        if(previous.serialized!==JSON.stringify(m)) {previous.conflict=true;add({...previous.request,kind:'conflict'});}
        continue;
      }
      const active=s.connected && s.bodies.get(request.body)?.ops.has(request.op)===true;
      s.requests.set(m.id,{request,serialized:JSON.stringify(m),active});
      if(active) add({...request,kind:'dispatch'});
      continue;
    }
    if(direction==='in' && m?.method==='mc.state' && validateMessage('to_runtime',m).ok) {
      const running=s.requests.get(m.params.data.task);
      if(running?.active && running.request.body===m.params.body) add({...running.request,kind:'executing'});
    }
    const req=s.requests.get(m?.id);
    if(!req || !req.active) continue;
    if(direction==='in' && ('result' in m || 'error' in m)) {
      const signature=JSON.stringify(m);
      if(req.response && req.response!==signature) {req.conflict=true;add({...req.request,kind:'conflict'});}
      req.response=signature;
      req.done=validateMessage('to_runtime',m,{op:req.request.op}).ok && m.result?.status==='done';
      add({...req.request,kind:'receipt',status:m.result?.status ?? 'error',valid:validateMessage('to_runtime',m,{op:req.request.op}).ok});
    }
    if(direction==='observation' && !req.conflict && req.done && s.connected && s.bodies.has(req.request.body) &&
      m.op===req.request.op && m.body===req.request.body && typeof m.check==='string' &&
      Array.isArray(m.views) && m.views.includes('server') && m.views.includes('owner')) {
      add({...req.request,kind:'observed_effect',check:m.check,views:['server','owner']});
    }
  }
  return incomplete ? evidence.filter(e=>e.kind!=='observed_effect') : evidence;
}

export function capabilityLevels(suites) {
  const rows=new Map();
  for(const suite of suites) {
    const facts=suite.capabilityEvidence ?? [];
    for(const fact of facts) {
      if(!knownOps.has(fact.op)) continue;
      const key=JSON.stringify([fact.connection,fact.body,fact.epoch,fact.op]);
      let row=rows.get(key);
      if(!row) {row={connection:fact.connection,body:fact.body,epoch:fact.epoch,op:fact.op,evidence:[]};rows.set(key,row);}
      row.evidence.push({...fact,suite:suite.name});
    }
  }
  return [...rows.values()].map(row=>{
    const e=row.evidence;
    const available=e.some(f=>f.kind==='advertised');
    const connected=e.some(f=>f.kind==='advertised' && f.connected===true);
    const conflicts=new Set(e.filter(f=>f.kind==='conflict').map(f=>f.id));
    const acting=connected && e.some(f=>!conflicts.has(f.id) && (f.kind==='executing' || (f.kind==='receipt' && f.valid && f.status==='done')));
    const observed=e.filter(f=>f.kind==='observed_effect' && !conflicts.has(f.id) &&
      suites.some(s=>s.name===f.suite && s.status==='pass' && s.checks.some(c=>c.name===f.check && c.status==='pass')));
    // Suite attribution is not a trial: copying one observed request into
    // another suite cannot establish repeat completion in this connection.
    const trials=new Set(observed.map(f=>f.id));
    const completed=acting && trials.size>0;
    // Bounded repeat evidence, not a production reliability/SLA claim. Refusals
    // and missing/failed/skipped selected checks cannot become a repeat pass.
    const clean=e.every(f=>f.kind!=='conflict' && (f.kind!=='receipt' || (f.valid && f.status==='done')));
    const reliable=completed && trials.size>=2 && clean && e.every(f=>suites.some(s=>s.name===f.suite && s.status==='pass' && s.checks.every(c=>c.status==='pass'))) && e.filter(f=>f.kind==='dispatch').every(f=>
      observed.some(o=>o.suite===f.suite && o.id===f.id));
    const reached={available,connected,acting,completed,reliable};
    return {...row,levels:reached,level:levels.filter(l=>reached[l]).at(-1) ?? null,completedTrials:trials.size,
      reason:conflicts.size?'conflicting evidence':!completed?'no attributable passed independent observation':!reliable?'repeat evidence missing or incomplete':'repeated observed completion (this report scope only)'};
  }).sort((a,b)=>a.op.localeCompare(b.op)||a.connection.localeCompare(b.connection)||a.body.localeCompare(b.body));
}
