// Opt-in bounded discovery. Traversal evidence is normalized by a trusted host.
const copy = v => JSON.parse(JSON.stringify(v));
const canonical = v => Array.isArray(v) ? `[${v.map(canonical)}]` : v && typeof v==='object'
  ? `{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v);
const actionKey = a => canonical({kind:a.kind,payload:a.payload});
const keys = (v, required, optional = []) => v && typeof v === 'object' && !Array.isArray(v)
  && required.every(k => Object.hasOwn(v,k)) && Object.keys(v).every(k => [...required,...optional].includes(k));
const point = p => keys(p,['x','y','z']) && Object.values(p).every(Number.isSafeInteger)
  && Math.abs(p.x)<=30000000 && Math.abs(p.z)<=30000000 && p.y>=-2047 && p.y<=2046;
const box = b => keys(b,['min','max']) && point(b.min) && point(b.max) && ['x','y','z'].every(k=>b.min[k]<=b.max[k]);
const inside = (p,b) => ['x','y','z'].every(k=>p[k]>=b.min[k] && p[k]<=b.max[k]);
const at = p => `${p.x},${p.y},${p.z}`;
const same = (a,b) => at(a)===at(b);
const integer = (n,min,max) => Number.isSafeInteger(n) && n>=min && n<=max;
const adjacent = (a,b) => Math.abs(a.x-b.x)+Math.abs(a.z-b.z)===1 && Math.abs(a.y-b.y)<=1;
const drops = {dirt:'dirt',cobblestone:'cobblestone',stone:'cobblestone',oak_log:'oak_log',coal_ore:'coal',iron_ore:'raw_iron',copper_ore:'raw_copper',gold_ore:'raw_gold',diamond_ore:'diamond'};
const itemFor = block => block?.startsWith('minecraft:') && drops[block.slice(10)] ? `minecraft:${drops[block.slice(10)]}` : null;
const budget = b => keys(b,['horizontalRadius','verticalRadius','maxReachedPerSegment','maxRetained'])
  && integer(b.horizontalRadius,0,64) && integer(b.verticalRadius,0,32)
  && integer(b.maxReachedPerSegment,1,128) && integer(b.maxRetained,1,256);
const token = s => typeof s==='string' && /^[A-Za-z0-9_-]{1,32}$/.test(s);
const inBounds = (j,p) => point(p) && inside(p,j.bounds)
  && Math.hypot(p.x-j.origin.x,p.z-j.origin.z)<=j.budget.horizontalRadius
  && Math.abs(p.y-j.origin.y)<=j.budget.verticalRadius;
const supportCells = (a,b) => {
  const cells=[];
  // Conservative stair/swept-foot support: keep both endpoint columns and riser.
  for(const p of [a,b]) for(let y=Math.min(a.y,b.y)-1;y<=Math.max(a.y,b.y)-1;y++) cells.push({...p,y});
  return cells;
};
export const returnSupportProtected = (job,p) => job.supports.some(s=>same(s,p));
export function walkedReturnPath(job) {
  const queue=[[at(job.pos)]], seen=new Set(queue[0]);
  while(queue.length) {
    const path=queue.shift(), last=path[path.length-1];
    if(last===at(job.origin)) return path.map(k=>copy(job.nodes.find(p=>at(p)===k)));
    for(const [a,b] of job.edges) {
      const next=a===last?b:b===last?a:null;
      if(next && !seen.has(next)){seen.add(next);queue.push([...path,next]);}
    }
  }
  return null;
}

export function discoveryStep(event,memory) {
  const m=copy(memory), actions=[];
  if(event?.body!==m.body)return {actions,memory:m};
  const emit=(kind,payload)=>{
    const a={kind,body:m.body,correlation_id:`${m.body}:ds:${m.discoverySession}:${++m.sequence}`,payload:copy(payload)};
    actions.push(a);m.history.push({action:copy(a)});return a;
  };
  const block=(code)=>{
    const j=m.job;j.status='needs-help';
    if(m.inFlight && ['action_unconfirmed','walk_unconfirmed','dig_unconfirmed'].includes(code)
      && !m.banned.some(b=>(typeof b==='string'?b:actionKey(b))===actionKey(m.inFlight)))m.banned.push(actionKey(m.inFlight));
    if(j.blocker?.code==='search_exhausted')j.returnBlocker={code};else j.blocker={code};
    m.inFlight=null;
    if(!m.stop)m.stop=emit('mc.stop',{});
  };
  const send=(kind,payload,phase)=>{
    if(m.banned.some(b=>(typeof b==='string'?b:actionKey(b))===actionKey({kind,payload}))){block('action_banned');return;}
    if(++m.job.steps>1024){block('search_exhausted');return;}
    m.job.phase=phase;m.inFlight=emit(kind,payload);
  };
  const query=(what,phase)=>send('mc.query',{what},phase);
  const returnHome=()=>{
    const j=m.job, path=walkedReturnPath(j);
    if(!path){block('return_path_missing');return;}
    if(path.length===1){
      j.status=j.outcome==='found'?'done':'needs-help';
      if(j.outcome!=='found')j.blocker={code:'search_exhausted'};
      return;
    }
    j.returnNext=path[1];send('mc.goto',{...path[1],r:1},'return');
  };
  const next=()=>{
    const j=m.job;
    if(j.picked>=j.params.count){j.outcome='found';returnHome();return;}
    if(j.segmentSpent>=j.budget.maxReachedPerSegment || j.cursor===j.params.waypoints.length){j.outcome='exhausted';j.blocker={code:'search_exhausted'};returnHome();return;}
    const target=j.params.waypoints[j.cursor];
    if(!inBounds(j,target) || !adjacent(j.pos,target)
      || !j.nodes.some(p=>same(p,target)) && j.nodes.length>=j.budget.maxRetained){
      j.outcome='exhausted';j.blocker={code:'search_exhausted'};returnHome();return;
    }
    // Reserve before dispatch. Even an interrupted or uncertain leg is spent.
    j.segmentSpent++;j.totalSpent++;
    send('mc.goto',{...target,r:1},'outbound');
  };
  const inventory = e => e?.what==='inventory' && Array.isArray(e.inventory) && e.inventory.length<=64
    && e.inventory.every(s=>keys(s,['item','count']) && typeof s.item==='string' && integer(s.count,1,64));
  const count = e => e.inventory.filter(s=>s.item===itemFor(m.job.params.block)).reduce((n,s)=>n+s.count,0);
  if(event.kind==='discovery.context') {
    const p=event.payload;
    if(m.available && !m.inFlight && !m.stop && !m.model && !m.recovery && !m.haulRecovery && !m.remainingEligible
      && (!m.job || ['done','stopped','needs-help','unsupported'].includes(m.job.status))
      && keys(p,['claim','pos','budget','revision','session']) && box(p.claim) && point(p.pos) && inside(p.pos,p.claim)
      && budget(p.budget) && token(p.revision) && token(p.session)
      && !(m.discoverySessions??[]).includes(p.session) && (m.discoverySessions??[]).length<128) {
      m.discoveryContext=copy(p);m.discoverySession=p.session;m.discoverySessions=[...(m.discoverySessions??[]),p.session];
    }
    return {actions,memory:m};
  }
  if(event.kind==='job.start') {
    const p=event.payload,c=m.discoveryContext;
    if(!m.available || m.inFlight || m.stop || m.model || !c || m.job && !['done','stopped','needs-help','unsupported'].includes(m.job.status)
      || !keys(p,['id','kind','params']) || p.kind!=='discover' || typeof p.id!=='string' || !p.id || p.id.length>128 || m.seenJobs.includes(p.id)
      || !keys(p.params,['block','count','waypoints']) || !itemFor(p.params.block) || !integer(p.params.count,1,64)
      || !Array.isArray(p.params.waypoints) || p.params.waypoints.length>256 || !p.params.waypoints.every(point))return {actions,memory:m};
    const bounds={min:{},max:{}};
    for(const k of ['x','y','z']){const r=k==='y'?c.budget.verticalRadius:c.budget.horizontalRadius;bounds.min[k]=Math.max(c.claim.min[k],c.pos[k]-r);bounds.max[k]=Math.min(c.claim.max[k],c.pos[k]+r);}
    m.seenJobs.push(p.id);m.discoveryContext=null;
    m.job={...copy(p),origin:copy(c.pos),pos:copy(c.pos),bounds,budget:copy(c.budget),revision:c.revision,
      nodes:[copy(c.pos)],edges:[],supports:[{...c.pos,y:c.pos.y-1}],cursor:0,segmentSpent:0,totalSpent:0,steps:0,picked:0,status:'running'};
    query('inventory','baseline');return {actions,memory:m};
  }
  const j=m.job;
  if(j?.kind!=='discover')return {actions,memory:m};
  if(['body.gone','safety.kill'].includes(event.kind)) {m.available=false;m.discoveryTerminal=true;m.inFlight=null;m.stop=null;j.status='stopped';return {actions,memory:m};}
  if(['job.stop','owner.offline','body.departed','session.closed'].includes(event.kind)
    || event.kind==='mc.state' && event.payload?.owner?.online===false) {
    j.status='stopped';j.returnRequested=false;m.inFlight=null;
    if(m.available && !m.stop)m.stop=emit('mc.stop',{});
    return {actions,memory:m};
  }
  if(event.kind==='mc.stuck' && event.correlation_id===m.inFlight?.correlation_id && j.status==='running') {
    block('action_unconfirmed');return {actions,memory:m};
  }
  if(event.kind==='transport.disconnected') {
    m.available=false;m.inFlight=null;m.stop=null;
    if(['running','recovering'].includes(j.status))j.status='paused';
    return {actions,memory:m};
  }
  if(event.kind==='discovery.resume') {
    const p=event.payload;
    // Never resume an uncertain move/dig; no old outbox replay or budget reset.
    if(m.discoveryTerminal || !['paused','done','needs-help','stopped'].includes(j.status) || !keys(p,['session','revision','pos']) || !token(p.session)
      || (m.discoverySessions??[]).includes(p.session) || (m.discoverySessions??[]).length>=128)return {actions,memory:m};
    m.discoverySessions.push(p.session);m.discoverySession=p.session;m.available=true;
    if(j.status!=='paused') {
      if(!point(p.pos)){m.available=false;return {actions,memory:m};}
      // Rearm an idle route, never restart its old terminal execution.
      j.rearmStatus=j.status;j.status='recovering';m.stop=emit('mc.stop',{});
      return {actions,memory:m};
    }
    if(p.revision!==j.revision || !point(p.pos) || !same(p.pos,j.pos) || !['world','baseline','pickup','return','outbound','before-dig','dig-world'].includes(j.phase)){
      block('resume_unconfirmed');return {actions,memory:m};
    }
    // Movement uncertainty cannot supply a new edge. Stop and retain original graph.
    j.status='recovering';m.stop=emit('mc.stop',{});return {actions,memory:m};
  }
  if(event.kind==='mc.result' && m.stop && event.correlation_id===m.stop.correlation_id) {
    if(event.payload?.status==='done' && event.payload.code==='stopped') {
      m.stop=null;m.inFlight=null;
      if(j.status==='recovering') {
        if(j.rearmStatus){j.status=j.rearmStatus;delete j.rearmStatus;return {actions,memory:m};}
        if(j.phase==='pickup'){block('pickup_unconfirmed');return {actions,memory:m};}
        j.status='running';
        if(j.outcome)returnHome();else query('inventory',j.baseline===undefined?'baseline':'resume-inventory');
      }
    }
    return {actions,memory:m};
  }
  if(!m.available || j.status!=='running' || m.stop)return {actions,memory:m};
  if(event.kind==='discovery.return') {
    j.returnRequested=true;
    if(m.inFlight)return {actions,memory:m};
    j.outcome='exhausted';returnHome();return {actions,memory:m};
  }
  if(event.kind!=='mc.result' || event.correlation_id!==m.inFlight?.correlation_id)return {actions,memory:m};
  const a=m.inFlight,r=event.payload,e=r?.evidence,phase=j.phase;
  if(r?.status!=='done' || r.code!==({'mc.query':'queried','mc.goto':'arrived','mc.dig':'broken'}[a.kind])){block('action_unconfirmed');return {actions,memory:m};}
  m.inFlight=null;
  if(a.kind==='mc.goto') {
    // A plain arrival is not a traversal witness. Host must attach the complete,
    // ordered walked cells from the acknowledged prior pose through final pose.
    const path=e?.walked,target=phase==='return'?j.returnNext:j.params.waypoints[j.cursor];
    if(!point(e?.pos) || !same(e.pos,target) || !Array.isArray(path) || path.length!==2
      || !path.every(point) || !same(path[0],j.pos) || !same(path[1],e.pos) || !adjacent(path[0],path[1])
      || !path.every(p=>inBounds(j,p)) || phase==='return' && !j.edges.some(([u,v])=>u===at(path[0])&&v===at(path[1])||v===at(path[0])&&u===at(path[1]))){block('walk_unconfirmed');return {actions,memory:m};}
    if(!j.nodes.some(p=>same(p,e.pos))) {
      if(j.nodes.length>=j.budget.maxRetained){block('search_exhausted');return {actions,memory:m};}
      j.nodes.push(copy(e.pos));
    }
    if(!j.edges.some(([u,v])=>u===at(path[0])&&v===at(path[1])||v===at(path[0])&&u===at(path[1])))j.edges.push(path.map(at));
    for(const p of supportCells(...path))if(!j.supports.some(s=>same(s,p)))j.supports.push(p);
    j.pos=copy(e.pos);
    if(phase==='return')returnHome();else {j.cursor++;query('nearest_blocks','world');}
  } else if(a.kind==='mc.query' && a.payload.what==='inventory') {
    if(!inventory(e)){block('inventory_unconfirmed');return {actions,memory:m};}
    const n=count(e);
    if(phase==='baseline'){j.baseline=n;j.lastCount=n;query('nearest_blocks','world');}
    else if(phase==='pickup') {
      if(n<=j.lastCount){block('pickup_unconfirmed');return {actions,memory:m};}
      j.picked+=n-j.lastCount;j.lastCount=n;query('nearest_blocks','world');
    } else if(phase==='before-dig') {
      // A pickup while walking is not the result of the next dig.
      j.lastCount=n;query('nearest_blocks','dig-world');
    } else if(n!==j.lastCount){block('inventory_changed');}else query('nearest_blocks','world');
  } else if(a.kind==='mc.query') {
    if(e?.what!=='nearest_blocks' || !Array.isArray(e.blocks) || e.blocks.length>4096
      || !e.blocks.every(b=>keys(b,['pos','block'],['state']) && point(b.pos) && typeof b.block==='string'
        && (!Object.hasOwn(b,'state') || typeof b.state==='string' && b.state.length>=1 && b.state.length<=512))
      || new Set(e.blocks.map(b=>at(b.pos))).size!==e.blocks.length){block('visibility_unconfirmed');return {actions,memory:m};}
    if(j.picked>=j.params.count || j.returnRequested){j.outcome=j.picked>=j.params.count?'found':'exhausted';returnHome();return {actions,memory:m};}
    // Only the fresh visibility-filtered query is authoritative, never caller
    // waypoint names or cached chunk contents. Dig within the current foot cell's
    // conservative reach (no approach based on hidden coordinates).
    const targets=e.blocks.filter(b=>b.block===j.params.block && inBounds(j,b.pos)
      && Math.hypot(b.pos.x-j.pos.x,b.pos.y-j.pos.y,b.pos.z-j.pos.z)<=2);
    const target=targets.find(b=>!returnSupportProtected(j,b.pos));
    if(!target && targets.length){block('return_support_protected');return {actions,memory:m};}
    if(target){
      if(phase!=='dig-world')query('inventory','before-dig');
      else {j.target=copy(target);send('mc.dig',{...target.pos,expectedBlock:target.block},'dig');}
    } else next();
  } else if(a.kind==='mc.dig') {
    if(!Array.isArray(e?.changed) || e.changed.length!==1 || !same(e.changed[0]?.pos??{},j.target.pos)
      || e.changed[0].from!==j.target.block || e.changed[0].to!=='minecraft:air'){block('dig_unconfirmed');return {actions,memory:m};}
    query('inventory','pickup');
  }
  return {actions,memory:m};
}
