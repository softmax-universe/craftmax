// Opt-in remaining-job reconciliation. Host supplies authority; no wire extension.
const copy = v => JSON.parse(JSON.stringify(v));
const keys = (v, required, optional = []) => v && typeof v === 'object' && !Array.isArray(v)
  && required.every(k => Object.hasOwn(v, k)) && Object.keys(v).every(k => [...required, ...optional].includes(k));
const canonical = v => Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : v && typeof v === 'object'
  ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v);
const same = (a,b) => canonical(a) === canonical(b);
const point = p => keys(p,['x','y','z']) && Object.values(p).every(Number.isSafeInteger)
  && Math.abs(p.x) <= 30000000 && Math.abs(p.z) <= 30000000 && p.y >= -2048 && p.y <= 2043;
const box = b => keys(b,['min','max']) && point(b.min) && point(b.max) && ['x','y','z'].every(k=>b.min[k]<=b.max[k]);
const inside = (p,b) => ['x','y','z'].every(k=>p[k]>=b.min[k]&&p[k]<=b.max[k]);
const token = s => typeof s === 'string' && s.length > 0 && s.length <= 128;
const session = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(s);
const resource = s => typeof s === 'string' && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
const palette = ['dirt','stone','cobblestone','grass_block','oak_planks','glass','diamond_block','gold_block','iron_block','emerald_block','deepslate','netherrack','oak_log'].map(s=>`minecraft:${s}`);
const stack = s => keys(s,['item','count']) && resource(s.item) && Number.isSafeInteger(s.count) && s.count>0 && s.count<=64;
const at = p => `${p.x},${p.y},${p.z}`;
const xyz = p => ({x:p.x,y:p.y,z:p.z});
const totals = slots => {
  const out={}; for(const s of slots)out[s.item]=(out[s.item]??0)+s.count; return out;
};
const actionKey = a => canonical({kind:a.kind,payload:a.payload});
const arrived = (p,g) => {
  if(!point(p))return false;
  const d=['x','y','z'].reduce((n,k)=>n+Math.max(p[k]-g[k],g[k]-(p[k]+1),0)**2,0),r=g.r;
  return d<r*r||d===r*r&&['x','y','z'].every(k=>g[k]<p[k]+1);
};
const families = ['mine','move-block','collect','follow','come','wait','give'];
const terminal = ['done','stopped','needs-help','unsupported'];
export const remainingKinds = families;
export function ownsRemaining(memory) {
  return !!memory.remainingObserved && families.includes(memory.job?.kind) && (!!memory.remainingRecovery || !!memory.remainingEligible || !!memory.stop
    || !terminal.includes(memory.job?.status) || memory.available===false);
}

