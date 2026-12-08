// Opt-in pure forestry skill. The host persists returned memory BEFORE dispatch.
// No model, world I/O, hidden block reads, or replay of uncertain mutations.
const copy=v=>JSON.parse(JSON.stringify(v));
const key=p=>`${p.x},${p.y},${p.z}`;
const at=(p,dx=0,dy=0,dz=0)=>({x:p.x+dx,y:p.y+dy,z:p.z+dz});
const same=(a,b)=>a&&b&&['x','y','z'].every(k=>a[k]===b[k]);
const point=p=>p&&Object.keys(p).sort().join(',')==='x,y,z'&&Object.values(p).every(Number.isSafeInteger)&&Math.abs(p.x)<29999980&&Math.abs(p.z)<29999980&&p.y>=-2028&&p.y<=2028;
const inside=(p,c)=>['x','y','z'].every(k=>p[k]>=c.min[k]&&p[k]<=c.max[k]);
const resource=v=>typeof v==='string'&&/^minecraft:[a-z0-9_]+$/.test(v);
const dirt='minecraft:dirt',air='minecraft:air';
const soil=new Set(['dirt','grass_block','podzol','moss_block','rooted_dirt'].map(v=>`minecraft:${v}`));
const species=['oak','spruce','birch','jungle','acacia','dark_oak','cherry'];
const directions=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
const adjacent=p=>directions.map(d=>at(p,...d));
const observations=blocks=>new Map(blocks.map(b=>[key(b.pos),b.block]));
const unsafe=b=>marker(b)||hazard(b);
const trunk=b=>/_(?:log|wood|stem|hyphae)$/.test(b);
const viewOffsets=[[-3,0],[3,0],[0,-3],[0,3],[-3,-3],[3,3],[-3,3],[3,-3]];
const marker=b=>resource(b)&&/(_planks|_slab|_stairs|_door|_trapdoor|torch|glass(?:_pane)?)$/.test(b);
const hazard=b=>/water|lava|chest|barrel|shulker|hopper|furnace/.test(b);
const validBlocks=bs=>Array.isArray(bs)&&bs.length<=4096&&bs.every(b=>point(b?.pos)&&resource(b.block))&&new Set(bs.map(b=>key(b.pos))).size===bs.length;
const inventory=ss=>Array.isArray(ss)&&ss.length<=36&&ss.every(s=>s&&Object.keys(s).sort().join(',')==='count,item'&&resource(s.item)&&Number.isSafeInteger(s.count)&&s.count>0&&s.count<=64);
const changed=(e,p,from,to)=>Array.isArray(e?.changed)&&e.changed.length===1&&same(e.changed[0]?.pos,p)&&e.changed[0].from===from&&e.changed[0].to===to;
const required=['mc.query','mc.goto','mc.dig','mc.place','mc.pickup','mc.stop'];
function validContext(c) {
  return c&&point(c.pos)&&point(c.claim?.min)&&point(c.claim?.max)&&['x','y','z'].every(k=>c.claim.min[k]<=c.claim.max[k])&&inside(c.pos,c.claim)
    &&Number.isSafeInteger(c.inventorySlots)&&c.inventorySlots>=1&&c.inventorySlots<=36
    &&(c.width===undefined||Number.isFinite(c.width)&&c.width>=.4&&c.width<=1.4)
    &&(c.atomicLogGuard===undefined||typeof c.atomicLogGuard==='boolean')
    &&(c.scaffoldCustody===undefined||typeof c.scaffoldCustody==='boolean')
    &&(c.treeCustody===undefined||typeof c.treeCustody==='boolean')
    &&['walk','fly'].includes(c.moves)&&Number.isFinite(c.reach)&&c.reach>=3&&c.reach<=4&&Array.isArray(c.ops)&&required.every(op=>c.ops.includes(op));
}
// Positive, local heuristic, not a provenance oracle. A hidden/omitted log is
// never declared air. Only selected, positively observed logs enter the cut set.
export function forestryTree(blocks,base,claim) {
  if(!validBlocks(blocks)||!point(base)||!claim)return null;
  const map=observations(blocks),log=map.get(key(base));
  const type=species.find(s=>log===`minecraft:${s}_log`);
  if(!type||!soil.has(map.get(key(at(base,0,-1)))))return null;
  const logs=[],todo=[base],seen=new Set();
  while(todo.length) {
    const p=todo.pop(),k=key(p);if(seen.has(k))continue;seen.add(k);
    if(map.get(k)!==log)continue;
    if(!inside(p,claim)||logs.length>=96||p.y<base.y||p.y>base.y+15)return null;
    if(adjacent(p).some(q=>{
      const block=map.get(key(q));
      return block===undefined||unsafe(block)||(trunk(block)&&block!==log);
    }))return null;
    logs.push(p);todo.push(...adjacent(p));
  }
  const roots=logs.filter(p=>p.y===base.y);
  if(![1,4].includes(roots.length))return null;
  const minX=Math.min(...roots.map(p=>p.x)),minZ=Math.min(...roots.map(p=>p.z));
  if(roots.length===4&&(!['spruce','jungle','dark_oak'].includes(type)||roots.some(p=>p.x>minX+1||p.z>minZ+1)))return null;
  for(const p of roots) {
    if(!inside(at(p,0,-1),claim)||!soil.has(map.get(key(at(p,0,-1))))||map.get(key(at(p,0,1)))!==log)return null;
    // At a claim edge an omitted neighboring column could be the rest of a
    // 2x2 trunk. Do not silently downgrade that partial tree to a single one.
    if(['spruce','jungle','dark_oak'].includes(type)&&directions.filter(d=>d[1]===0).some(d=>!inside(at(p,...d),claim)))return null;
    let y=p.y;while(map.get(key({x:p.x,y,z:p.z}))===log)y++;
    if(!adjacent({x:p.x,y:y-1,z:p.z}).some(q=>map.get(key(q))===`minecraft:${type}_leaves`))return null;
  }
  // Reject detached/branch-only constructions: every selected log must be in a
  // contiguous trunk column. Branched crowns are conservatively unsupported.
  if(logs.some(p=>!roots.some(r=>r.x===p.x&&r.z===p.z)
    ||p.y>base.y&&map.get(key(at(p,0,-1)))!==log))return null;
  return {species:type,log,sapling:`minecraft:${type}_sapling`,rootSoils:Object.fromEntries(roots.map(p=>[key(p),map.get(key(at(p,0,-1)))])),roots:roots.sort((a,b)=>a.x-b.x||a.z-b.z),logs:logs.sort((a,b)=>b.y-a.y||a.x-b.x||a.z-b.z)};
}
export function initialForestryMemory(body) {
  if(typeof body!=='string'||!body)throw TypeError('body required');
  return {version:1,body,sequence:0,context:null,job:null,inFlight:null,stop:null,available:true,seenJobs:[]};
}
export function forestryStep(event,memory) {
  const m=copy(memory),actions=[];
  const emit=(kind,payload)=>{const a={body:m.body,kind,correlation_id:`${m.body}:forestry:${++m.sequence}`,payload:copy(payload)};actions.push(a);return a;};
  const rememberUncertain=(a,phase)=>{
    const j=m.job;
    if(j.uncertain&&j.uncertain.correlation_id!==a.correlation_id){
      const retained=j.unresolved_effects??=[];
      if(!retained.some(v=>v.correlation_id===j.uncertain.correlation_id))retained.push(copy(j.uncertain));
    }
    j.uncertain={...copy(a),phase};
  };
  const halt=reason=>{
    if(!m.job)return;
    if(m.inFlight&&['mc.dig','mc.place','mc.pickup'].includes(m.inFlight.kind))rememberUncertain(m.inFlight,m.job.phase);
    m.job.status='needs-help';m.job.reason=reason;if(!m.stop&&m.available)m.stop=emit('mc.stop',{});
  };
  const send=(kind,payload,phase)=>{
    const j=m.job;
    // Keep a small reserve for reconciliation and scaffold removal on failure.
    const limit=phase.startsWith('cleanup-')||phase==='recover'?924:900;
    if(++j.steps>limit){halt('action-limit');return;}
    if(['mc.goto','mc.dig','mc.place'].includes(kind)&&!inside(payload,m.context.claim)){halt('not-in-claim');return;}
    j.phase=phase;m.inFlight=emit(kind,payload);return true;
  };
  const query=phase=>send('mc.query',{what:'nearest_blocks'},phase);
  const inv=phase=>send('mc.query',{what:'inventory'},phase);
  const reachable=(p,from=m.job.pos)=>{
    // Receipts floor position: bound every point of that cell, not its corner.
    const worst=['x','y','z'].reduce((n,k)=>n+Math.max(Math.abs(from[k]-(p[k]+.5)),Math.abs(from[k]+1-(p[k]+.5)))**2,0);
    return worst<=m.context.reach**2;
  };
  const supported=(map,allowScaffold=true)=>{
    const j=m.job,p=at(j.pos,0,-1),block=map.get(key(p));
    return m.context.moves==='fly'||inside(p,m.context.claim)&&soil.has(block)
      &&(allowScaffold||!j.pillar_blocks.some(b=>same(b.pos,p)));
  };
  const go=(p,phase)=>send('mc.goto',{...p,r:1},phase);
  const finish=()=>{const j=m.job;if(j.pillar_blocks.length||j.uncertain||j.unresolved_effects?.length){halt('pending-cleanup');return;}j.status=j.intent==='run'?'done':j.intent==='cancel'?'cancelled':'paused';j.phase='settled';if(j.status!=='paused')m.needsContext=true;};
  const eligibleScaffold=()=>m.job.pillar_blocks.filter(b=>b.state==='placed'
    &&!(m.job.cleanupSkipped??[]).includes(key(b.pos))
    &&!m.job.pillar_blocks.some(other=>same(other.pos,at(b.pos,0,1))));
  const cleanup=()=>{
    const j=m.job;
    if(eligibleScaffold().length) {
      query('cleanup-scan');return;
    }
    if(j.pillar_blocks.length||j.uncertain||j.unresolved_effects?.length||j.cleanupOnly){
      j.status='needs-help';j.reason=j.cleanupReason??'pending-cleanup';return;
    }
    if(j.intent!=='run'){finish();return;}
    if(j.afterCleanup&&j.remaining.length&&j.coverageVerified) {
      j.afterCleanup=false;j.cleanupApproached=false;j.scaffold=copy(j.scaffoldPlan);j.vantage=copy(j.vantagePlan);
      inv('supplies');return;
    }
    if(j.pickupComplete)inv('plant-supplies');else send('mc.pickup',{},'pickup');
  };
  // Each proof starts afresh, merging only positively observed cells. The
  // newest observation of a cell wins. No observation survives a stop or cut.
  const observe=phase=>{
    m.job.proof={blocks:{},attempted:[],origin:copy(m.job.pos)};
    query(phase);
  };
  const anotherView=(phase,target)=>{
    const j=m.job,proof=j.proof,map=observations(Object.values(proof.blocks));
    const trunkType=map.get(key(j.base));
    const crown=phase==='discover'&&trunkType&&trunk(trunkType)
      ?Object.values(proof.blocks).reduce((y,b)=>b.block===trunkType&&Math.abs(b.pos.x-j.base.x)<=1
        &&Math.abs(b.pos.z-j.base.z)<=1&&b.pos.y<=j.base.y+15?Math.max(y,b.pos.y):y,target.y)
      :target.y;
    const goals=viewOffsets.flatMap(([x,z])=>m.context.moves==='fly'
      ?[at({...target,y:crown},x,1,z),at({...target,y:crown},x,4,z)]
      :[at(j.base,x,0,z),at(j.base,x,-1,z)]);
    // Walk toward observed surface cells when the ideal lookout's support is
    // occluded. Never invent ground under a fixed tour coordinate.
    if(m.context.moves==='walk') {
      const surfaces=Object.values(proof.blocks).filter(b=>soil.has(b.block))
        .map(b=>at(b.pos,0,1)).filter(p=>p.y>=j.base.y-1&&p.y<=j.base.y
          &&Math.hypot(p.x-j.base.x,p.z-j.base.z)>=2
          &&Math.hypot(p.x-j.base.x,p.z-j.base.z)<=7);
      const cost=p=>Math.min(...goals.map(g=>Math.abs(g.x-p.x)+Math.abs(g.y-p.y)+Math.abs(g.z-p.z)));
      surfaces.sort((a,b)=>cost(a)-cost(b)||a.x-b.x||a.z-b.z);
      goals.push(...surfaces);
    }
    const goal=goals.find(p=>inside(p,m.context.claim)&&!same(p,j.pos)
      &&!proof.attempted.includes(key(p))
      &&(m.context.moves==='fly'||soil.has(map.get(key(at(p,0,-1))))
        &&[p,at(p,0,1)].every(q=>!map.has(key(q))||map.get(key(q))===air)));
    if(!goal||proof.attempted.length>=8)return false;
    proof.attempted.push(key(goal));
    go(goal,phase==='discover'?'discover-view':'cut-view');
    return true;
  };
  const plan=(blocks,tree,origin)=>{
    const j=m.job;
    if(m.context.atomicLogGuard!==true){halt('atomic-log-guard-required');return;}
    j.tree=tree;j.coverageVerified=false;j.suppliesVerified=false;j.remaining=copy(tree.logs);j.replant=copy(tree.roots);
    const map=new Map(blocks.map(b=>[key(b.pos),b.block]));
    // Three-block, two-step scaffold, NOT jump/place at occupied feet. Every
    // ascent is one block, every placement has a solid bottom support.
    // Trees beyond this bounded platform's reach are refused BEFORE cutting.
    j.ground=copy(origin);j.scaffold=[];
    if(tree.logs.every(p=>reachable(p)))j.ground=copy(j.pos);
    else if(!tree.logs.every(p=>reachable(p,origin))) {
      if(m.context.moves==='fly') {
        const top=at(tree.roots[0],-1,Math.max(...tree.logs.map(p=>p.y))-j.base.y);
        if(!inside(top,m.context.claim)){halt('tree-too-tall');return;}j.vantage=top;
      } else {
        if(m.context.scaffoldCustody!==true){halt('exclusive-scaffold-custody-required');return;}
        const root=tree.roots[0],wide=(m.context.width??.6)>1;
        const low=at(root,wide?-3:-2,0,wide?1:0),high=at(root,wide?-2:-1),top=at(high,0,1);
        const ground=wide?at(root,-3,0,-2):at(low,-1),vantage=at(high,0,2);
        j.wide=wide;j.approach=wide?at(vantage,1):vantage;
        j.groundApproach=wide?at(ground,1,0,1):ground;
        if([low,high,ground].some(p=>!map.has(key(at(p,0,-1))))) {
          if(!anotherView('discover',j.base))halt('scaffold-soil-unobserved');
          return;
        }
        if(![low,high,top,ground,j.groundApproach,vantage,j.approach,at(vantage,0,1),...(wide?[at(root,-4),at(top,0,0,-1)]:[])].every(p=>inside(p,m.context.claim))
          ||![low,high,ground].every(p=>soil.has(map.get(key(at(p,0,-1)))))
          ||[low,high,top,...(wide?[at(top,0,0,-1)]:[]),at(low,0,1),vantage,at(vantage,0,1)].some(p=>map.has(key(p))&&map.get(key(p))!==air)
          ||!tree.logs.every(p=>reachable(p,vantage))){halt('no-bounded-scaffold');return;}
        j.ground=ground;j.vantage=vantage;j.scaffold=wide?[low,high,top,at(top,0,0,-1)]:[low,high,top];
      }
    }
    j.coverageVerified=true;j.proof=null;
    j.scaffoldPlan=copy(j.scaffold);j.vantagePlan=j.vantage?copy(j.vantage):null;
    inv('supplies');
  };
  const next=()=>{
    const j=m.job;
    if(j.intent!=='run'){cleanup();return;}
    if(!j.coverageVerified){halt('tree-coverage-unverified');return;}
    if(!j.suppliesVerified){inv('supplies');return;}
    if(j.scaffold.length) {
      if(m.context.scaffoldCustody!==true){halt('scaffold-custody-lost');return;}
      const p=j.scaffold[0];
      // Intent is durable before placement is dispatched. Only an exact placed
      // receipt promotes it to owned dirt eligible for automatic cleanup.
      if(!reachable(p)){halt('scaffold-out-of-reach');return;}
      if(send('mc.place',{...p,block:dirt,face:j.wide&&j.scaffold.length===1?'north':'top'},'pillar-place'))j.pillar_blocks.push({pos:copy(p),state:'pending'});
      return;
    }
    if(j.remaining.length){
      const target=j.remaining[0];
      if(!reachable(target)){
        const goal=m.context.moves==='fly'?at(target,-1):j.approach??j.vantage??j.ground;
        go(goal,'cut-arrival');return;
      }
      observe('cut-scan');return;
    }
    cleanup();
  };
  const sow=blocks=>{
    const j=m.job,p=j.replant[0];if(!p){finish();return;}
    if(!j.inventory.some(s=>s.item===j.tree.sapling&&s.count>0)){j.replant=[];finish();return;}
    if(m.context.treeCustody!==true){halt('exclusive-tree-custody-required');return;}
    const map=new Map(blocks.map(b=>[key(b.pos),b.block]));
    if(!map.has(key(at(p,0,-1)))&&!j.plantApproached&&j.replantStance) {
      j.plantApproached=true;go(j.replantStance,'plant-arrival');return;
    }
    if(map.get(key(at(p,0,-1)))!==j.tree.rootSoils?.[key(p)]){halt('original-soil-changed');return;}
    // mc.place itself requires air and an actual carried matching item. Never
    // dig a replacement block to make replanting succeed.
    if(map.has(key(p))&&map.get(key(p))!==air){halt('replant-cell-occupied');return;}
    if(!reachable(p)||same(j.pos,p)||!supported(map)) {
      if(j.plantApproached){halt('replant-out-of-reach');return;}
      j.plantApproached=true;
      const minX=Math.min(...j.tree.roots.map(r=>r.x));
      go(at(p,p.x===minX?-1:1),'plant-arrival');return;
    }
    send('mc.place',{...p,block:j.tree.sapling,face:'top'},'plant');
  };
  if(event?.body!==m.body)return {actions,memory:m};
  const j=m.job;
  if(event.kind==='body.gone') {
    if(j&&!['done','cancelled'].includes(j.status)){
      if(m.inFlight&&['mc.dig','mc.place','mc.pickup'].includes(m.inFlight.kind))rememberUncertain(m.inFlight,j.phase);
      j.status='needs-help';j.reason='body-gone';j.pos=null;j.proof=null;
    }
    m.available=false;m.retired=true;m.inFlight=null;m.stop=null;
    return {actions,memory:m};
  }
  if(m.retired)return {actions,memory:m};
  if(event.kind==='forestry.context') {
    if((!j||['done','cancelled'].includes(j.status)&&!j.pillar_blocks.length&&!j.uncertain)
      &&!m.inFlight&&!m.stop&&validContext(event.payload)){m.context=copy(event.payload);m.needsContext=false;m.available=true;}
  } else if(event.kind==='job.start') {
    const p=event.payload;
    if(!m.context||m.needsContext||!m.available||m.inFlight||m.stop||j&&!['done','cancelled'].includes(j.status)||j?.pillar_blocks.length
      ||p?.kind!=='forestry'||typeof p.id!=='string'||!p.id||m.seenJobs.includes(p.id)||!point(p.params?.base)||!inside(p.params.base,m.context.claim))return {actions,memory:m};
    m.seenJobs.push(p.id);m.job={id:p.id,kind:'forestry',base:copy(p.params.base),pos:copy(m.context.pos),status:'running',intent:'run',steps:0,pillar_blocks:[],uncertain:null,planted:0};observe('discover');
  } else if(event.kind==='forestry.custody_lost') {
    // The trusted host must fence competing writers BEFORE they can replace a
    // scaffold cell. Material equality is not a block-identity/ownership proof.
    if(m.context){m.context.scaffoldCustody=false;m.context.treeCustody=false;}m.needsContext=true;
    if(!j||['done','cancelled'].includes(j.status))return {actions,memory:m};
    j.custodyLost=true;
    for(const b of j.pillar_blocks)b.state='custody-lost';
    j.cleanupOnly=true;j.cleanupReason='scaffold-custody-lost';halt('scaffold-custody-lost');
  } else if(event.kind==='transport.lost'&&(!j||['done','cancelled'].includes(j.status))){
    m.available=false;
  } else if(['job.pause','job.cancel','transport.lost'].includes(event.kind)&&j&&!['done','cancelled'].includes(j.status)) {
    j.intent=j.intent==='cancel'||event.kind==='job.cancel'?'cancel':event.kind==='job.pause'?'pause':j.intent;
    // Trusted host disposition only: the named action was durably removed
    // from its unsent queue and could never have reached a native endpoint.
    const unsent=m.inFlight&&event.payload?.undispatched===m.inFlight.correlation_id;
    if(unsent&&j.phase==='pillar-place')j.pillar_blocks=j.pillar_blocks.filter(b=>!same(b.pos,m.inFlight.payload));
    if(!unsent&&m.inFlight&&['mc.dig','mc.place','mc.pickup'].includes(m.inFlight.kind))rememberUncertain(m.inFlight,j.phase);
    j.status='interrupted';j.pos=null;j.proof=null;m.inFlight=null;
    if(event.kind==='transport.lost'){m.available=false;m.stop=null;}
    else if(!m.stop&&m.available)m.stop=emit('mc.stop',{});
  } else if(event.kind==='job.resume'&&j&&!m.retired&&!j.custodyLost&&['interrupted','paused','needs-help'].includes(j.status)&&!m.stop) {
    // A trusted fresh-session host reattaches the SAME body only after its
    // former dispatch queue is discarded. No old action is ever re-emitted.
    if(event.payload?.pos!==undefined&&(!point(event.payload.pos)||!inside(event.payload.pos,m.context.claim)))return {actions,memory:m};
    m.available=true;j.status='recovering';
    j.cleanupOnly=false;j.cleanupReason=null;j.cleanupSkipped=[];
    if(j.intent==='pause')j.intent='run';m.stop=emit('mc.stop',{});
  } else if(event.kind==='mc.state'&&j) {
    const bs=event.payload?.scan,p=event.payload?.pos;
    if(j.phase==='post-stop-position'&&m.available&&!m.stop&&j.status==='interrupted'
      &&point(p)&&inside(p,m.context.claim)) {
      j.pos=copy(p);j.status='running';
      query('recover');
    } else if(validBlocks(bs)&&m.inFlight?.kind==='mc.dig'&&j.phase==='cut'
      &&bs.some(b=>unsafe(b.block)&&adjacent(m.inFlight.payload).some(p=>same(p,b.pos))))halt('build-marker-appeared');
  } else if(event.kind==='mc.result') {
    const r=event.payload,e=r?.evidence,a=m.inFlight;
    if(m.stop&&event.correlation_id===m.stop.correlation_id) {
      if(r?.status==='done'&&r.code==='stopped') {
        m.stop=null;m.inFlight=null;j.proof=null;
        const failed=j.status==='needs-help';
        if(j.uncertain?.kind==='mc.place'||failed){
          j.cleanupOnly=true;j.cleanupReason=j.uncertain?.kind==='mc.place'?'uncertain-placement':j.reason;
        }
        // A rejected removal is skipped for this cleanup pass. A failed
        // stance or scan gives us no safe basis for another cleanup action.
        if(failed&&(!eligibleScaffold().length||j.steps>=924
          ||['cleanup-scan','cleanup-arrival'].includes(j.phase)))return {actions,memory:m};
        if(failed&&j.tree)j.afterCleanup=true;
        j.cleanupApproached=false;j.plantApproached=false;
        j.pos=null;j.status='interrupted';j.phase='post-stop-position';
      } else {
        m.stop=null;m.inFlight=null;j.pos=null;j.status='needs-help';j.reason=r?.code??'unconfirmed-stop';
      }
    } else if(a&&event.correlation_id===a.correlation_id&&j?.status==='running'&&!m.stop) {
      m.inFlight=null;
      if(a.kind==='mc.pickup'&&r?.code==='no_item'&&['rejected','failed'].includes(r.status)){j.pickupComplete=true;inv('plant-supplies');}
      else if(r?.status!=='done'||r.code!==({'mc.query':'queried','mc.goto':'arrived','mc.dig':'broken','mc.place':'placed','mc.pickup':'picked_up'})[a.kind]) {
        if(r?.status==='rejected'){
          if(j.phase==='pillar-place')j.pillar_blocks=j.pillar_blocks.filter(b=>!same(b.pos,a.payload));
          if(j.phase==='cleanup-dig')(j.cleanupSkipped??=[]).push(key(a.payload));
        } else if(['mc.place','mc.dig','mc.pickup'].includes(a.kind)){
          rememberUncertain(a,j.phase);
          if(j.phase==='cleanup-dig')j.pillar_blocks.find(b=>same(b.pos,a.payload)).state='uncertain-removal';
        }
        halt(r?.code??'unconfirmed-result');
      } else if(a.kind==='mc.query') {
        if(e?.what!==a.payload.what){halt('invalid-query');}
        else if(e.what==='inventory') {
          if(!inventory(e.inventory)||e.inventory.length>m.context.inventorySlots){halt('invalid-inventory');}
          else {j.inventory=copy(e.inventory);
            if(j.phase==='supplies') {
              if(j.scaffold.length&&j.inventory.filter(s=>s.item===dirt).reduce((n,s)=>n+s.count,0)<j.scaffold.length)halt('need-plain-dirt');
              // Reserve empty slots for ALL remaining logs while keeping the
              // original dirt/sapling slots for scaffold recovery. Do not
              // assume opaque carried stacks can merge with plain log drops.
              else if(j.inventory.length+Math.ceil(j.remaining.length/64)>m.context.inventorySlots)halt('need-inventory-room');
              else {j.suppliesVerified=true;if(j.scaffold.length)go(j.groundApproach??j.ground,'scaffold-arrival');else next();}
            } else query('plant-scan');
          }
        } else if(!validBlocks(e.blocks)||e.blocks.length>256){halt('invalid-blocks');}
        else if(j.phase==='scaffold-stance'){
          if(!supported(observations(e.blocks)))halt('unsupported-scaffold-stance');else next();
        } else if(j.phase==='discover'||j.phase==='cut-scan'){
          const proof=j.proof??={blocks:{},attempted:[],origin:copy(j.pos)};
          for(const block of e.blocks)proof.blocks[key(block.pos)]=block;
          const blocks=Object.values(proof.blocks);
          if(j.phase==='discover'){
            const tree=forestryTree(blocks,j.base,m.context.claim);
            if(tree){const origin=j.proof.origin;plan(blocks,tree,origin);}
            else if(!anotherView('discover',j.base))halt('not-a-natural-tree');
          } else if(!j.coverageVerified)halt('tree-coverage-unverified');
          else {
            const p=j.remaining[0],map=observations(blocks),current=observations(e.blocks);
            const neighbors=adjacent(p);
            const unsafeNeighbor=neighbors.some(q=>{
              const block=map.get(key(q));
              const expected=j.remaining.some(log=>same(log,q));
              return unsafe(block)||(expected?block!==undefined&&block!==j.tree.log:trunk(block));
            });
            if(unsafeNeighbor){halt('cut-target-not-safe');}
            else if(neighbors.some(q=>!map.has(key(q)))){
              if(!anotherView('cut-scan',p))halt('cut-target-not-safe');
            } else if(current.get(key(p))===j.tree.log&&reachable(p)&&!same(j.pos,p)&&supported(current)){
              j.proof=null;send('mc.dig',{...p,expectedBlock:j.tree.log},'cut');
            } else if(!proof.returning&&!same(j.pos,proof.origin)){
              proof.returning=true;go(same(proof.origin,j.vantage)?j.approach??proof.origin:proof.origin,'cut-view');
            } else halt('cut-target-not-safe');
          }
        }
        else if(j.phase==='recover') {
          if(j.uncertain?.kind==='mc.pickup') {
            // Untargeted pickup has no cell evidence that can reconcile it.
            // Retain its native identity; never collect again under a new ID.
            j.cleanupOnly=true;j.cleanupReason='unconfirmed-pickup';cleanup();return {actions,memory:m};
          }
          if(!j.coverageVerified) {
            if(j.cleanupOnly)cleanup();else if(j.intent==='run')observe('discover');else finish();
            return {actions,memory:m};
          }
          if(j.uncertain) {
            if(j.uncertain.kind==='mc.place'){
              const p=j.uncertain.payload,b=e.blocks.find(b=>same(b.pos,p));
              // Stop has fenced all prior native work. Explicit air discharges
              // a physical obligation, without claiming an unseen place failed.
              if(b?.block===air){
                j.pillar_blocks=j.pillar_blocks.filter(v=>!same(v.pos,p));
                j.uncertain=null;j.cleanupOnly=false;j.cleanupReason=null;
                // The unconfirmed place was never consumed from the plan.
              } else {j.cleanupOnly=true;j.cleanupReason='uncertain-placement';cleanup();return {actions,memory:m};}
            }
          }
          if(j.uncertain) {
            if(j.uncertain.phase==='cleanup-dig'){
              const entry=j.pillar_blocks.find(v=>same(v.pos,j.uncertain.payload));
              if(entry)entry.state='uncertain-removal';
            }
            const p=j.uncertain.payload,b=e.blocks.find(b=>same(b.pos,p));
            // Omission is NOT air. Require explicit current evidence or retain
            // uncertainty; the reference adapter may need owner assistance.
            if(!b||![air,p.expectedBlock].includes(b.block)) {
              j.cleanupOnly=true;j.cleanupReason=j.uncertain.phase==='cleanup-dig'?'unconfirmed-removal':'unconfirmed-cut';
              cleanup();return {actions,memory:m};
            }
            if(b.block===air) {
              if(j.uncertain.phase==='cleanup-dig')j.pillar_blocks=j.pillar_blocks.filter(q=>!same(q.pos,p));
              else j.remaining=j.remaining.filter(q=>!same(q,p));
            } else if(j.uncertain.phase==='cleanup-dig'){
              // Matching dirt could be a replacement after a committed dig.
              j.cleanupOnly=true;j.cleanupReason='unconfirmed-removal';cleanup();return {actions,memory:m};
            } else if(m.context.treeCustody!==true){
              // Material equality alone cannot distinguish a replacement log
              // from an original cut that did not commit. Never replay it.
              j.cleanupOnly=true;j.cleanupReason='unconfirmed-cut';cleanup();return {actions,memory:m};
            }
            j.uncertain=null;
          }
          if(j.unresolved_effects?.length){j.cleanupOnly=true;j.cleanupReason='unconfirmed-effects';}
          if(j.cleanupOnly){cleanup();}
          else if(j.intent==='run') {
            // A new-session stop and a fresh read fence every reused support.
            // Reuse confirmed scaffold, not its old action queue; rebuilding
            // would needlessly spend another three blocks on each disconnect.
            if(j.pillar_blocks.some(b=>b.state!=='placed'||e.blocks.some(v=>same(v.pos,b.pos)&&v.block!==dirt)))halt('pillar-not-confirmed-dirt');
            else if(j.pillar_blocks.some(b=>!e.blocks.some(v=>same(v.pos,b.pos)&&v.block===dirt))){
              // A platform occludes its own lower supports from the top. Do
              // not reuse unobserved footing or mistake omission for loss.
              // Descend and remove each confirmed block on fresh evidence,
              // then rebuild only after all cleanup receipts are confirmed.
              j.afterCleanup=true;j.scaffold=[];j.vantage=null;cleanup();
            }
            else if(j.scaffold.length) {
              // Interrupted preflight/approach cannot authorize a placement.
              // Partial platforms are cleaned before rebuilding from ground.
              if(j.pillar_blocks.length){j.afterCleanup=true;j.scaffold=[];j.vantage=null;cleanup();}
              else inv('supplies');
            }
            else if(j.afterCleanup||!j.remaining.length)cleanup();else next();
          } else {j.scaffold=[];j.vantage=null;j.afterCleanup=true;cleanup();}
        } else if(j.phase==='cleanup-scan') {
          const map=observations(e.blocks);
          const safeStance=supported(map,false)
            &&!j.pillar_blocks.some(b=>b.pos.x===j.pos.x&&b.pos.z===j.pos.z&&b.pos.y<=j.pos.y);
          const b=safeStance&&eligibleScaffold().findLast(v=>!same(v.pos,j.pos)&&reachable(v.pos)&&map.get(key(v.pos))===dirt);
          if(b)send('mc.dig',{...b.pos,expectedBlock:dirt},'cleanup-dig');
          else if(!j.cleanupApproached&&!same(j.pos,j.ground)){
            j.cleanupApproached=true;go(j.wide?at(j.base,-3):j.groundApproach??j.ground,'cleanup-arrival');
          } else halt('pillar-not-confirmed-dirt');
        } else if(j.phase==='plant-scan')sow(e.blocks);
      } else if(a.kind==='mc.goto') {
        if(!point(e?.pos)||!inside(e.pos,m.context.claim)){halt('unconfirmed-arrival');}
        else {j.pos=copy(e.pos);
          if(j.phase==='cleanup-arrival')query('cleanup-scan');
          else if(j.phase==='plant-arrival')query('plant-scan');
          else if(j.phase==='discover-view')query('discover');
          else if(j.phase==='cut-view')query('cut-scan');
          else if(j.phase==='cut-arrival'){
            if(!reachable(j.remaining[0]))halt('cut-target-not-safe');else observe('cut-scan');
          } else query('scaffold-stance');
        }
      } else if(a.kind==='mc.place') {
        const from=e?.changed?.[0]?.from;
        if(![air,'minecraft:cave_air','minecraft:void_air'].includes(from)||!changed(e,a.payload,from,a.payload.block)){rememberUncertain(a,j.phase);halt('unconfirmed-place');}
        else if(j.phase==='pillar-place') {
          j.pillar_blocks.at(-1).state='placed';j.scaffold.shift();
          // First rise to the low step, then place the higher block from it.
          if(j.wide&&j.pillar_blocks.length===1)go(at(j.base,-4),'scaffold-arrival');
          else if(j.wide&&j.pillar_blocks.length===3)go(at(j.base,-3),'scaffold-arrival');
          else if(!j.wide&&j.pillar_blocks.length===2)go(at(j.pillar_blocks[0].pos,0,1),'scaffold-step');else next();
        } else {j.planted++;j.plantApproached=false;j.replant.shift();inv('plant-supplies');}
      } else if(a.kind==='mc.dig') {
        if(!changed(e,a.payload,a.payload.expectedBlock,air)){
          rememberUncertain(a,j.phase);
          if(j.phase==='cleanup-dig')j.pillar_blocks.find(b=>same(b.pos,a.payload)).state='uncertain-removal';
          halt('unconfirmed-dig');
        }
        else if(j.phase==='cleanup-dig'){j.pillar_blocks=j.pillar_blocks.filter(b=>!same(b.pos,a.payload));cleanup();}
        else {j.remaining.shift();if(!j.remaining.length)j.replantStance=copy(j.pos);next();}
      } else if(a.kind==='mc.pickup') {
        if(!resource(e?.item)||!Number.isSafeInteger(e?.count)||e.count<=0){rememberUncertain(a,j.phase);halt('invalid-pickup');}
        else {j.pickupComplete=true;inv('plant-supplies');}
      }
    }
  }
  return {actions,memory:m};
}
