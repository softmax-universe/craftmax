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
const marker=b=>resource(b)&&/(_planks|_slab|_stairs|_door|_trapdoor|torch|glass(?:_pane)?)$/.test(b);
const hazard=b=>/water|lava|chest|barrel|shulker|hopper|furnace/.test(b);
const validBlocks=bs=>Array.isArray(bs)&&bs.length<=4096&&bs.every(b=>point(b?.pos)&&resource(b.block))&&new Set(bs.map(b=>key(b.pos))).size===bs.length;
const inventory=ss=>Array.isArray(ss)&&ss.length<=36&&ss.every(s=>s&&Object.keys(s).sort().join(',')==='count,item'&&resource(s.item)&&Number.isSafeInteger(s.count)&&s.count>0&&s.count<=64);
const changed=(e,p,from,to)=>Array.isArray(e?.changed)&&e.changed.length===1&&same(e.changed[0].pos,p)&&e.changed[0].from===from&&e.changed[0].to===to;
const required=['mc.query','mc.goto','mc.dig','mc.place','mc.pickup','mc.stop'];
function validContext(c) {
  return c&&point(c.pos)&&point(c.claim?.min)&&point(c.claim?.max)&&['x','y','z'].every(k=>c.claim.min[k]<=c.claim.max[k])&&inside(c.pos,c.claim)
    &&['walk','fly'].includes(c.moves)&&Number.isFinite(c.reach)&&c.reach>=3&&c.reach<=4&&Array.isArray(c.ops)&&required.every(op=>c.ops.includes(op));
}
// Positive, local heuristic, not a provenance oracle. A hidden/omitted log is
// never declared air. Only selected, positively observed logs enter the cut set.
export function forestryTree(blocks,base,claim) {
  if(!validBlocks(blocks)||!point(base)||!claim)return null;
  const map=new Map(blocks.map(b=>[key(b.pos),b.block])),log=map.get(key(base));
  const type=species.find(s=>log===`minecraft:${s}_log`);
  if(!type||!soil.has(map.get(key(at(base,0,-1)))))return null;
  const logs=[],todo=[base],seen=new Set();
  while(todo.length) {
    const p=todo.pop(),k=key(p);if(seen.has(k))continue;seen.add(k);
    if(map.get(k)!==log)continue;
    if(!inside(p,claim)||logs.length>=96||p.y<base.y||p.y>base.y+15)return null;
    if(adjacent(p).some(q=>marker(map.get(key(q)))||hazard(map.get(key(q)))))return null;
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
  if(logs.some(p=>!roots.some(r=>r.x===p.x&&r.z===p.z)))return null;
  return {species:type,log,sapling:`minecraft:${type}_sapling`,roots:roots.sort((a,b)=>a.x-b.x||a.z-b.z),logs:logs.sort((a,b)=>b.y-a.y||a.x-b.x||a.z-b.z)};
}
export function initialForestryMemory(body) {
  if(typeof body!=='string'||!body)throw TypeError('body required');
  return {version:1,body,sequence:0,context:null,job:null,inFlight:null,stop:null,available:true,seenJobs:[]};
}
export function forestryStep(event,memory) {
  const m=copy(memory),actions=[];
  const emit=(kind,payload)=>{const a={body:m.body,kind,correlation_id:`${m.body}:forestry:${++m.sequence}`,payload:copy(payload)};actions.push(a);return a;};
  const halt=reason=>{
    if(!m.job)return;
    if(m.inFlight&&['mc.dig','mc.place'].includes(m.inFlight.kind))m.job.uncertain={...copy(m.inFlight),phase:m.job.phase};
    m.job.status='needs-help';m.job.reason=reason;if(!m.stop&&m.available)m.stop=emit('mc.stop',{});
  };
  const send=(kind,payload,phase)=>{
    const j=m.job;if(++j.steps>900){halt('action-limit');return;}
    if(['mc.goto','mc.dig','mc.place'].includes(kind)&&!inside(payload,m.context.claim)){halt('not-in-claim');return;}
    j.phase=phase;m.inFlight=emit(kind,payload);
  };
  const query=phase=>send('mc.query',{what:'nearest_blocks'},phase);
  const inv=phase=>send('mc.query',{what:'inventory'},phase);
  const reachable=(p,from=m.job.pos)=>{
    // Receipts floor position: bound every point of that cell, not its corner.
    const worst=['x','y','z'].reduce((n,k)=>n+Math.max(Math.abs(from[k]-(p[k]+.5)),Math.abs(from[k]+1-(p[k]+.5)))**2,0);
    return worst<=m.context.reach**2;
  };
  const go=(p,phase)=>send('mc.goto',{...p,r:1},phase);
  const finish=()=>{const j=m.job;if(j.pillar_blocks.length||j.uncertain){halt('pending-cleanup');return;}j.status=j.intent==='run'?'done':j.intent==='cancel'?'cancelled':'paused';j.phase='settled';};
  const cleanup=()=>{
    const j=m.job;
    if(j.pillar_blocks.some(b=>b.state==='placed')) {
      // Descend to the original ground before dismantling. This two-high
      // scaffold is wholly reachable there; never dig a block under the body.
      if(!same(j.pos,j.ground)){go(j.ground,'cleanup-arrival');return;}
      query('cleanup-scan');return;
    }
    if(j.pillar_blocks.length||j.cleanupOnly){halt(j.cleanupReason??'uncertain-placement');return;}
    if(j.intent!=='run'){finish();return;}
    if(j.afterCleanup&&j.remaining.length) {
      j.afterCleanup=false;j.scaffold=copy(j.scaffoldPlan);j.vantage=copy(j.vantagePlan);
      inv('supplies');return;
    }
    send('mc.pickup',{},'pickup');
  };
  const plan=blocks=>{
    const j=m.job,tree=forestryTree(blocks,j.base,m.context.claim);
    if(!tree){halt('not-a-natural-tree');return;}
    j.tree=tree;j.remaining=copy(tree.logs);j.replant=copy(tree.roots);
    const map=new Map(blocks.map(b=>[key(b.pos),b.block]));
    // Three-block, two-step scaffold, NOT jump/place at occupied feet. Every
    // ascent is one block, every placement has a solid bottom support.
    // Trees beyond this bounded platform's reach are refused BEFORE cutting.
    j.ground=copy(j.pos);j.scaffold=[];
    if(!tree.logs.every(p=>reachable(p))) {
      if(m.context.moves==='fly') {
        const top=at(tree.roots[0],-1,Math.max(...tree.logs.map(p=>p.y))-j.base.y);
        if(!inside(top,m.context.claim)){halt('tree-too-tall');return;}j.vantage=top;
      } else {
        const root=tree.roots[0],low=at(root,-2),high=at(root,-1),top=at(high,0,1);
        const ground=at(low,-1),vantage=at(high,0,2);
        if(![low,high,top,ground,vantage,at(vantage,0,1)].every(p=>inside(p,m.context.claim))
          ||![low,high,ground].every(p=>soil.has(map.get(key(at(p,0,-1)))))
          ||[low,high,top,at(low,0,1),vantage,at(vantage,0,1)].some(p=>map.has(key(p))&&map.get(key(p))!==air)
          ||!tree.logs.every(p=>reachable(p,vantage))){halt('no-bounded-scaffold');return;}
        j.ground=ground;j.vantage=vantage;j.scaffold=[low,high,top];
      }
    }
    j.scaffoldPlan=copy(j.scaffold);j.vantagePlan=j.vantage?copy(j.vantage):null;
    inv('supplies');
  };
  const next=()=>{
    const j=m.job;
    if(j.intent!=='run'){cleanup();return;}
    if(j.scaffold.length) {
      const p=j.scaffold[0];
      // Intent is durable before placement is dispatched. Only an exact placed
      // receipt promotes it to owned dirt eligible for automatic cleanup.
      j.pillar_blocks.push({pos:copy(p),state:'pending'});
      send('mc.place',{...p,block:dirt,face:'top'},'pillar-place');return;
    }
    if(m.context.moves==='fly'&&j.remaining.length) {
      const goal=at(j.remaining[0],-1);
      if(!same(j.pos,goal)){go(goal,'cut-arrival');return;}
    } else if(j.vantage&&!same(j.pos,j.vantage)){go(j.vantage,'cut-arrival');return;}
    if(j.remaining.length){query('cut-scan');return;}
    cleanup();
  };
  const sow=blocks=>{
    const j=m.job,p=j.replant[0];if(!p){finish();return;}
    if(!j.inventory.some(s=>s.item===j.tree.sapling&&s.count>0)){j.replant=[];finish();return;}
    const map=new Map(blocks.map(b=>[key(b.pos),b.block]));
    if(!soil.has(map.get(key(at(p,0,-1))))){halt('original-soil-changed');return;}
    // mc.place itself requires air and an actual carried matching item. Never
    // dig a replacement block to make replanting succeed.
    if(map.has(key(p))&&map.get(key(p))!==air){halt('replant-cell-occupied');return;}
    if(!reachable(p)) {
      const minX=Math.min(...j.tree.roots.map(r=>r.x));
      go(at(p,p.x===minX?-1:1),'plant-arrival');return;
    }
    send('mc.place',{...p,block:j.tree.sapling,face:'top'},'plant');
  };
  if(event?.body!==m.body)return {actions,memory:m};
  const j=m.job;
  if(event.kind==='forestry.context') {
    if(!j&&!m.inFlight&&!m.stop&&validContext(event.payload))m.context=copy(event.payload);
  } else if(event.kind==='job.start') {
    const p=event.payload;
    if(!m.context||!m.available||m.inFlight||m.stop||j&&!['done','cancelled'].includes(j.status)||j?.pillar_blocks.length
      ||p?.kind!=='forestry'||typeof p.id!=='string'||!p.id||m.seenJobs.includes(p.id)||!point(p.params?.base)||!inside(p.params.base,m.context.claim))return {actions,memory:m};
    m.seenJobs.push(p.id);m.job={id:p.id,kind:'forestry',base:copy(p.params.base),pos:copy(m.context.pos),status:'running',intent:'run',steps:0,pillar_blocks:[],uncertain:null,planted:0};query('discover');
  } else if(['job.pause','job.cancel','transport.lost','body.gone'].includes(event.kind)&&j&&!['done','cancelled'].includes(j.status)) {
    j.intent=event.kind==='job.cancel'?'cancel':event.kind==='job.pause'?'pause':j.intent;
    if(m.inFlight&&['mc.dig','mc.place'].includes(m.inFlight.kind))j.uncertain={...copy(m.inFlight),phase:j.phase};
    j.status='interrupted';m.inFlight=null;
    if(['transport.lost','body.gone'].includes(event.kind)){m.available=false;m.stop=null;}
    else if(!m.stop)m.stop=emit('mc.stop',{});
  } else if(event.kind==='job.resume'&&j&&['interrupted','paused','needs-help'].includes(j.status)&&!m.stop) {
    // A trusted fresh-session host reattaches the SAME body only after its
    // former dispatch queue is discarded. No old action is ever re-emitted.
    if(!point(event.payload?.pos)||!inside(event.payload.pos,m.context.claim))return {actions,memory:m};
    m.available=true;j.pos=copy(event.payload.pos);j.status='recovering';
    if(j.intent==='pause')j.intent='run';m.stop=emit('mc.stop',{});
  } else if(event.kind==='mc.state'&&j&&Array.isArray(event.payload?.scan)) {
    const bs=event.payload.scan;
    if(validBlocks(bs)&&m.inFlight?.kind==='mc.dig'&&j.phase==='cut'
      &&bs.some(b=>(marker(b.block)||hazard(b.block))&&adjacent(m.inFlight.payload).some(p=>same(p,b.pos))))halt('build-marker-appeared');
  } else if(event.kind==='mc.result') {
    const r=event.payload,e=r?.evidence,a=m.inFlight;
    if(m.stop&&event.correlation_id===m.stop.correlation_id) {
      if(r?.status==='done'&&r.code==='stopped') {
        m.stop=null;m.inFlight=null;
        if(j.status==='needs-help')return {actions,memory:m};
        // Uncertain placement remains a durable human-cleanup obligation. A
        // fresh dirt observation alone cannot distinguish preexisting dirt.
        if(j.uncertain?.kind==='mc.place') {
          j.status='running';j.cleanupOnly=true;j.cleanupReason='uncertain-placement';cleanup();
          return {actions,memory:m};
        }
        j.status='running';query('recover');
      }
    } else if(a&&event.correlation_id===a.correlation_id&&j?.status==='running'&&!m.stop) {
      m.inFlight=null;
      if(a.kind==='mc.pickup'&&r?.code==='no_item'&&['rejected','failed'].includes(r.status)){inv('plant-supplies');}
      else if(r?.status!=='done'||r.code!==({'mc.query':'queried','mc.goto':'arrived','mc.dig':'broken','mc.place':'placed','mc.pickup':'picked_up'})[a.kind]) {
        if(['mc.place','mc.dig'].includes(a.kind))j.uncertain={...copy(a),phase:j.phase};
        halt(r?.code??'unconfirmed-result');
      } else if(a.kind==='mc.query') {
        if(e?.what!==a.payload.what){halt('invalid-query');}
        else if(e.what==='inventory') {
          if(!inventory(e.inventory)){halt('invalid-inventory');}
          else {j.inventory=copy(e.inventory);
            if(j.phase==='supplies') {
              if(j.scaffold.length&&j.inventory.filter(s=>s.item===dirt).reduce((n,s)=>n+s.count,0)<j.scaffold.length)halt('need-plain-dirt');
              else if(j.scaffold.length)go(j.ground,'scaffold-arrival');else next();
            } else query('plant-scan');
          }
        } else if(!validBlocks(e.blocks)){halt('invalid-blocks');}
        else if(j.phase==='discover')plan(e.blocks);
        else if(j.phase==='recover') {
          if(!j.tree) {
            if(j.intent==='run')query('discover');else finish();
            return {actions,memory:m};
          }
          if(j.uncertain) {
            const p=j.uncertain.payload,b=e.blocks.find(b=>same(b.pos,p));
            // Omission is NOT air. Require explicit current evidence or retain
            // uncertainty; the reference adapter may need owner assistance.
            if(!b||![air,p.expectedBlock].includes(b.block)) {
              if(j.uncertain.phase==='cleanup-dig') {
                const entry=j.pillar_blocks.find(v=>same(v.pos,p));if(entry)entry.state='uncertain-removal';
              }
              j.cleanupOnly=true;j.cleanupReason='unconfirmed-cut';cleanup();return {actions,memory:m};
            }
            if(b.block===air) {
              if(j.uncertain.phase==='cleanup-dig')j.pillar_blocks=j.pillar_blocks.filter(q=>!same(q.pos,p));
              else j.remaining=j.remaining.filter(q=>!same(q,p));
            }
            j.uncertain=null;
          }
          if(j.intent==='run') {
            // A new-session stop and a fresh read fence every reused support.
            // Reuse confirmed scaffold, not its old action queue; rebuilding
            // would needlessly spend another three blocks on each disconnect.
            if(j.pillar_blocks.some(b=>b.state!=='placed'||!e.blocks.some(v=>same(v.pos,b.pos)&&v.block===dirt)))halt('pillar-not-confirmed-dirt');
            else if(j.afterCleanup)cleanup();else next();
          } else {j.scaffold=[];j.vantage=null;j.afterCleanup=true;cleanup();}
        } else if(j.phase==='cut-scan') {
          const p=j.remaining[0],b=e.blocks.find(b=>same(b.pos,p));
          if(!b||b.block!==j.tree.log||!reachable(p)||e.blocks.some(b=>(marker(b.block)||hazard(b.block))&&adjacent(p).some(q=>same(q,b.pos))))halt('cut-target-not-safe');
          else send('mc.dig',{...p,expectedBlock:j.tree.log},'cut');
        } else if(j.phase==='cleanup-scan') {
          const b=j.pillar_blocks.findLast(v=>v.state==='placed'),observed=e.blocks.find(v=>same(v.pos,b.pos));
          if(!reachable(b.pos)||!observed||observed.block!==dirt){halt('pillar-not-confirmed-dirt');}
          else send('mc.dig',{...b.pos,expectedBlock:dirt},'cleanup-dig');
        } else if(j.phase==='plant-scan')sow(e.blocks);
      } else if(a.kind==='mc.goto') {
        if(!point(e?.pos)||!same(e.pos,{x:a.payload.x,y:a.payload.y,z:a.payload.z})){halt('unconfirmed-arrival');}
        else {j.pos=copy(e.pos);
          if(j.phase==='cleanup-arrival')cleanup();
          else if(j.phase==='plant-arrival')query('plant-scan');
          else next();
        }
      } else if(a.kind==='mc.place') {
        if(!changed(e,a.payload,air,a.payload.block)){j.uncertain={...copy(a),phase:j.phase};halt('unconfirmed-place');}
        else if(j.phase==='pillar-place') {
          j.pillar_blocks.at(-1).state='placed';j.scaffold.shift();
          // First rise to the low step, then place the higher block from it.
          if(j.pillar_blocks.length===2)go(at(j.pillar_blocks[0].pos,0,1),'scaffold-step');else next();
        } else {j.planted++;j.replant.shift();inv('plant-supplies');}
      } else if(a.kind==='mc.dig') {
        if(!changed(e,a.payload,a.payload.expectedBlock,air)){j.uncertain={...copy(a),phase:j.phase};halt('unconfirmed-dig');}
        else if(j.phase==='cleanup-dig'){j.pillar_blocks=j.pillar_blocks.filter(b=>!same(b.pos,a.payload));cleanup();}
        else {j.remaining.shift();next();}
      } else if(a.kind==='mc.pickup') {
        if(!resource(e?.item)||!Number.isSafeInteger(e?.count)||e.count<=0)halt('invalid-pickup');
        else inv('plant-supplies');
      }
    }
  }
  return {actions,memory:m};
}
