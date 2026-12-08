// Deterministic reference upkeep. Observations/admission are trusted host inputs.
import {copy, keys, point, itemId, same} from './storage-accounting.js';

export const UPKEEP_CEILINGS = Object.freeze({
  'minecraft:wheat':64, 'minecraft:wheat_seeds':64, 'minecraft:carrot':64,
  'minecraft:potato':64, 'minecraft:poisonous_potato':64,
  'minecraft:beetroot':64, 'minecraft:beetroot_seeds':64,
  ...Object.fromEntries(['oak','spruce','birch','jungle','acacia','dark_oak','mangrove','cherry'].map(s=>[`minecraft:${s}_log`,64])),
  ...Object.fromEntries(['wooden','stone','iron','golden','diamond','netherite'].flatMap(s=>
    ['axe','hoe','pickaxe','shovel','sword'].map(t=>[`minecraft:${s}_${t}`,2])))
});
const crops = {
  wheat:{seed:'minecraft:wheat_seeds',produce:'minecraft:wheat', gains:{'minecraft:wheat':1,'minecraft:wheat_seeds':4}},
  carrots:{seed:'minecraft:carrot',produce:'minecraft:carrot', gains:{'minecraft:carrot':5}},
  potatoes:{seed:'minecraft:potato',produce:'minecraft:potato', gains:{'minecraft:potato':5,'minecraft:poisonous_potato':1}},
  beetroots:{seed:'minecraft:beetroot_seeds',produce:'minecraft:beetroot', gains:{'minecraft:beetroot':1,'minecraft:beetroot_seeds':4}}
};
const integer = (n,min,max) => Number.isSafeInteger(n) && n>=min && n<=max;
const token = s => typeof s==='string' && /^[A-Za-z0-9_-]{1,64}$/.test(s);
const box = b => keys(b,['min','max']) && point(b.min) && point(b.max)
  && ['x','y','z'].every(k=>b.min[k]<=b.max[k]);
const inside = (p,b) => point(p) && ['x','y','z'].every(k=>p[k]>=b.min[k] && p[k]<=b.max[k]);
const near = (p,q,r) => ['x','y','z'].every(k=>Math.abs(p[k]-q[k])<=r);
const log = item => /^minecraft:(oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry)_log$/.test(item);
const tool = item => /^minecraft:(wooden|stone|iron|golden|diamond|netherite)_(axe|hoe|pickaxe|shovel|sword)$/.test(item);
const rows = a => Array.isArray(a) && a.length<=256 && a.every(s=>keys(s,['item','count'])
  && itemId(s.item) && integer(s.count,1,3456));
const counts = rows => {
  const out={};for(const {item,count} of rows) out[item]=(out[item]??0)+count;return out;
};
const holdings = o => counts([...o.stock,...o.inventory]);
const group = (stock,predicate) => Object.entries(stock).reduce((n,[i,c])=>n+(predicate(i)?c:0),0);
const ceilings = v => v && typeof v==='object' && !Array.isArray(v)
  && Object.entries(v).every(([i,c])=>Object.hasOwn(UPKEEP_CEILINGS,i) && integer(c,0,UPKEEP_CEILINGS[i]));

export function initialUpkeepMemory({body,session,claimRevision,claim,ops,ceilings:limits={}}) {
  if(!token(body)||!token(session)||!token(claimRevision)||!box(claim)||!ceilings(limits)
    || !Array.isArray(ops)||ops.length>64||!ops.includes('mc.stop')||ops.some(i=>typeof i!=='string'))
    throw new TypeError('upkeep needs authenticated body/session/claim, capabilities and modest ceilings');
  return {version:1,body,session,claimRevision,claim:copy(claim),ops:copy(ops),
    ceilings:{...UPKEEP_CEILINGS,...limits},sequence:0,lastSeq:-1,available:true,routeLost:false,
    inFlight:null,stop:null,chore:null,observation:null,blocked:null};
}

