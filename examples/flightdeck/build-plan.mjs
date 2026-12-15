// Read-only, bounded spatial projection; never grants build or observation authority.
import {readFileSync} from 'node:fs';
import {planOptional,validateCompositeReceipt} from '../../driver/src/optional-acts.mjs';
import {validateParams,validateResult} from '../../driver/src/schema.mjs';

const palette=JSON.parse(readFileSync(new URL('../../minds/core/build-palette.json',import.meta.url),'utf8')).blocks;
const CAP=4096, ACTION_CAP=512, BODY_CAP=32;
const composites=new Set(['mc.fill_area','mc.blueprint','mc.clear_area']);
const primitives=new Set(['mc.place','mc.dig']);
const builds=new Set(['mc.build','mc.build_status']);
const axes=['x','y','z'];
const key=p=>`${p.x},${p.y},${p.z}`;
const air=b=>['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(b);
const resource=b=>typeof b==='string' && b.length<=128 && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(b);
const text=v=>typeof v==='string' && v.length>0 && v.length<=256;
const position=p=>p && axes.every(k=>Number.isSafeInteger(p[k])) && Math.abs(p.x)<=30000000 && Math.abs(p.z)<=30000000 && p.y>=-2048 && p.y<=2047;
const pos=p=>Object.fromEntries(axes.map(k=>[k,p[k]]));
const clone=v=>structuredClone(v);
const terminal=new Set(['done','failed','rejected','stuck','cancelled','timed_out']);
function unwrap(value) {
  for(let i=0;i<8 && value && typeof value==='object';i++) {
    if(value.error)return null;
    if(value.source)return value;
    value=value.result ?? value.value;
  }
  return null;
}
function plan(op,args) {
  if(!validateParams(op,{body:'h_plan',deadline_s:60,args}).ok)return null;
  try{return composites.has(op)?planOptional(op,args):[pos(args)];}catch{return null;}
}
function material(op,args) {return op==='mc.dig'||op==='mc.clear_area'?'minecraft:air':args.block;}
function summary(s) {
  const counts={planned:0,inflight:0,confirmed:0,refused:0}, bill=new Map();
  for(const c of s.cells.values()) {
    counts[c.state]++;
    const m=bill.get(c.block) ?? {block:c.block,rgb:clone(palette[c.block] ?? null),placed:0,total:0,observed:0};
    m.total++;if(c.state==='confirmed') {if(c.outcome==='placed')m.placed++;else m.observed++;}
    bill.set(c.block,m);
  }
  return {body:s.body,owner:s.owner,job_id:s.job,revision:s.revision,parts:clone(s.parts),
    total:s.cells.size,done:counts.confirmed,counts,materials:[...bill.values()].sort((a,b)=>a.block.localeCompare(b.block)),
    truncated:s.truncated,reported_total:s.reportedTotal,next_cursor:s.nextCursor};
}

/**
 * consume accepts sidecar action.start/action.result (also trace.action) envelopes.
 * Bind an owner with {owner:'p_...'} or setParts({body,owner},parts); subsequent
 * explicit foreign owners are rejected. Host must supply authenticated body scope.
 * newDirectTurn starts a fresh projection on a valid, new direct action start.
 * snapshot(body) is a detached full projection; consume/setParts return the latest
 * delta or null for a no-op. delta is a detached latest `voxel.delta` payload:
 * {body,owner,base_revision,revision,reset,upserts,...summary}. Apply reset first,
 * then upsert by x,y,z; all other fields replace metadata. No implicit drain.
 * Local errors do not mutate voxels. Inflight means attempt, not world mutation.
 * Bodies (32), action correlations (512/body), cells and part metadata are bounded.
 */
export function createBuildPlanTracker({owner=null}={}) {
  if(owner!==null && !text(owner))throw Error('Invalid owner');
  const bodies=new Map();let latest=null,confirmedOrder=0;
  function scope(value,create=true) {
    const d=typeof value==='string'?{body:value}:value;
    if(!text(d?.body) || (d.owner!=null && !text(d.owner)) || (owner && d.owner && d.owner!==owner))return null;
    let s=bodies.get(d.body);
    if(s && d.owner && s.owner && s.owner!==d.owner)return null;
    if(!s && create) {
      if(bodies.size===BODY_CAP)return null; // Never evict an active body's custody.
      s={body:d.body,owner:owner ?? d.owner ?? null,job:null,revision:0,epoch:0,requests:new Map(),cells:new Map(),parts:[],actions:new Map(),retired:new Set(),retiredActions:new Set(),direct:new Set(),recover:true,truncated:false,reportedTotal:null,nextCursor:null};
      bodies.set(d.body,s);
    }
    if(s && !s.owner && d.owner)s.owner=d.owner;
    return s;
  }
  function put(s,c,changes) {
    const k=key(c), previous=s.cells.get(k);
    if(!previous && s.cells.size===CAP){s.truncated=true;return;}
    if(JSON.stringify(previous)===JSON.stringify(c))return;
    s.cells.set(k,c);changes.set(k,c);
  }
  function finish(s,changes,before,reset=false) {
    if(!reset && !changes.size && before===JSON.stringify(summary(s)))return null;
    const base=s.revision;s.revision++;
    latest={...summary(s),base_revision:base,reset,upserts:clone([...changes.values()])};
    return clone(latest);
  }
  function retireActions(s) {
    for(const id of s.actions.keys()) {
      s.retiredActions.add(id);
      if(s.retiredActions.size>ACTION_CAP)s.retiredActions.delete(s.retiredActions.values().next().value);
    }
    s.actions.clear();
  }
  function setParts(body,parts) {
    latest=null;
    if(!Array.isArray(parts) || parts.length>CAP)throw Error('Invalid parts');
    const normalized=[], cells=new Map(), ids=new Set();
    // Validate before allocating any box volume; oversized regions refuse atomically.
    for(const p of parts) {
      if(!text(p?.id)||ids.has(p.id)||!text(p.name)||!resource(p.block)||!position(p.min)||!position(p.max)||axes.some(k=>p.min[k]>p.max[k]))throw Error('Invalid part');
      ids.add(p.id);
      const volume=axes.reduce((n,k)=>n*(p.max[k]-p.min[k]+1),1);
      if(volume>CAP)throw Error('Part exceeds 4096 cells');
      normalized.push({id:p.id,name:p.name,block:p.block,min:pos(p.min),max:pos(p.max)});
      for(let y=p.min.y;y<=p.max.y;y++)for(let x=p.min.x;x<=p.max.x;x++)for(let z=p.min.z;z<=p.max.z;z++) {
        const c={x,y,z,block:p.block,state:'planned',part:p.id};
        if(cells.has(key(c)))throw Error('Overlapping parts');
        if(cells.size===CAP)throw Error('Plan exceeds 4096 cells');
        cells.set(key(c),c);
      }
    }
    const s=scope(body);if(!s)return null;
    const before=JSON.stringify(summary(s)),changes=new Map();
    // A new structured plan is an explicit structure boundary, invalidating old actions.
    if(s.job)s.retired.add(s.job);
    s.epoch++;s.job=null;s.parts=normalized;s.cells=cells;retireActions(s);s.direct.clear();s.recover=false;s.truncated=false;s.reportedTotal=null;s.nextCursor=null;
    if(s.retired.size>ACTION_CAP)s.retired.delete(s.retired.values().next().value);
    for(const [k,c] of cells)changes.set(k,c);
    return finish(s,changes,before,true);
  }
  function jobSnapshot(s,r,changes) {
    if(!text(r.job_id)||!Array.isArray(r.cells)||r.cells.length>CAP||!Number.isSafeInteger(r.total)||r.total<0||r.total>CAP||s.retired.has(r.job_id))return false;
    let reset=false;
    if(s.job!==r.job_id) {
      if(s.job || !s.parts.length) {
        if(s.job)s.retired.add(s.job);
        s.epoch++;s.cells.clear();s.parts=[];retireActions(s);s.direct.clear();s.recover=false;s.truncated=false;reset=true;
      }
      if(s.retired.size>ACTION_CAP)s.retired.delete(s.retired.values().next().value);
      s.job=r.job_id;
    }
    s.reportedTotal=r.total;s.nextCursor=Number.isSafeInteger(r.next_cursor)?r.next_cursor:null;
    for(const c of r.cells) {
      if(!position(c)||!resource(c.block))continue;
      const old=s.cells.get(key(c));
      // Controller pages are historical, not fresh world observations. A later
      // direct attempt owns the coordinate until the next structure boundary.
      if(s.direct.has(key(c)))continue;
      const receipt=c.receipt, backed=text(receipt?.id)&&terminal.has(receipt.status);
      const confirmed=backed && receipt.status==='done' && ((c.outcome==='placed'&&receipt.op==='mc.place')||(c.outcome==='observed-already-correct'&&receipt.op==='mc.query'));
      const refused=backed && c.outcome==='failed';
      // Stale pending pages cannot erase proven per-cell outcomes or active attempts.
      if(!confirmed && !refused && old && old.state!=='planned')continue;
      const next={...pos(c),block:c.block,state:confirmed?'confirmed':refused?'refused':'planned',...(old?.part?{part:old.part}:{})};
      if(confirmed||refused)Object.assign(next,{outcome:c.outcome,receipt:{source:'adapter',id:receipt.id,op:receipt.op,status:receipt.status,code:String(receipt.code ?? '').slice(0,128)}});
      if(refused)next.reason=String(receipt.reason ?? receipt.code ?? 'failed').slice(0,128);
      put(s,next,changes);
    }
    return reset;
  }
  function applyReceipt(s,a,r,changes,receiptId) {
    if(!r || !terminal.has(r.status)||!validateResult(a.op,r).ok)return false;
    const e=r.evidence;
    try {
      if(composites.has(a.op))validateCompositeReceipt(a.op,a.args,a.cells,r);
      else {
        const changed=e.changed ?? [];
        if(!Array.isArray(changed)||changed.length>(r.status==='done'?1:0))return false;
        if(r.status==='done'&&changed.length!==1)return false;
        for(const c of changed)if(!position(c.pos)||key(c.pos)!==key(a.cells[0])||c.from===c.to||!resource(c.from)||!resource(c.to)||
          (a.op==='mc.place'?!air(c.from)||c.to!==a.block:air(c.from)||!air(c.to)||(a.args.expectedBlock&&c.from!==a.args.expectedBlock)))return false;
      }
    }catch{return false;}
    // Adapter changes carry a tracker-wide order. Controller pages are historical
    // and cannot establish when a cell changed relative to another helper.
    const updates=new Map(), confirmed_order=++confirmedOrder;
    for(const c of e.changed ?? [])updates.set(key(c.pos),{state:'confirmed',outcome:'placed',block:c.to,confirmed_order});
    for(const c of e.skipped ?? [])updates.set(key(c.pos),{state:'refused',reason:c.code});
    // Rejected primitives/composites have no processed prefix. Attribute the
    // refusal to their known targets; never infer a changed block from status.
    if(r.status==='rejected')for(const c of a.cells)updates.set(key(c),{state:'refused',reason:r.code});
    for(const p of a.cells) {
      const old=s.cells.get(key(p));
      // Result-only history has no ordering proof against any direct custody,
      // including settled cells whose transient action_id has been removed.
      if(!a.started && s.direct.has(key(p)))continue;
      if(old?.action_id && old.action_id!==a.id)continue; // Late overlapping action cannot overwrite a successor.
      if(a.started && old && old.action_id!==a.id)continue;
      const u=updates.get(key(p));
      const next={...(old ?? {...pos(p),block:a.block}),state:'planned'};delete next.action_id;
      if(u)Object.assign(next,u,{receipt:{source:'adapter',id:receiptId,action_id:a.id,op:a.op,status:r.status,code:r.code}});
      put(s,next,changes);
      if(s.cells.has(key(p)))s.direct.add(key(p));
    }
    return true;
  }
  function consume(type,data,{newDirectTurn=false}={}) {
    latest=null;
    if(type==='trace.action')type=data?.phase==='result'?'action.result':'action.start';
    if(!['action.start','action.result'].includes(type)||!data)return null;
    const op=String(data.op ?? '').replace(/^mc_/, 'mc.');
    if(!composites.has(op)&&!primitives.has(op)&&!builds.has(op))return null;
    const s=scope(data);if(!s)return null;
    const before=JSON.stringify(summary(s)),changes=new Map();
    if(builds.has(op)) {
      const id=String(data.id ?? '');
      if(type==='action.start') {
        if(!text(id)||s.requests.has(id))return null;
        s.requests.set(id,{epoch:s.epoch,op});
        while(s.requests.size>ACTION_CAP){s.requests.delete(s.requests.keys().next().value);s.recover=false;}
        return null;
      }
      const request=s.requests.get(id);
      // Unknown controller replies are no safer than unknown adapter replies:
      // after reset/eviction their original structure epoch is unknowable.
      if(!request&&!s.recover)return null;
      if(request && (request.epoch!==s.epoch||request.op!==op))return null;
      const r=type==='action.result'?unwrap(data.receipt):null;
      const reset=r?.source==='controller' && jobSnapshot(s,r,changes);
      return finish(s,changes,before,reset);
    }
    if(!text(String(data.id ?? '')))return null;
    const id=String(data.id);let a=s.actions.get(id),reset=false;
    if(s.retiredActions.has(id) || (a && a.op!==op))return null;
    if(!a) {
      // Result-only recovery is safe only before any reset or correlation loss:
      // otherwise an unrecognized result may belong to a retired structure.
      if(type==='action.result'&&!s.recover)return null;
      const args=data.args ?? {}, cells=plan(op,args);if(!cells)return null;
      if(type==='action.start' && newDirectTurn) {
        if(s.job)s.retired.add(s.job);
        if(s.retired.size>ACTION_CAP)s.retired.delete(s.retired.values().next().value);
        s.epoch++;s.job=null;s.cells.clear();s.parts=[];retireActions(s);s.direct.clear();
        s.recover=false;s.truncated=false;s.reportedTotal=null;s.nextCursor=null;reset=true;
      }
      a={id,op,args:clone(args),cells,block:material(op,args),settled:false,started:type==='action.start'};
      s.actions.set(id,a);
      while(s.actions.size>ACTION_CAP){s.actions.delete(s.actions.keys().next().value);s.recover=false;}
      if(type==='action.start')for(const p of cells) {
        const old=s.cells.get(key(p));
        // Repeated plans do not downgrade already proven identical targets.
        if(old?.state==='confirmed'&&old.block===a.block)continue;
        put(s,{...pos(p),block:a.block,state:'inflight',action_id:id,...(old?.part?{part:old.part}:{})},changes);
        if(s.cells.has(key(p)))s.direct.add(key(p));
      }
    }
    if(type==='action.result'&&!a.settled) {
      const wrapped=unwrap(data.receipt);
      if(wrapped?.source==='adapter' && text(wrapped.id) && !wrapped.error) {
        a.settled=applyReceipt(s,a,wrapped.result,changes,wrapped.id);
      }
    }
    return finish(s,changes,before,reset);
  }
  return {consume,setParts,snapshot(body) {
    const s=scope(body,false);return s?{...summary(s),voxels:clone([...s.cells.values()])}:null;
  },get delta(){return clone(latest);}};
}
// Session-local Minecraft pre-images. Scans are observations, never a claim grant.
// Global cell budget is shared by all bodies/tasks; no silent eviction of undo history.
export function createCreativeLedger({owner=null}={}) {
  const observed=new Map(), pending=new Map(), records=new Map();let reserved=0,truncated=false,revision=0;
  const scoped=(body,p)=>JSON.stringify([body,key(p)]);
  function preview({body,task_id,job_id,part_id}={}) {
    const cells=[...records.values()].filter(c=>c.body===body && (!task_id||c.task_id===task_id) && (!job_id||c.job_id===job_id) && (!part_id||c.part_id===part_id));
    return {revision,total:cells.length,restorable:cells.filter(c=>c.prior_block!=='unknown').length,truncated,cells:clone(cells)};
  }
  function consume(type,d,{creative=false,parts=[]}={}) {
    if(creative!==true || !text(d?.body) || !text(d.owner) || owner && d.owner!==owner || d.undo)return;
    const op=String(d.op ?? '').replace(/^mc_/,'mc.'), r=unwrap(d.receipt), actionKey=JSON.stringify([d.body,d.id]);
    if(type==='action.result' && op==='mc.query' && r?.source==='adapter' && r.result?.status==='done' && validateResult(op,r.result).ok) {
      for(const c of r.result.evidence?.blocks ?? [])if(position(c.pos)&&resource(c.block)) {
        const k=scoped(d.body,c.pos);
        if(observed.has(k)||observed.size<CAP)observed.set(k,c.block);
      }
      return;
    }
    if(!composites.has(op)&&!primitives.has(op))return;
    if(type==='action.start') {
      const task_id=d.task_id ?? d.message_id ?? d.job_id;
      if(!text(task_id)||!text(String(d.id ?? ''))||pending.has(actionKey))return;
      const cells=plan(op,d.args ?? {});
      if(!cells || pending.size>=ACTION_CAP || reserved+cells.length>CAP){truncated=true;return;}
      reserved+=cells.length;
      pending.set(actionKey,{op,args:clone(d.args),task_id,job_id:d.job_id ?? null,owner:d.owner,cells:cells.map(p=>({...p,
        part_id:d.part_id ?? parts?.find(c=>key(c)===key(p))?.part ?? null,prior_block:observed.get(scoped(d.body,p)) ?? 'unknown'}))});
      return;
    }
    if(type!=='action.result')return;
    const a=pending.get(actionKey);if(!a || a.op!==op || a.owner!==d.owner)return;
    pending.delete(actionKey);reserved-=a.cells.length;
    if(r?.source!=='adapter'||!text(r.id)||!terminal.has(r.result?.status)||!validateResult(op,r.result).ok)return;
    const changed=r.result.evidence?.changed ?? [];
    try {
      if(composites.has(op))validateCompositeReceipt(op,a.args,a.cells.map(pos),r.result);
      else {
        if(!Array.isArray(changed)||changed.length>(r.result.status==='done'?1:0)||r.result.status==='done'&&changed.length!==1)return;
        for(const c of changed)if(!position(c.pos)||key(c.pos)!==key(a.cells[0])||!resource(c.from)||!resource(c.to)||c.from===c.to||
          (op==='mc.place'?!air(c.from)||c.to!==a.args.block:air(c.from)||!air(c.to)))return;
      }
    }catch{return;}
    for(const c of changed) {
      const p=a.cells.find(p=>key(p)===key(c.pos));if(!p)continue;
      // Changed.from verifies a scan is still applicable; it never supplies an unobserved baseline.
      const prior_block=p.prior_block===c.from?p.prior_block:'unknown';
      const k=JSON.stringify([d.body,a.task_id,a.job_id,p.part_id,key(p)]);
      for(const [other,row] of records)if(other!==k && row.body===d.body && key(row)===key(p))records.delete(other);
      if(!records.has(k)&&records.size===CAP){truncated=true;continue;}
      const old=records.get(k);
      records.set(k,{...pos(p),body:d.body,owner:d.owner,task_id:a.task_id,job_id:a.job_id,part_id:p.part_id,
        prior_block:old?.prior_block ?? prior_block,block:c.to,receipt_id:r.id});revision++;
      observed.delete(scoped(d.body,p));
    }
  }
  function settle(cells) {
    const keys=new Set(cells.map(c=>JSON.stringify([c.body,c.task_id,c.job_id,c.part_id,key(c)])));
    for(const k of keys)if(records.delete(k))revision++;
  }
  return {consume,preview,settle};
}
