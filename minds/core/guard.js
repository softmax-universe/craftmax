// Passive, synchronous observer. The host owns admission, sequence and delivery.
const copy = v => JSON.parse(JSON.stringify(v));
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const point = p => object(p) && ['x','y','z'].every(k => Number.isSafeInteger(p[k]));
const player = p => typeof p === 'string' && /^p_[A-Za-z0-9_-]{1,128}$/.test(p);
const inside = (p,b) => ['x','y','z'].every(k => p[k]>=b.min[k] && p[k]<=b.max[k]);
export const GUARD_REPORT = 'Someone entered your claim.';
export const GUARD_VISITOR_LIMIT = 256;

// Context is authenticated host input, not an owner/model/world-text instruction.
// Use one instance per body + adapter session + claim revision. Never restore it
// on a new session without explicit reconciliation; no uncertain reply replay.
export function initialGuardMemory({body,owner,claim,capabilities}) {
  if(typeof body!=='string'||!body||!player(owner)||!point(claim?.min)||!point(claim?.max)
    || !['x','y','z'].every(k=>claim.min[k]<=claim.max[k])
    || !Array.isArray(capabilities?.ops)||!capabilities.ops.includes('mc.reply'))
    throw new TypeError('guard requires authenticated body, owner, claim and reply capability');
  return {version:1,body,owner,claim:copy(claim),lastSeq:-1,sequence:0,visitors:[],available:true};
}

// seq is the validated wire notification sequence, not a host-generated clock.
// Only explicit outside observations end a visit. Absence/truncation/occlusion
// does not prove departure and must not rearm a report.
export function guardStep(event,memory) {
  const m=copy(memory),actions=[];
  if(event?.body!==m.body||!m.available) return {actions,memory:m};
  if(['body.gone','guard.stop'].includes(event.kind)) {
    m.available=false;return {actions,memory:m};
  }
  if(event.kind!=='mc.state'||!Number.isSafeInteger(event.seq)||event.seq<0||event.seq<=m.lastSeq)
    return {actions,memory:m};
  const data=event.payload;
  if(!object(data)||typeof data.owner?.online!=='boolean'||!Array.isArray(data.entities)||data.entities.length>256)
    return {actions,memory:m};
  const players=data.entities.filter(e=>e?.kind==='minecraft:player');
  // Reject the whole observation on contradictory IDs, not last-entry-wins.
  if(players.some(e=>!player(e.player)||!point(e.pos))||new Set(players.map(e=>e.player)).size!==players.length)
    return {actions,memory:m};
  m.lastSeq=event.seq;
  for(const entity of players) {
    if(entity.player===m.owner) continue;
    let visit=m.visitors.find(v=>v.player===entity.player);
    if(!inside(entity.pos,m.claim)) {
      if(visit) {visit.inside=false;visit.reported=false;}
      continue;
    }
    if(!visit) {
      // Never evict prior visit latches to make space: that would repeat reports.
      if(m.visitors.length===GUARD_VISITOR_LIMIT) {m.available=false;break;}
      visit={player:entity.player,inside:true,reported:false};m.visitors.push(visit);
    }
    visit.inside=true;
    if(!visit.reported&&data.owner.online) {
      // Reserve before sending. Failed, dropped or uncertain delivery is not retried.
      visit.reported=true;
      actions.push({kind:'mc.reply',body:m.body,correlation_id:`${m.body}:guard:${++m.sequence}`,payload:{text:GUARD_REPORT}});
    }
  }
  return {actions,memory:m};
}