function observation(o,m) {
  if(!keys(o,['claimRevision','profile','pos','stock','inventory','room','blocks','drops','complete','after'])
    || !(o.after===null || typeof o.after==='string' && o.after.length<=256)
    || o.claimRevision!==m.claimRevision || o.profile!=='vanilla-bare-hand'
    || o.complete!==true || !inside(o.pos,m.claim) || !rows(o.stock)||!rows(o.inventory)
    || !o.room || typeof o.room!=='object'||Array.isArray(o.room)
    || !Object.entries(o.room).every(([i,c])=>itemId(i)&&integer(c,0,3456))
    || !Array.isArray(o.blocks)||o.blocks.length>256||!Array.isArray(o.drops)||o.drops.length>256) return false;
  const seen=new Set();
  if(!o.blocks.every(b=>keys(b,['pos','block','ripe','managed']) && point(b.pos) && itemId(b.block)
    && typeof b.ripe==='boolean' && typeof b.managed==='boolean'
    && !seen.has(JSON.stringify(b.pos)) && !!seen.add(JSON.stringify(b.pos)))) return false;
  const ids=new Set();
  return o.drops.every(d=>keys(d,['id','pos','item','count']) && token(d.id) && point(d.pos)
    && itemId(d.item) && integer(d.count,1,64) && !ids.has(d.id) && !!ids.add(d.id));
}

function fits(gains,o,m) {
  const stock=holdings(o);
  if(!Object.entries(gains).every(([i,c])=>Object.hasOwn(m.ceilings,i)
    && (stock[i]??0)+c<=m.ceilings[i] && (o.room[i]??0)>=c)) return false;
  // Stock classification is deliberately broader than the actionable allowlist:
  // unsupported species and stripped logs still consume the shared stock budget.
  const stockLog = item => /^minecraft:[a-z_]+_log$/.test(item);
  const addedLogs=group(gains,stockLog), addedTools=group(gains,tool);
  return (!addedLogs || group(stock,stockLog)+addedLogs<=64) && (!addedTools || group(stock,tool)+addedTools<=2);
}

// Select at most ONE stationary chore. No navigation, storage transfer or inference.
export function selectUpkeep(o,m) {
  if(!observation(o,m)) return null;
  // The untargeted harvest/pickup acts can choose any eligible nearby candidate.
  // Keep their entire conservative swept cube (floored helper position + margin)
  // inside the claim, and bound ALL candidates, not merely the preferred one.
  const envelope = r => ['x','y','z'].every(k=>o.pos[k]-r>=m.claim.min[k] && o.pos[k]+r+1<=m.claim.max[k]);
  if(m.ops.includes('mc.harvest') && envelope(8)) {
    for(const [crop,profile] of Object.entries(crops)) {
      const candidates=o.blocks.filter(b=>b.block===`minecraft:${crop}` && b.ripe && near(b.pos,o.pos,8));
      if(candidates.length && candidates.every(b=>b.managed && inside(b.pos,m.claim)
        && inside({...b.pos,y:b.pos.y-1},m.claim)) && (counts(o.inventory)[profile.seed]??0)>=1 && fits(profile.gains,o,m))
        return {kind:'harvest',action:{kind:'mc.harvest',payload:{crop,count:1,replant:true}},
          gains:copy(profile.gains),seed:profile.seed,produce:profile.produce};
    }
  }
  if(m.ops.includes('mc.dig')) {
    const candidates=o.blocks.filter(b=>log(b.block) && b.managed && inside(b.pos,m.claim)
      && near(b.pos,o.pos,2) && fits({[b.block]:1},o,m));
    // Canonical order independent of scan enumeration. Managed loose logs only;
    // the host must exclude structures, roots, supports and unmanaged whole trees.
    candidates.sort((a,b)=>a.pos.x-b.pos.x || a.pos.y-b.pos.y || a.pos.z-b.pos.z);
    if(candidates.length) {
      const b=candidates[0];return {kind:'wood',action:{kind:'mc.dig',payload:{...b.pos,expectedBlock:b.block}},gains:{[b.block]:1},seed:null};
    }
  }
  if(m.ops.includes('mc.pickup') && envelope(8)) {
    const candidates=o.drops.filter(d=>near(d.pos,o.pos,9));
    const gains={};for(const d of candidates) gains[d.item]=(gains[d.item]??0)+d.count;
    if(candidates.length && candidates.every(d=>inside(d.pos,m.claim)) && fits(gains,o,m))
      return {kind:'pickup',action:{kind:'mc.pickup',payload:{}},gains,seed:null};
  }
  return null;
}

