// Opt-in orchestration only: all effects go through the existing wire session.
import {performance} from 'node:perf_hooks';
import {copy,point,same,manifest,equalManifest,recoveryDrops,penCells,verifyPen,selectOffer,verifyTrade,portalCells,supportedExit} from '../minds/survival/verify.js';
const kinds=['minecraft:overworld','minecraft:the_nether'];
const ok=(r,code)=>r?.status==='done'&&r.code===code;
export function createSurvivalSkills({bodyId,session,observe,capabilities,persist,resumeJob,
  exclusiveRecovery,checkpoint=null,now=()=>performance.now(),wait=ms=>new Promise(r=>setTimeout(r,ms))}) {
  if(typeof bodyId!=='string'||typeof session!=='function'||typeof observe!=='function'||typeof persist!=='function'
    ||!Array.isArray(capabilities))throw new Error('trusted_survival_host_required');
  let state=checkpoint?copy(checkpoint):{version:1,body:bodyId,serial:0,death:null,returnTo:null,pending:null};
  if(state.version!==1||state.body!==bodyId||!Number.isSafeInteger(state.serial)||state.serial<0
    ||!Object.hasOwn(state,'pending')||!Object.hasOwn(state,'death')||!Object.hasOwn(state,'returnTo'))throw new Error('invalid_checkpoint');
  capabilities=[...capabilities];
  let busy=false,fenced=!!state.pending||state.blocked===true,stopped=state.stopped===true,returnCommit=null;
  const retainReturn=()=>{if(returnCommit){state.returnTo=copy(returnCommit);state.returnTo.status='open';returnCommit=null;}};
  const save=async()=>{try{await persist(copy(state));}catch(e){fenced=true;throw e;}};
  const read=async cells=>{
    const f=await observe(cells??[]);
    if(!f||f.body!==bodyId||!f.live||!point(f.pos)||!kinds.includes(f.dimension)||!Number.isSafeInteger(f.sequence))throw new Error('observation_unconfirmed');
    if(f.custody?.confirmed===false||f.custody?.unsupported?.length||f.custody?.cursor)throw new Error('inventory_custody_unsupported');
    manifest(f.inventory);return copy(f);
  };
  const check=ctx=>{if(stopped||fenced)throw new Error('survival_fenced');if(now()>=ctx.end)throw new Error('deadline');};
  async function act(ctx,method,args,code) {
    check(ctx);if(!capabilities.includes(method))throw new Error('unsupported');
    const id=`survival:${++state.serial}`;
    state.pending={id,method,args:copy(args)};await save();check(ctx);
    const current=session();check(ctx);
    // The wire accepts whole seconds only. Never round up into authority beyond
    // the original skill deadline, including time spent awaiting persistence.
    const seconds=Math.min(60,Math.floor((ctx.end-now())/1000));
    if(seconds<1)throw new Error('deadline');
    const r=await current.act({jsonrpc:'2.0',id,method,params:{body:bodyId,args:copy(args),deadline_s:seconds}});
    // An unknown effect is never replayed, including after process restoration.
    if(!ok(r,code)){fenced=true;throw new Error(`action_unconfirmed:${r?.code??'missing'}`);}
    check(ctx);state.pending=null;await save();return r.evidence;
  }
  async function run(required,fn,budget=30000) {
    if(busy)throw new Error('busy');
    if(!Number.isFinite(budget)||budget<1000||budget>60000)throw new Error('invalid_budget');
    if(required.some(op=>!capabilities.includes(op)))throw new Error('unsupported');
    const ctx={end:now()+budget};check(ctx);busy=true;
    try{return await fn(ctx);}catch(e){
      retainReturn();
      fenced=true;state.blocked=true;state.error=String(e.message).slice(0,128);
      try {await session().act({jsonrpc:'2.0',id:`survival-stop:${++state.serial}`,method:'mc.stop',params:{body:bodyId,args:{},deadline_s:5}});} catch {}
      await save();throw e;
    }finally{busy=false;}
  }
  const lease=async death=>{
    if(typeof exclusiveRecovery!=='function')throw new Error('ownership_unconfirmed');
    // This callback is an operator lease validator, never job/planner payload.
    const scope=await exclusiveRecovery(copy(death));
    if(!scope||scope.id!==death.fence)throw new Error('ownership_unconfirmed');return scope;
  };
  const fresh=async(previous,cells)=>{
    const f=await read(cells);
    if(f.sequence<=previous.sequence)throw new Error('stale_observation');return f;
  };
  return Object.freeze({
    checkpoint:()=>copy(state),
    async stop(){
      stopped=true;state.stopped=true;retainReturn();
      const id=`survival-stop:${++state.serial}`;
      // Persist the terminal latch, not just the native Stop receipt. A failed
      // disk write must not suppress immediate native cancellation.
      const results=await Promise.allSettled([save(),Promise.resolve().then(()=>session().act({jsonrpc:'2.0',id,method:'mc.stop',params:{body:bodyId,args:{},deadline_s:5}}))]);
      const failed=results.find(r=>r.status==='rejected');if(failed)throw failed.reason;
    },
    async recordDeath({pos,dimension,inventory,custody=null,job,fence=null}) {
      // Must be called by the lifecycle's last-live capture, not an owner message.
      if(!point(pos)||!kinds.includes(dimension)||(fence!==null&&(typeof fence!=='string'||!fence))
        ||!job||typeof job.id!=='string')throw new Error('death_capture_unconfirmed');
      const d={id:`death:${bodyId}:${++state.serial}`,pos:copy(pos),dimension,inventory:copy(inventory),custody:copy(custody),job:copy(job),fence,status:'open'};
      try {
        d.manifest=manifest(inventory);
        if(custody?.confirmed===false||custody?.unsupported?.length||custody?.cursor)throw new Error('inventory_custody_unsupported');
      } catch(e){d.status='unresolved';d.error=String(e.message);}
      if(state.death&&state.death.status!=='resumed') {
        (state.additionalDeaths??=[]).push(d);state.blocked=true;fenced=true;
      } else state.death=d;
      if(busy){state.blocked=true;fenced=true;}
      // Capturing a death has no pickup authority. Missing/revoked leases must
      // never prevent durable recording of the unresolved obligation.
      await save();
    },
    recover({route=[],budget=30000}={}) {return run(['mc.goto','mc.pickup','mc.query','mc.stop'],async ctx=>{
      const d=state.death;if(!d||d.status!=='open'||!Array.isArray(route)||route.length>32||!route.every(point))throw new Error('recovery_unconfirmed');
      let before=await read();let scope=await lease(d);recoveryDrops(d,before,scope,false);
      for(const p of route) {
        check(ctx);scope=await lease(d);
        // Lease covers the entire swept route, not merely the matching drops.
        if(!['x','y','z'].every(k=>p[k]>=scope.bounds.min[k]&&p[k]<=scope.bounds.max[k])
          ||Math.hypot(p.x-before.pos.x,p.z-before.pos.z)>1||Math.abs(p.y-before.pos.y)>1)throw new Error('unsafe_route');
        const cells=[p,{...p,y:p.y-1},{...p,y:p.y+1}];
        before=await fresh(before,cells);
        if(!supportedExit({...before,pos:p}))throw new Error('unsafe_route');
        recoveryDrops(d,before,await lease(d),false);
        await act(ctx,'mc.goto',{...p,r:1},'arrived');before=await fresh(before,cells);
        if(!same(before.pos,p)||!supportedExit(before))throw new Error('route_arrival_unconfirmed');
        recoveryDrops(d,before,await lease(d),false);
      }
      if(!same(before.pos,d.pos))throw new Error('death_site_unreached');
      // mc.pickup is an all-nearby sweep; do not silently select one entity.
      for(let n=0;n<36 && !equalManifest(manifest(before.inventory),d.manifest);n++) {
        recoveryDrops(d,before,await lease(d));
        await act(ctx,'mc.pickup',{},'picked_up');const after=await fresh(before);
        if(equalManifest(manifest(before.inventory),manifest(after.inventory)))throw new Error('recovery_no_progress');
        recoveryDrops(d,after,await lease(d));before=after;
      }
      if(!equalManifest(manifest(before.inventory),d.manifest))throw new Error('recovery_unreconciled');
      d.status='reconciled';await save();
      if(typeof resumeJob!=='function')throw new Error('resume_host_required');
      check(ctx);await lease(d);check(ctx);
      before=await fresh(before);check(ctx);recoveryDrops(d,before,await lease(d));check(ctx);
      if(!equalManifest(manifest(before.inventory),d.manifest)||!same(before.pos,d.pos))throw new Error('recovery_unreconciled');
      // Persist callback uncertainty too; restoration must not duplicate resume.
      d.status='resuming';await save();check(ctx);await lease(d);check(ctx);
      await resumeJob(copy(d.job),{key:d.id,inventory:copy(before.inventory),pos:copy(before.pos)});
      d.status='resumed';await save();check(ctx);return copy(d);
    },budget);},
    pasture({pen,mob,count=1,breed=false,cap=8,budget=30000}) {return run(['mc.interact',breed?'mc.breed':'mc.feed'],async ctx=>{
      if(!['cow','sheep','chicken'].includes(mob)||!Number.isSafeInteger(count)||count<1||count>8)throw new Error('invalid_care');
      const cells=penCells(pen);let frame=await read(cells);
      const initial=verifyPen(pen,frame,cap,{closed:false});
      // Close before care; do not enter a pen by opening a gate implicitly.
      for(const gate of initial.gates)if(frame.blocks.some(b=>same(b.pos,gate)&&b.open===true))
        await act(ctx,'mc.interact',{...gate,open:false},'interacted');
      frame=await fresh(frame,cells);const current=verifyPen(pen,frame,cap);
      // Feed also induces love mode. Reserve conservatively for EVERY feed or
      // pair operation, across invocations and JSON restoration, before effects.
      // Dimension-wide reservations cannot be bypassed by resizing a pen. This
      // narrow observer cannot prove parentage/cooldown, so only the trusted host
      // may reconcile reservations; elapsed time or no visible baby is no proof.
      const reserved=state.careReservations?.[frame.dimension]??0;
      // Pair feeding can mate with two already-loving animals, not just itself.
      const births=count*(breed?2:1);
      if(!Number.isSafeInteger(reserved)||reserved<0||current.animals.length+reserved+births>cap)throw new Error('population_cap');
      state.careReservations??={};state.careReservations[frame.dimension]=reserved+births;
      await save();check(ctx);
      // Native feed consumes one item; native breed feeds exactly one pair.
      for(let n=0;n<count;n++) {
        check(ctx);frame=await read(cells);const checkPen=verifyPen(pen,frame,cap);
        if(checkPen.animals.length+reserved+births>cap)throw new Error('population_cap');
        await act(ctx,breed?'mc.breed':'mc.feed',{animal:mob},breed?'bred':'fed');
        frame=await fresh(frame,cells);verifyPen(pen,frame,cap);
      }
      // Feeding may leave food selected. Do not issue an empty-hand-only gate
      // interaction when the fresh observation already proves it closed.
      for(const gate of initial.gates)if(frame.blocks.some(b=>same(b.pos,gate)&&b.open===true))
        await act(ctx,'mc.interact',{...gate,open:false},'interacted');
      const final=await read(cells);check(ctx);verifyPen(pen,final,cap);return {cared:count,closed:true};
    },budget);},
    trade({give,get,count=1,budget=30000}) {return run(['mc.trade'],async ctx=>{
      if(!Number.isSafeInteger(count)||count<1||count>8)throw new Error('invalid_trade');
      for(let n=0;n<count;n++) {
        const before=await read(),listed=await act(ctx,'mc.trade',{mode:'list'},'traded');
        const offer=selectOffer(listed.offers,{give,get},before.inventory);
        const unchanged=await fresh(before);
        if(!equalManifest(manifest(before.inventory),manifest(unchanged.inventory)))throw new Error('inventory_changed');
        const e=await act(ctx,'mc.trade',{mode:'buy',index:offer.index,times:1,expected:offer},'traded');
        const after=await fresh(unchanged);check(ctx);verifyTrade(before.inventory,after.inventory,offer,e.delta);
      }
      return {traded:count};
    },budget);},
    buildPortal({origin,axis,budget=60000}) {return run(['mc.place','mc.ignite'],async ctx=>{
      const cells=portalCells(origin,axis),initial=await read([...cells.frame,...cells.interior]);
      if(initial.dimension!=='minecraft:overworld'||state.returnTo)throw new Error('portal_build_refused');
      for(const p of cells.frame) {
        const f=await read([p]),b=f.blocks.find(b=>same(b.pos,p));
        if(b?.block==='minecraft:obsidian')continue;
        if(b?.block!=='minecraft:air')throw new Error('portal_frame_blocked');
        await act(ctx,'mc.place',{...p,block:'minecraft:obsidian'},'placed');
      }
      await act(ctx,'mc.ignite',{...origin,axis},'ignited');
      check(ctx);return {built:true};
    },budget);},
    visitPortal({entry,axis,budget=60000}) {return run(['mc.goto','mc.stop'],async ctx=>{
      const cells=portalCells(entry,axis);let f=await read(cells.interior);
      if(state.returnTo||f.dimension!=='minecraft:overworld'||!cells.interior.every(p=>f.blocks.some(b=>same(b.pos,p)&&b.block==='minecraft:nether_portal')))throw new Error('portal_unconfirmed');
      // Persist the obligation BEFORE entering. No failure path clears it.
      state.returnTo={dimension:f.dimension,pos:copy(f.pos),portal:copy(entry),axis,status:'open'};await save();
      await act(ctx,'mc.goto',{...entry,r:1},'arrived');
      const cross=async expected=>{
        while(true){check(ctx);f=await read();if(f.dimension===expected)break;await wait(50);}
        const feet=[f.pos,{...f.pos,y:f.pos.y-1},{...f.pos,y:f.pos.y+1}];
        f=await read(feet);if(f.dimension!==expected||!supportedExit(f))throw new Error('unsafe_portal_exit');return f;
      };
      f=await cross('minecraft:the_nether');
      const returnEntry=copy(f.pos);
      // Cooldown requires leaving the portal before re-entry. Only witnessed
      // supported neighboring air is eligible, never an invented Nether route.
      const neighbors=[[-1,0],[1,0],[0,-1],[0,1]].map(([x,z])=>({...f.pos,x:f.pos.x+x,z:f.pos.z+z}));
      const view=await read(neighbors.flatMap(p=>[p,{...p,y:p.y-1},{...p,y:p.y+1}]));
      const out=neighbors.find(p=>view.blocks.some(b=>same(b.pos,p)&&b.block==='minecraft:air')&&supportedExit({...view,pos:p}));
      if(!out)throw new Error('return_blocked');
      await act(ctx,'mc.goto',{...out,r:1},'arrived');
      f=await read();if(f.dimension!=='minecraft:the_nether'||!same(f.pos,out))throw new Error('portal_not_exited');
      // Vanilla portal cooldown is 15s; retain one finite total operation budget.
      check(ctx);if(ctx.end-now()<15500)throw new Error('deadline');
      await wait(15500);check(ctx);
      await act(ctx,'mc.goto',{...returnEntry,r:1},'arrived');
      f=await cross('minecraft:overworld');
      const obligation=state.returnTo;
      if(!portalCells(obligation.portal,obligation.axis).interior.some(p=>same(p,f.pos)))throw new Error('wrong_return_portal');
      await act(ctx,'mc.goto',{...obligation.pos,r:1},'arrived');
      f=await read([obligation.pos,{...obligation.pos,y:obligation.pos.y-1},{...obligation.pos,y:obligation.pos.y+1}]);
      check(ctx);
      if(f.dimension!==obligation.dimension||!same(f.pos,obligation.pos)||!supportedExit(f))throw new Error('return_unconfirmed');
      // Cancellation while the completion write is pending restores the open
      // obligation before Stop/error persistence; no late success is reported.
      returnCommit=copy(obligation);state.returnTo=null;
      await save();check(ctx);returnCommit=null;return {returned:true};
    },budget);},
  });
}