export function remainingStep(event,memory) {
  const m=copy(memory),actions=[];
  if(event?.body!==m.body)return {actions,memory:m};
  const emit=(kind,payload)=>{
    const a={kind,body:m.body,correlation_id:`${m.body}:rs:${m.remainingSession}:${++m.sequence}`,payload:copy(payload)};
    actions.push(a);m.history.push({action:copy(a)});return a;
  };
  const help=text=>{
    m.inFlight=null;m.pending=null;m.model=null;m.remainingContext=null;m.remainingReplacement=null;
    if(m.job)m.job.status='needs-help';
    if(!m.job?.helpReported){if(m.job)m.job.helpReported=true;emit('mc.reply',{text});}
  };
  const fail=(text='Recovery found changed or unaccounted world or items. Please check the job and give a new instruction.',ban=false)=>{
    if(ban&&m.inFlight&&!m.banned.includes(actionKey(m.inFlight)))m.banned.push(actionKey(m.inFlight));
    // A later stop acknowledgment must never revive an intent failed here.
    m.remainingRecovery=null;m.remainingEligible=false;
    if(!m.stop)m.stop=emit('mc.stop',{});help(text);
  };
  const dispatch=(kind,payload,phase)=>{
    if(!m.job.binding.ops.includes(kind)||m.banned.some(b=>typeof b==='string'?b===actionKey({kind,payload}):actionKey(b)===actionKey({kind,payload}))||++m.job.steps>1800){fail('This job cannot continue within its authorized actions and safe limits.');return;}
    m.job.phase=phase;m.inFlight=emit(kind,payload);
  };
  const authorizedPoint=p=>point(p)&&m.job.binding.claim.some(b=>inside(p,b));
  const safeObservations=blocks=>{
    const j=m.job,hazards=new Map((j.safetyHazards??[]).map(b=>[at(b.pos),b]));
    // Positive query and state evidence share one fence. Sparse omissions never
    // erase hazards, and an unobserved move destination remains a safety target.
    for(const b of blocks)if(point(b?.pos)&&resource(b.block)&&!palette.includes(b.block)&&b.block!=='minecraft:air')hazards.set(at(b.pos),copy(b));
    if(hazards.size>4096){fail('Too many hazards to inspect safely. Please check the job.');return false;}
    j.safetyHazards=[...hazards.values()];
    const targets=j.kind==='move-block'?[j.params.from,j.params.to]:(j.cells??[]);
    const touches=b=>targets.some(t=>['x','y','z'].reduce((n,k)=>n+Math.abs(t[k]-b.pos[k]),0)<=1)
      ||j.kind==='mine'&&['x','y','z'].reduce((n,k)=>n+Math.max(j.box.min[k]-b.pos[k],b.pos[k]-j.box.max[k],0),0)<=1;
    if(j.safetyHazards.some(touches)){fail('A hazard or special block is beside the job. Please make it safe.',true);return false;}
    return true;
  };
  const go=(p,phase)=>{
    const goal={...p,y:p.y+1};
    if(!authorizedPoint(goal)){fail('The observation route leaves your claim. Please help.');return;}
    dispatch('mc.goto',{...goal,r:1},phase);
  };
  const observe=()=>dispatch('mc.query',{what:'inventory'},'inventory');
  const movement=()=>{
    const j=m.job;
    if(!j.ownerOnline){fail('Please return before I resume this job.');return;}
    if(j.kind==='follow')dispatch('mc.follow',{player:j.binding.owner,dist:3,seconds:Math.min(4,m.config?.deadline_s_max??4)},'follow');
    else if(j.kind==='come') {
      if(arrived(j.pos,{...j.ownerPos,r:2})){j.status='done';emit('mc.reply',{text:'I am here.'});}
      else dispatch('mc.goto',{player:j.binding.owner,r:2},'come');
    }
  };
  const plan=()=>{
    const j=m.job,b=j.baseline,by=new Map(j.observed.map(v=>[at(v.pos),v.block]));
    if(!b){fail();return;}
    if(j.kind==='move-block') {
      const source=by.get(at(j.params.from)),destination=by.get(at(j.params.to)),material=j.params.block;
      const h=j.held?.item===material?j.held.count:0;
      if(source!==undefined&&![material,'minecraft:air'].includes(source)||destination!==undefined&&!['minecraft:air',material].includes(destination)
        ||j.held&&j.held.item!==material||(source===material?1:0)+(destination===material?1:0)+h!==1){fail();return;}
      if(destination===material){if(!j.placementAuthorized){fail();return;}j.status='done';emit('mc.reply',{text:'I moved the block.'});}
      else if(h)go(j.params.to,'place-route');else go(j.params.from,'dig-route');
      return;
    }
    const removed={};j.remaining=[];
    for(const cell of b.cells) {
      const current=by.get(at(cell.pos));
      if(current!==undefined&&current!==cell.block&&current!=='minecraft:air'){fail();return;}
      if(cell.block!=='minecraft:air'&&(current===undefined||current==='minecraft:air'))removed[cell.block]=(removed[cell.block]??0)+1;
      else if(current!==undefined&&current!=='minecraft:air')j.remaining.push(cell);
    }
    const all=new Set([...Object.keys(removed),...Object.keys(b.hand),...Object.keys(b.destination),...Object.keys(j.destination??{}),...(j.held?[j.held.item]:[])]);
    j.stored=0;
    for(const item of all) {
      const held=j.held?.item===item?j.held.count:0;
      const delivered=(j.destination?.[item]??0)-(b.destination[item]??0);
      if(delivered<0||(removed[item]??0)+(b.hand[item]??0)!==held+delivered){fail();return;}
      j.stored+=delivered;
    }
    j.cleared=Object.values(removed).reduce((n,c)=>n+c,0);
    if(j.kind==='mine'&&j.held){go(j.params.drops_to,'store-route');return;}
    if(!j.remaining.length) {
      if(j.kind==='collect')dispatch('mc.goto',{player:j.binding.owner,r:2},'return');
      else {j.status='done';emit('mc.reply',{text:`Mining complete: verified ${j.cleared} cleared blocks and ${j.stored} stored drops.`});}
      return;
    }
    j.target=copy(j.remaining[0]);go(j.target.pos,'dig-route');
  };
  const inspect=()=>{
    const j=m.job;
    if(j.kind!=='mine'){plan();return;}
    go(j.params.drops_to,'container-route');
  };
  const readWorld=e=>{
    const j=m.job;
    if(e?.what!=='nearest_blocks'||!Array.isArray(e.blocks)||e.blocks.length>4096
      ||!e.blocks.every(b=>keys(b,['pos','block'],['state'])&&point(b.pos)&&resource(b.block)
        &&(!Object.hasOwn(b,'state')||typeof b.state==='string'&&b.state.length>=1&&b.state.length<=512))
      ||new Set(e.blocks.map(b=>at(b.pos))).size!==e.blocks.length){fail();return;}
    j.observed=copy(e.blocks);
    if(!j.cells) {
      if(j.kind==='collect') {
        const stock=j.held?.count??0;
        if(j.held&&j.held.item!==j.params.block||stock+j.params.count>64){fail();return;}
        j.cells=e.blocks.filter(b=>b.block===j.params.block&&authorizedPoint(b.pos))
          .sort((a,b)=>a.pos.y-b.pos.y||a.pos.x-b.pos.x||a.pos.z-b.pos.z).slice(0,j.params.count).map(b=>copy(b.pos));
      } else if(j.kind==='move-block')j.cells=[copy(j.params.from),copy(j.params.to)];
      else {
        j.cells=[];for(let y=j.box.max.y;y>=j.box.min.y;y--)for(let x=j.box.min.x;x<=j.box.max.x;x++)for(let z=j.box.min.z;z<=j.box.max.z;z++)j.cells.push({x,y,z});
      }
    }
    const cells=j.cells.map(p=>e.blocks.find(b=>same(b.pos,p)));
    // The real nearest-block query omits air AND occluded blocks. An omission
    // alone grants nothing. A complete initial source basis is mandatory; later
    // missing source cells are accounted only by exact item-gain conservation
    // under continuous exclusive custody in plan(). Missing gain stops, no dig.
    if(cells.some(b=>b&&b.block!=='minecraft:air'&&!palette.includes(b.block))){fail('The goal contains a special block. Please check it.');return;}
    if(!j.baseline) {
      if(j.kind==='move-block') {
        if(cells[0]?.block!==j.params.block||cells[1]&&cells[1].block!=='minecraft:air'||j.held){fail();return;}
      } else if(cells.some(b=>!b)){fail('The complete initial source is not visible. Please expose and check it.');return;}
      if(j.kind==='mine'&&j.held){fail('Please empty my hand before admitting this mine.');return;}
      // A move destination may be unobserved (usually air): this is NOT a fact
      // of air. Only an ordinary server-checked placement can fill it, and only
      // positive destination evidence can complete the move.
      j.baseline={cells:cells.map((b,i)=>b?copy(b):{pos:copy(j.cells[i]),block:null}),hand:j.held?{[j.held.item]:j.held.count}:{},destination:{}};
      j.needsDestinationBaseline=j.kind==='mine';
    }
    if(!safeObservations(e.blocks))return;
    inspect();
  };
  if(event.kind==='mc.state'&&!m.remainingTerminal&&typeof event.payload?.owner?.online==='boolean')m.remainingOwnerOnline=event.payload.owner.online;
  if(event.kind==='mc.state'&&m.remainingObserved&&families.includes(m.job?.kind)&&event.payload?.owner?.online===false) {
    m.remainingReplacement=null;m.remainingEligible=false;
    if(m.remainingRecovery)m.remainingRecovery.resume=false;
    if(m.job?.status==='running'||m.job?.status==='recovering')m.job.status='stopped';
    if(m.available&&m.inFlight&&!m.stop)m.stop=emit('mc.stop',{});
    return {actions,memory:m};
  }
  const begin=(p,binding,clipped)=>{
    m.remainingObserved=true;m.remainingEligible=false;
    m.job={...copy(p),binding:copy(binding),status:'running',steps:0,baseline:null,...(clipped?{box:clipped}:{})};
    if(p.kind==='give'){m.job.status='unsupported';emit('mc.reply',{text:'Handing items over is not supported yet. I will keep the items.'});}
    else if(p.kind==='wait'){m.job.status='done';emit('mc.reply',{text:'I will wait here.'});}
    else if(['follow','come'].includes(p.kind))m.job.phase='owner-state';else observe();
  };
  const beginQueued=()=>{
    const next=m.remainingReplacement;m.remainingReplacement=null;
    if(next)begin(next.job,next.binding);return !!next;
  };
  // Owner small-job intent preempts only through the existing physical barrier.
  // A newer wait replaces queued intent even while reconnect is stopping.
  if(event.kind==='job.start'&&m.remainingObserved&&families.includes(m.job?.kind)
    &&(m.inFlight||m.stop||m.remainingRecovery||m.remainingEligible||m.job?.status==='running')) {
    const p=event.payload,binding=m.remainingContext??m.job.binding;
    const small=['follow','come','wait','collect','give'];
    const valid=keys(p,['id','kind','params'])&&token(p.id)&&!m.seenJobs.includes(p.id)&&small.includes(p.kind)
      &&(['follow','come','wait'].includes(p.kind)?keys(p.params,[]):keys(p.params,[p.kind==='give'?'item':'block','count'])
        &&(p.kind==='give'?resource(p.params.item):palette.includes(p.params.block))&&Number.isInteger(p.params.count)&&p.params.count>=1&&p.params.count<=64);
    if(!valid||m.remainingTerminal||p.kind!=='wait'&&(!m.available||!m.remainingContext||m.remainingRecovery||(m.remainingOwnerOnline??m.online)===false))return {actions,memory:m};
    if(!m.available){
      m.seenJobs.push(p.id);m.remainingEligible=false;m.job.status='stopped';m.remainingReplacement=null;
      if(m.remainingRecovery)m.remainingRecovery.resume=false;
      return {actions,memory:m};
    }
    m.seenJobs.push(p.id);m.remainingReplacement={job:copy(p),binding:copy(binding)};
    m.remainingEligible=false;m.job.status='stopped';m.model=null;
    if(m.remainingRecovery)m.remainingRecovery.resume=false;
    if(!m.stop)m.stop=emit('mc.stop',{});
    return {actions,memory:m};
  }
  if(event.kind==='resume.context') {
    const p=event.payload;
    if(!m.available||m.remainingTerminal||m.inFlight||m.pending||m.stop||m.model||m.recovery||m.haulRecovery
      ||m.job&&!terminal.includes(m.job.status))return {actions,memory:m};
    if(keys(p,['createdAtMs','claimRevision','custodyRevision','session','claim','owner','ops'])
      &&Number.isSafeInteger(p.createdAtMs)&&p.createdAtMs>=0&&token(p.claimRevision)&&token(p.custodyRevision)&&session(p.session)
      &&typeof p.owner==='string'&&/^p_[A-Za-z0-9_-]{1,70}$/.test(p.owner)
      &&Array.isArray(p.claim)&&p.claim.length>0&&p.claim.length<=64&&p.claim.every(box)
      &&Array.isArray(p.ops)&&p.ops.every(s=>typeof s==='string')&&p.ops.includes('mc.stop')&&p.ops.includes('mc.reply')
      &&(!m.config || p.owner===m.config.owner && p.ops.every(s=>m.config.ops.includes(s))
        &&p.claim.every(b=>m.config.claim.some(c=>inside(b.min,c)&&inside(b.max,c))))
      &&!(m.remainingSessions??[]).includes(p.session)&&(m.remainingSessions??[]).length<128) {
      m.remainingContext=copy(p);m.remainingSession=p.session;m.remainingSessions=[...(m.remainingSessions??[]),p.session];
    }
    return {actions,memory:m};
  }
  if(['body.gone','transport.disconnected'].includes(event.kind)) {
    m.remainingEligible=event.kind==='transport.disconnected'&&!m.remainingTerminal
      &&(m.remainingEligible||m.remainingRecovery?.resume||m.job?.status==='running');
    if(event.kind==='body.gone')m.remainingTerminal=true;
    m.available=false;m.inFlight=null;m.pending=null;m.stop=null;m.model=null;m.remainingRecovery=null;m.remainingReplacement=null;
    if(m.job)m.job.status='stopped';return {actions,memory:m};
  }
  if(event.kind==='body.appeared'&&!m.remainingTerminal&&m.remainingObserved) {
    const p=event.payload,resume=!!(m.remainingEligible||m.remainingRecovery?.resume||m.job?.status==='running');
    if(!keys(p,['session','nowMs','maxAgeMs','claimRevision','custodyRevision'])||!session(p.session)
      ||!Number.isSafeInteger(p.nowMs)||p.nowMs<0||!Number.isSafeInteger(p.maxAgeMs)||p.maxAgeMs<0
      ||!token(p.claimRevision)||!token(p.custodyRevision)) {
      m.inFlight=null;m.pending=null;m.stop=null;m.model=null;m.available=false;
      m.remainingRecovery={phase:'invalid-context',resume};return {actions,memory:m};
    }
    if((m.remainingSessions??[]).includes(p.session))return {actions,memory:m};
    if((m.remainingSessions??[]).length>=128){m.available=false;m.remainingRecovery={phase:'session-limit',resume};return {actions,memory:m};}
    m.remainingSessions=[...(m.remainingSessions??[]),p.session];m.remainingSession=p.session;
    const b=m.job.binding,authorized=p.nowMs>=b.createdAtMs&&p.nowMs-b.createdAtMs<=p.maxAgeMs
      &&p.claimRevision===b.claimRevision&&p.custodyRevision===b.custodyRevision;
    m.available=true;m.remainingEligible=false;m.inFlight=null;m.pending=null;m.model=null;
    m.job.status='recovering';m.remainingRecovery={phase:'stop',authorized,resume};m.stop=emit('mc.stop',{});
    return {actions,memory:m};
  }
  // Observe safety even while the fresh-session stop is pending. These positive
  // facts cannot disappear merely because a subsequent sparse query omits them.
  if(event.kind==='mc.state'&&m.available&&!m.remainingTerminal
    &&['running','recovering'].includes(m.job?.status)&&['mine','collect','move-block'].includes(m.job.kind)
    &&Array.isArray(event.payload?.scan)&&!safeObservations(event.payload.scan))return {actions,memory:m};
  if(m.remainingRecovery) {
    if(m.remainingRecovery.phase==='stop'&&event.kind==='mc.result'&&event.correlation_id===m.stop?.correlation_id
      &&event.payload?.status==='done'&&event.payload.code==='stopped') {
      const {authorized,resume}=m.remainingRecovery;m.remainingRecovery=null;m.stop=null;
      if(m.remainingReplacement){m.remainingContext=null;beginQueued();return {actions,memory:m};}
      if(!resume){m.job.status='stopped';m.remainingContext=null;return {actions,memory:m};}
      if(!authorized)help('Recovery needs confirmation: the original job age, claim or exclusive custody changed. Please give a new instruction.');
      else {
        m.job.status='running';m.job.pos=null;m.job.ownerPos=null;m.job.ownerOnline=null;m.job.held=null;m.job.observed=null;m.job.destination=null;
        if(['follow','come'].includes(m.job.kind))m.job.phase='owner-state';
        else if(m.job.kind==='wait')m.job.status='done';else observe();
      }
    }
    return {actions,memory:m};
  }
  if(!m.available||m.remainingTerminal)return {actions,memory:m};
  if(event.kind==='job.start') {
    const p=event.payload;
    if(m.inFlight||m.pending||m.stop||m.model||m.job&&!terminal.includes(m.job.status)||!m.remainingContext
      ||!keys(p,['id','kind','params'])||!token(p.id)||m.seenJobs.includes(p.id)||!families.includes(p.kind)
      ||(m.remainingOwnerOnline??m.online)===false&&p.kind!=='wait')return {actions,memory:m};
    const params=p.params,c=m.remainingContext,inClaim=v=>point(v)&&c.claim.some(b=>inside(v,b));
    let clipped;
    if(['follow','come','wait'].includes(p.kind)){if(!keys(params,[]))return {actions,memory:m};}
    else if(p.kind==='move-block') {
      if(!keys(params,['from','to','block'])||!inClaim(params.from)||!inClaim(params.to)||same(params.from,params.to)||!palette.includes(params.block))return {actions,memory:m};
    } else if(p.kind==='mine') {
      if(!keys(params,['box','drops_to'])||!box(params.box)||!inClaim(params.drops_to))return {actions,memory:m};
      // One authoritative claim must contain the whole box; never mine gaps in a union.
      const claim=c.claim.find(b=>inside(params.box.min,b)&&inside(params.box.max,b));
      if(!claim||inside(params.drops_to,params.box))return {actions,memory:m};
      clipped=copy(params.box);
      if(['x','y','z'].reduce((n,k)=>n*(clipped.max[k]-clipped.min[k]+1),1)>96)return {actions,memory:m};
    } else if(!keys(params,[p.kind==='give'?'item':'block','count'])||!(p.kind==='give'?resource(params.item):palette.includes(params.block))
      ||!Number.isInteger(params.count)||params.count<1||params.count>64)return {actions,memory:m};
    m.seenJobs.push(p.id);begin(p,c,clipped);
  } else if(event.kind==='mc.state') {
    const j=m.job,p=event.payload;

    if(j?.status==='running'&&['follow','come'].includes(j.kind)) {
      if(!point(p?.pos)||!keys(p?.owner,['online','pos'])||typeof p.owner.online!=='boolean'||!point(p.owner.pos)){fail('I need a current trusted owner position before continuing.');return {actions,memory:m};}
      j.pos=xyz(p.pos);j.ownerPos=xyz(p.owner.pos);j.ownerOnline=p.owner.online;
      if(!j.ownerOnline)fail('Please return before I resume this job.');else if(!m.inFlight&&!m.stop)movement();
    }
  } else if(event.kind==='mc.stuck'&&event.correlation_id===m.inFlight?.correlation_id&&!m.stop)fail(undefined,true);
  else if(event.kind==='mc.result') {
    const r=event.payload;
    if(m.stop&&event.correlation_id===m.stop.correlation_id){if(r?.status==='done'&&r.code==='stopped'){m.stop=null;m.inFlight=null;beginQueued();}return {actions,memory:m};}
    const a=m.inFlight,j=m.job;
    if(!a||a.correlation_id!==event.correlation_id||j?.status!=='running'||m.stop)return {actions,memory:m};
    const code={'mc.query':'queried','mc.goto':'arrived','mc.view_container':'container_viewed','mc.dig':'broken','mc.place':'placed','mc.store':'stored','mc.follow':'deadline_reached'}[a.kind];
    if(a.kind==='mc.follow'&&r?.status==='timed_out'&&r.code==='deadline'&&point(r.evidence?.pos)) {
      m.inFlight=null;j.phase='owner-state';return {actions,memory:m};
    }
    if(r?.status!=='done'||r.code!==code){fail(undefined,true);return {actions,memory:m};}
    const e=r.evidence,phase=j.phase;m.inFlight=null;
    if(a.kind==='mc.query'&&a.payload.what==='inventory') {
      if(e?.what!=='inventory'||!Array.isArray(e.inventory)||e.inventory.length>1||!e.inventory.every(stack)){fail();return {actions,memory:m};}
      j.held=copy(e.inventory[0]??null);
      // Queries are local, visibility-filtered and bounded. Reacquire the source
      // vantage after every store/reconnect; absence at the destination is not air.
      if(j.kind==='mine')go(j.box.min,'source-observation-route');
      else dispatch('mc.query',{what:'nearest_blocks'},'world');
    } else if(a.kind==='mc.query')readWorld(e);
    else if(a.kind==='mc.goto') {
      if(['come','return'].includes(phase)) {
        // A receipt does not prove proximity to a moving owner: request fresh state.
        if(!point(e?.pos)){fail();return {actions,memory:m};}
        j.pos=xyz(e.pos);j.phase=phase==='come'?'owner-state':'return-state';
      } else {
        if(!arrived(e?.pos,a.payload)){fail();return {actions,memory:m};}
        if(phase==='source-observation-route')dispatch('mc.query',{what:'nearest_blocks'},'world');
        else if(phase==='container-route')dispatch('mc.view_container',j.params.drops_to,'destination');
        else if(phase==='store-route')dispatch('mc.store',{...j.params.drops_to,...j.held},'store');
        else if(phase==='place-route'){j.placementAuthorized=true;dispatch('mc.place',{...j.params.to,block:j.params.block},'place');}
        else {
          const target=j.kind==='move-block'?{pos:j.params.from,block:j.params.block}:j.target;
          dispatch('mc.dig',{...target.pos,expectedBlock:target.block},'dig');
        }
      }
    } else if(a.kind==='mc.view_container') {
      if(!Array.isArray(e?.items)||e.items.length>54||!e.items.every(s=>keys(s,['slot','item','count'])&&Number.isInteger(s.slot)&&s.slot>=0&&s.slot<54&&stack({item:s.item,count:s.count}))
        ||new Set(e.items.map(s=>s.slot)).size!==e.items.length){fail();return {actions,memory:m};}
      j.destination=totals(e.items);
      if(j.needsDestinationBaseline){j.baseline.destination=copy(j.destination);j.needsDestinationBaseline=false;}
      plan();
    } else if(a.kind==='mc.follow')j.phase='owner-state';
    else {
      // Receipts only trigger a complete observation cycle. They never increment progress.
      observe();
    }
  }
  // Collection returns need current owner+helper positions, not remembered arrival.
  if(event.kind==='mc.state'&&m.job?.status==='running'&&m.job.kind==='collect'&&m.job.phase==='return-state') {
    const p=event.payload;
    if(!point(p?.pos)||p.owner?.online!==true||!point(p.owner.pos)||!arrived(p.pos,{...p.owner.pos,r:2}))fail('Please come close so I can confirm returning the collected items.');
    else {m.job.status='done';emit('mc.reply',{text:`I collected ${m.job.cleared} of ${m.job.params.count} blocks.`});}
  }
  return {actions,memory:m};
}