// A receipt is not a stock observation. Reinspect FULL holdings after every chore.
function reconciled(o,chore) {
  const before=holdings(chore.before),after=holdings(o);
  for(const i of new Set([...Object.keys(before),...Object.keys(after),...Object.keys(chore.gains)])) {
    const delta=(after[i]??0)-(before[i]??0), maximum=chore.gains[i]??0;
    if(delta<-(chore.seed===i?1:0) || delta>maximum) return false;
    if(chore.kind==='harvest' && i===chore.produce && delta<1) return false;
    if(chore.kind==='wood' && delta!==maximum) return false;
    if(chore.kind==='pickup' && i===chore.actual.item && delta!==chore.actual.count) return false;
    if(chore.kind==='pickup' && i!==chore.actual.item && delta!==0) return false;
  }
  return true;
}

export function upkeepStep(event,memory) {
  const m=copy(memory),actions=[];
  let discard=false;
  const out=()=>({memory:m,actions,discard});
  if(event?.body!==m.body || event.session!==m.session || !m.available) return out();
  if(m.routeLost && !['body.gone','mc.result'].includes(event.kind)) return out();
  const emit=(kind,payload)=>{
    const a={kind,body:m.body,correlation_id:`${m.body}:upkeep:${m.session}:${++m.sequence}`,payload:copy(payload)};
    actions.push(a);return a;
  };
  const park=reason=>{
    // First park replaces the chore outbox with Stop. Further controls must
    // preserve that same Stop, whether still queued or already dispatched.
    discard=!m.stop;m.blocked=reason;
    if(m.inFlight && !m.stop) m.stop=emit('mc.stop',{});
    m.inFlight=null;
    // Retain last observed inventory, but never replay an uncertain chore.
    m.chore=null;
  };
  if(['upkeep.preempt','upkeep.timeout','transport.closed','body.gone'].includes(event.kind)) {
    park(event.kind);
    if(event.kind==='transport.closed')m.routeLost=true;
    if(event.kind==='body.gone'){discard=true;m.available=false;m.stop=null;actions.length=0;}
    return out();
  }
  if(event.kind==='upkeep.resume') {
    if(!m.stop && !m.inFlight && event.payload?.claimRevision===m.claimRevision && m.blocked!=='transport.closed')
      {m.blocked=null;m.chore=null;m.observation=null;}
    return out();
  }
  if(event.kind==='mc.stuck' && event.correlation_id===m.inFlight?.correlation_id) {park('stuck');return out();}
  if(event.kind==='mc.result') {
    if(m.stop && event.correlation_id===m.stop.correlation_id) {
      if(event.payload?.status==='done' && event.payload.code==='stopped')m.stop=null;
      return out();
    }
    if(!m.inFlight || event.correlation_id!==m.inFlight.correlation_id) return out();
    const r=event.payload,c=m.chore;
    const good = r?.status==='done' && (c.kind==='wood' ? r.code==='broken'
      && same(r.evidence?.changed,[{pos:{x:m.inFlight.payload.x,y:m.inFlight.payload.y,z:m.inFlight.payload.z},from:m.inFlight.payload.expectedBlock,to:'minecraft:air'}])
      : c.kind==='harvest' ? r.code==='harvested' && r.evidence?.changed===1 && r.evidence.replanted===1
      : r.code==='picked_up' && integer(r.evidence?.count,1,c.gains[r.evidence?.item]??0));
    if(!good){park('unconfirmed');return out();}
    c.actual=c.kind==='pickup'?{item:r.evidence.item,count:r.evidence.count}:null;
    c.status='reinspect';c.receipt=event.correlation_id;m.inFlight=null;return out();
  }
  if(event.kind!=='upkeep.cycle' || !integer(event.seq,0,Number.MAX_SAFE_INTEGER) || event.seq<=m.lastSeq) return out();
  m.lastSeq=event.seq;
  if(!observation(event.payload,m)){park('invalid-observation');return out();}
  // An active task consumes its own cycle. It cannot be stacked or overwritten.
  if(m.inFlight || m.stop || m.blocked) return out();
  const o=event.payload;
  if(m.chore && o.after!==m.chore.receipt) return out();
  if(m.chore && !reconciled(o,m.chore)){park('stock-mismatch');return out();}
  m.observation=copy(o);m.chore=null;
  const selected=selectUpkeep(o,m);
  if(selected) {
    m.chore={kind:selected.kind,gains:selected.gains,seed:selected.seed,produce:selected.produce??null,before:copy(o),status:'running',actual:null};
    m.inFlight=emit(selected.action.kind,selected.action.payload);
  }
  return out();
}
