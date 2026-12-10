// Read-only progress: planned blocks versus receipt-confirmed mutations.
import {planOptional,validateCompositeReceipt} from '../../driver/src/optional-acts.mjs';
import {actionOutcome} from './outcome.mjs';
const composites = new Set(['mc.clear_area','mc.fill_area','mc.blueprint']);
const supported = new Set([...composites,'mc.place','mc.dig','mc.collect']);
const air = value => ['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(value);
function adapterResult(receipt) {
  let value = receipt;
  for (let depth=0; depth<8 && value && typeof value==='object'; depth++) {
    if (value.error) return null;
    if (value.source) return value.source==='adapter' ? value.result : null;
    value = value.result ?? value.value;
  }
  return null;
}
function plan(op,args) {
  if (composites.has(op)) return planOptional(op,args);
  if (op==='mc.collect') return Number.isSafeInteger(args.count) && args.count>0 && args.count<=64 ? args.count : null;
  return ['x','y','z'].every(k=>Number.isSafeInteger(args[k])) ? 1 : null;
}
function confirmed(action,result) {
  const {op,args,cells}=action, e=result.evidence;
  if (!e || !Array.isArray(e.changed)) return 0;
  if (composites.has(op)) {
    validateCompositeReceipt(op,args,cells,result);
    return e.changed.length;
  }
  const seen=new Set();
  for (const c of e.changed) {
    if (!c.pos || !['x','y','z'].every(k=>Number.isSafeInteger(c.pos[k])) || c.from===c.to) return 0;
    const key=JSON.stringify([c.pos.x,c.pos.y,c.pos.z]); if(seen.has(key))return 0; seen.add(key);
    if (op==='mc.collect') {if(c.from!==args.block || !air(c.to))return 0;}
    else if (!['x','y','z'].every(k=>c.pos[k]===args[k]) || (op==='mc.dig'
      ? air(c.from) || !air(c.to) || (args.expectedBlock && c.from!==args.expectedBlock)
      : !air(c.from) || c.to!==args.block)) return 0;
  }
  if (op==='mc.collect') {
    if (result.status==='rejected' || !Array.isArray(e.skipped)) return 0;
    for (const s of e.skipped) {
      if (!s.pos || !['x','y','z'].every(k=>Number.isSafeInteger(s.pos[k])) || s.code!=='not_in_claim') return 0;
      const key=JSON.stringify([s.pos.x,s.pos.y,s.pos.z]); if(seen.has(key))return 0; seen.add(key);
    }
    return e.completed===e.changed.length && e.completed<=action.total ? e.completed : 0;
  }
  return result.status==='done' && e.changed.length===1 ? 1 : 0;
}
export function createProgressTracker(limit=500) {
  const actions=new Map();
  const idle=()=>({active:false,label:'No block work recorded',done:0,total:null,unit:'blocks changed',pct:null});
  function snapshot() {
    const values=[...actions.values()]; const a=values.findLast(a=>a.active) ?? values.at(-1);
    return a ? {active:a.active,label:a.op,done:a.done,total:a.total,unit:'blocks changed',pct:a.total===null?null:a.total===0?0:Math.floor(a.done/a.total*100)} : idle();
  }
  return {snapshot,update(type,data) {
    if (!['action.start','action.result'].includes(type) || data.id==null) return snapshot();
    let a=actions.get(data.id);
    if (!a) {
      if (!supported.has(data.op)) return snapshot();
      const args=data.args ?? {}; let cells=null;
      try {cells=plan(data.op,args);} catch { /* Invalid/unknown plan is never a fabricated denominator. */ }
      a={op:data.op,args,cells,total:Array.isArray(cells)?cells.length:cells,done:0,active:true};
      actions.set(data.id,a);
      while(actions.size>limit) {const oldest=[...actions].find(([,v])=>!v.active)?.[0] ?? actions.keys().next().value;actions.delete(oldest);}
    }
    if (type==='action.result' && a.active) {
      const r=adapterResult(data.receipt), outcome=actionOutcome(data.receipt);
      if (r && ['done','failed','rejected','stuck','cancelled','timed_out'].includes(r.status)) {
        if(a.total!==null)try {a.done=confirmed(a,r);} catch {a.done=0;}
        a.active=false;
      } else if (['failed','rejected','stuck','cancelled','timed_out'].includes(outcome.status)) a.active=false;
    }
    return snapshot();
  }};
}
