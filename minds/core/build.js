// Pure build controller; its host serializes receipts and supplies job.tick polls.
import { expandBuild, buildPosition, buildBlock, cellKey, cell } from './build-shapes.js';
import {inClaim,walkAccess,validBuildContext} from './build-access.js';
import {validSurvey,prepareSurveyBuild} from './build-survey.js';
const copy = v => JSON.parse(JSON.stringify(v));
const canonical = v => Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : v && typeof v==='object'
  ? `{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v);
const actionKey = a => canonical({kind:a.kind,payload:a.payload});
const same = (a,b) => a?.item===b?.item && a?.count===b?.count;
const positive = n => Number.isSafeInteger(n)&&n>0&&n<=64;
const inventoryStack = h => h && typeof h==='object' && !Array.isArray(h) && Object.keys(h).sort().join(',')==='count,item' && typeof h.item==='string' && /^minecraft:[a-z0-9_]{1,128}$/.test(h.item) && positive(h.count);
const stack = h => inventoryStack(h) && buildBlock(h.item);
const heldCopy = h => h ? {item:h.item,count:h.count} : null;
// Existing terrain need not be in the intentionally narrow placement palette.
// Conservative known solid supports; unknown blocks need owner help. The
// adapter remains authoritative and atomically validates support at mc.place.
const terrainSupport = b => buildBlock(b) || ['bedrock','sandstone','red_sandstone','obsidian','crying_obsidian','granite','diorite','andesite','tuff','calcite','end_stone','basalt','blackstone','sand','red_sand','gravel','terracotta','clay','snow_block','packed_ice','blue_ice'].some(n=>b===`minecraft:${n}`);
const supported = (p,blocks) => blocks.some(b=>terrainSupport(b.block) && Math.abs(b.pos.x-p.x)+Math.abs(b.pos.y-p.y)+Math.abs(b.pos.z-p.z)===1);
const arrived = (p,g,r) => {
  if(!point(p)||!Object.values(p).every(Number.isSafeInteger))return false;
  const d=['x','y','z'].map(k=>Math.max(p[k]-g[k],g[k]-(p[k]+1),0));
  const squared=d.reduce((n,v)=>n+v*v,0);
  return squared<r*r || (squared===r*r&&['x','y','z'].every(k=>g[k]<p[k]+1));
};
const point = p => p && ['x','y','z'].every(k=>Number.isFinite(p[k]));
const materialCodes = ['no_item','not_a_container','target_changed'];
const codes = {'mc.query':'queried','mc.goto':'arrived','mc.take':'taken','mc.place':'placed','mc.store':'stored','mc.view_container':'container_viewed','mc.stop':'stopped','mc.reply':'shown'};
export function buildStep(event,memory) {
  const m=copy(memory), actions=[];
  let interpreting=null;
  const emit=(kind,payload)=>{
    const action={kind,body:m.body,correlation_id:m.buildSession
      ? `${m.body}:build:${m.buildSession}:${++m.sequence}` : `${m.body}:${++m.sequence}`,payload:copy(payload)};
    const expected={status:'done',code:codes[kind]};
    m.history.push({action:copy(action),expected}); actions.push(action);
    return {action,expected};
  };
  const dispatch=(kind,payload,phase)=>{
    if(m.banned.includes(actionKey({kind,payload}))) {stop({code:'banned_action'},false,{kind,payload});return;}
    m.job.phase=phase;m.inFlight=emit(kind,payload);
  };
  const reply=text=>emit('mc.reply',{text});
  const remaining=()=>m.job.placements.filter(p=>!m.job.completed.includes(cellKey(p)));
  const missing=()=>{
    const j=m.job, pending=remaining(), next=pending.find(p=>cellKey(p)===cellKey(j.target??{}))
      ?? pending.find(p=>p.y===pending[0]?.y && p.block===j.held?.item) ?? pending[0];
    return {block:next.block,count:remaining().filter(p=>p.block===next.block).length-(j.held?.item===next.block?j.held.count:0)};
  };
  const waitMaterial=()=>{
    const j=m.job;j.status='waiting-material';
    if(!j.missingReported) {const need=missing();j.missingReported=true;reply(`Build needs ${Math.max(1,need.count)} ${need.block}. Restock the source chest; I will continue.`);}
  };
  const stop=(reason,waiting=false,failed=m.inFlight?.action??interpreting)=>{
    const j=m.job;
    if(!waiting && failed) {const k=actionKey(failed);if(!m.banned.includes(k))m.banned.push(k);}
    j.failure=copy(reason);j.status=waiting?'stopping-material':'needs-help';
    m.stop=emit('mc.stop',{});
    if(!waiting && !j.helpReported){j.helpReported=true;reply('Build stopped safely. Please check the route, support and destination. Held items are preserved.');}
  };
  const approach=(target,phase)=>{
    const c=m.buildContext;
    if(c?.moves==='walk') {
      const p=walkAccess(target,c,m.job.pos,phase==='source');
      if(!p)stop({code:'no_ground_access'},false,null);
      else dispatch('mc.goto',{...p,r:1},phase);
    } else {
      const x=phase==='target'&&c?.moves==='fly'&&Number.isInteger(m.teamFlightX)?m.teamFlightX:target.x;
      dispatch('mc.goto',{...cell(target),x,y:m.job.cruiseY,r:1},`${phase}-high`);
    }
  };
  const approachSource=()=>approach(m.job.source,'source');
  const inspectNext=()=>{
    const j=m.job, pending=remaining(), next=pending.find(p=>cellKey(p)===cellKey(j.target??{}))
      ?? pending.find(p=>p.y===pending[0]?.y && p.block===j.held?.item) ?? pending[0];
    if(!next) {
      if(!j.creative && j.held) approachSource();
      else {j.status='done';j.phase='done';reply(`Build complete: ${j.completed.length} / ${j.placements.length} cells verified.`);}
      return;
    }
    j.target=next;
    approach(next,'target');
  };
  const load=items=>{
    const j=m.job, need=missing();
    if(!Array.isArray(items)||items.length>54 || new Set(items.map(s=>s?.slot)).size!==items.length
      || !items.every(s=>s && Object.keys(s).sort().join(',')==='count,item,slot' && Number.isSafeInteger(s.slot)&&s.slot>=0&&s.slot<54 && typeof s.item==='string' && positive(s.count))) {stop({code:'invalid_container_evidence'});return;}
    const available=items.filter(s=>s.item===need.block).reduce((n,s)=>n+s.count,0);
    if(!available){waitMaterial();return;}
    j.status='running';
    dispatch('mc.take',{...j.source,item:need.block,count:Math.min(64,available,need.count)},'take');
  };
  if(event?.body!==m.body) return {actions,memory:m};
  // Trusted host metadata, not an action/wire field or model-controlled input.
  // Bind it when admitting the job; later context cannot rewrite its age/claim.
  if(event.kind==='build.survey') {
    if(m.available&&!m.inFlight&&!m.stop&&!m.model&&!m.recovery
      && (!m.job||['done','stopped','needs-help'].includes(m.job.status)))
      m.buildSurvey=validSurvey(event.payload)?copy(event.payload):null;
    return {actions,memory:m};
  }
  if(event.kind==='build.context') {
    const p=event.payload;
    if(m.available&&!m.inFlight&&!m.stop&&!m.model&&!m.recovery && !['running','waiting-material','stopping-material'].includes(m.job?.status)
      && p && Object.keys(p).sort().join(',')==='claimRevision,createdAtMs'
      && Number.isSafeInteger(p.createdAtMs)&&p.createdAtMs>=0
      && typeof p.claimRevision==='string'&&p.claimRevision.length>0&&p.claimRevision.length<=128)
      m.buildRecoveryContext=copy(p);
    if(m.available&&!m.inFlight&&!m.stop&&!m.model&&!m.recovery
      && !['running','waiting-material','stopping-material'].includes(m.job?.status)&&validBuildContext(p)) {
      m.buildContext=copy(p);m.buildPos=copy(p.pos);
    }
    return {actions,memory:m};
  }
  if(event.kind==='body.appeared' && m.job?.kind==='build' && !m.buildTerminal
    && (m.resumeEligible || m.recovery || ['running','waiting-material','stopping-material'].includes(m.job.status))) {
    const p=event.payload;
    // Never let malformed admission reopen the old work stream.
    if(!p || Object.keys(p).sort().join(',')!=='claimRevision,maxAgeMs,nowMs,session'
      || typeof p.session!=='string'||!/^[A-Za-z0-9_-]{1,32}$/.test(p.session)
      || !Number.isSafeInteger(p.nowMs)||p.nowMs<0||!Number.isSafeInteger(p.maxAgeMs)||p.maxAgeMs<0
      || typeof p.claimRevision!=='string'||!p.claimRevision||p.claimRevision.length>128) {
      m.recovery={phase:'invalid-context'};return {actions,memory:m};
    }
    if((m.buildSessions??[]).includes(p.session))return {actions,memory:m};
    if((m.buildSessions??[]).length>=128) {m.recovery={phase:'session-limit'};return {actions,memory:m};}
    m.buildSessions=[...(m.buildSessions??[]),p.session];m.buildSession=p.session;
    const binding=m.job.recoveryBinding;
    // The landed reconnect proof is aerial-only. A walker needs a freshly
    // authenticated ground pose/access map, not its pre-disconnect stance.
    const authorized=binding && m.buildContext?.moves!=='walk' && p.nowMs>=binding.createdAtMs && p.nowMs-binding.createdAtMs<=p.maxAgeMs
      && p.claimRevision===binding.claimRevision;
    m.available=true;m.inFlight=null;m.model=null;m.resumeEligible=false;
    m.recovery={phase:'stop',authorized:!!authorized};
    m.job.status='recovering';m.stop=emit('mc.stop',{});
    return {actions,memory:m};
  }
  if(m.recovery && !['body.gone','transport.disconnected'].includes(event.kind)) {
    if(m.recovery.phase==='stop' && event.kind==='mc.result'
      && event.correlation_id===m.stop?.action.correlation_id
      && event.payload?.status==='done'&&event.payload.code==='stopped') {
      const authorized=m.recovery.authorized;
      m.stop=null;m.inFlight=null;m.recovery=null;
      if(!authorized) {
        m.job.status='needs-help';
        reply('Build recovery needs confirmation: the job age or claim changed. Please check the build and give a new instruction.');
      } else {
        // Forget every cursor/cache/hand prediction. Every cell is inspected anew.
        const j=m.job;
        j.completed=[];j.placed=0;j.skipped=0;j.held=null;j.target=null;j.explored=[];
        j.status='running';j.reconcileInventory=true;
        dispatch('mc.query',{what:'inventory'},'inventory');
      }
    }
    return {actions,memory:m};
  }
  if(['body.gone','transport.disconnected'].includes(event.kind)) {
    m.resumeEligible=event.kind==='transport.disconnected' && !m.buildTerminal
      && (m.resumeEligible || !!m.recovery || ['running','waiting-material','stopping-material'].includes(m.job?.status));
    // body.gone is killed/removed/died/switched_off, never transport loss.
    if(event.kind==='body.gone')m.buildTerminal=true;
    m.recovery=null;
    m.available=false;m.inFlight=null;m.stop=null;m.model=null;if(m.job)m.job.status='stopped';
  } else if(event.kind==='job.start') {
    const p=event.payload;
    if(!m.available||m.inFlight||m.stop||m.model||['running','waiting-material','stopping-material'].includes(m.job?.status)
      || !p||p.kind!=='build'||typeof p.id!=='string'||!p.id||m.seenJobs.includes(p.id)) return {actions,memory:m};
    let placements, surveyed=null;
    const creative=m.buildContext?.creative===true;
    const survey=m.buildSurvey; m.buildSurvey=null; // Job-bound, single-use evidence.
    const needsSurvey=survey?.jobId===p.id || p.params?.origins || p.params?.shape==='road'
      || p.params?.shape && !Object.hasOwn(p.params,'size');
    try {
      if(needsSurvey) {
        if(survey?.jobId!==p.id)throw new TypeError('fresh job-bound survey required');
        surveyed=prepareSurveyBuild(p.params,survey);placements=surveyed.placements;
        if(m.buildContext && canonical(m.buildContext.claim)!==canonical(survey.claim))throw new TypeError('claim mismatch');
      } else placements=expandBuild(p.params,{creative});
    }catch{return {actions,memory:m};}
    const source=p.params.source??null;
    if(m.buildContext && ((source && !inClaim(source,m.buildContext.claim))
      || placements.some(q=>!inClaim(q,m.buildContext.claim)||!m.buildContext.reserved.some(r=>cellKey(r)===cellKey(q)))))return {actions,memory:m};
    m.seenJobs.push(p.id);
    m.job={id:p.id,kind:'build',source:copy(source),placements,cruiseY:Math.max(...(source?[source.y+2]:[]),...placements.map(p=>p.y+2)),completed:[],placed:0,skipped:0,held:null,pos:copy(m.buildPos??m.buildContext?.pos??source),status:'running',phase:'inventory',missingReported:false};
    if(creative)m.job.creative=true;
    if(surveyed)m.job.surveyed=true;
    if(m.buildRecoveryContext&&!surveyed)m.job.recoveryBinding=copy(m.buildRecoveryContext);
    m.resumeEligible=false;
    if(surveyed?.announcement)dispatch('mc.reply',{text:surveyed.announcement},'announce-defaults');
    else dispatch('mc.query',{what:'inventory'},'inventory');
  } else if(event.kind==='job.tick' && m.available && m.job?.status==='waiting-material' && !m.stop && !m.inFlight) {
    // A host timer is a read trigger, never authority to replay a mutation.
    m.job.status='running';approachSource();
  } else if(event.kind==='mc.stuck' && m.inFlight && !m.stop && event.correlation_id===m.inFlight.action.correlation_id) {
    stop({code:'stuck'});
  } else if(event.kind==='mc.result') {
    if(m.stop && event.correlation_id===m.stop.action.correlation_id) {
      if(event.payload?.status==='done'&&event.payload.code==='stopped') {
        m.stop=null;m.inFlight=null;
        if(m.job.status==='stopping-material')waitMaterial();
      } // Failed stop remains a closed barrier.
    } else if(m.inFlight && !m.stop && event.correlation_id===m.inFlight.action.correlation_id && m.job?.status==='running') {
      const a=m.inFlight.action,r=event.payload??{},e=r.evidence,j=m.job,phase=j.phase;
      interpreting=a;
      const h=m.history.find(h=>h.action.correlation_id===a.correlation_id);if(h)h.result=copy(r);
      if(r.status!=='done'||r.code!==codes[a.kind]) {
        if(['view','take'].includes(phase) && materialCodes.includes(r.code))stop({code:r.code},true);
        else stop({code:typeof r.code==='string'?r.code:'invalid_result'});
      } else {
        m.inFlight=null;
        if(phase==='announce-defaults') {
          if(e?.shown!==a.payload.text)stop({code:'dimensions_not_shown'},false,null);
          else dispatch('mc.query',{what:'inventory'},'inventory');
        } else if(a.kind==='mc.goto') {
          const p=a.payload;
          if(arrived(e?.pos,p,p.r)){j.pos=cell(e.pos);m.buildPos=cell(e.pos);}
          // Receipt position is a floored cell; exact arrival is adapter-enforced.
          if(!arrived(e?.pos,p,p.r)) stop({code:'invalid_arrival'});
          else if(phase==='source-high') dispatch('mc.goto',{...j.source,y:j.source.y+1,r:1},'source');
          else if(phase==='target-high') {
            // Descend in the shared design's central flight corridor, not into
            // the walking worker's edge columns. Legacy flights stay unchanged.
            dispatch('mc.goto',{...cell(j.target),x:Number.isInteger(m.teamFlightX)?p.x:j.target.x,y:j.target.y+(Number.isInteger(m.teamFlightX)?2:1),r:1},'target');
          }
          else if(phase==='source') {
            if(j.held) dispatch('mc.store',{...cell(j.source),item:j.held.item,count:j.held.count},'unload');
            else if(!remaining().length)inspectNext();
            else dispatch('mc.view_container',j.source,'view');
          } else if(phase==='departure') inspectNext();
          else dispatch('mc.query',{what:'nearest_blocks'},'inspect');
        } else if(phase==='inventory') {
          if(e?.what!=='inventory'||!Array.isArray(e.inventory)||e.inventory.length>(m.buildContext?.inventory_stacks??1)||!e.inventory.every(inventoryStack))stop({code:'invalid_inventory'});
          else if(j.reconcileInventory&&e.inventory.length>1)stop({code:'multiple_recovery_stacks'},false,null);
          else if(j.creative===true) {
            j.held=e.inventory.length?heldCopy(e.inventory[0]):null;
            delete j.reconcileInventory;inspectNext();
          }
          else if(e.inventory.length) {
            j.held=heldCopy(e.inventory[0]);
            // Survival returns fresh observed material to the source.
            // Never replay an uncertain take/place.
            if(!j.creative && j.reconcileInventory && j.placements.some(p=>p.block===j.held.item)) {
              delete j.reconcileInventory;approachSource();
            } else stop({code:'preexisting_held'},false,null);
          } else {delete j.reconcileInventory;inspectNext();}
        } else if(phase==='inspect') {
          if(e?.what!=='nearest_blocks'||!Array.isArray(e.blocks)||e.blocks.length>256
            || !e.blocks.every(b=>buildPosition(b?.pos)&&typeof b.block==='string')) {stop({code:'invalid_block_evidence'});}
          else {
            const observed=e.blocks.filter(b=>cellKey(b.pos)===cellKey(j.target));
            if(observed.length>1)stop({code:'duplicate_cell_evidence'});
            else if(observed[0]?.block===j.target.block) {j.completed.push(cellKey(j.target));j.explored=[];j.skipped++;inspectNext();}
            else if(observed.length && observed[0].block!=='minecraft:air')stop({code:'occupied_destination'},false,null);
            else if(!supported(j.target,e.blocks)) {
              j.explored=[...(j.explored??[]),cellKey(j.target)];
              const candidates=remaining().filter(p=>!(j.explored.includes(cellKey(p))));
              const next=candidates.find(p=>supported(p,e.blocks))??candidates[0];
              if(!next)stop({code:'no_supported_frontier'},false,null);
              else {j.target=next;approach(next,'target');}
            }
            else if(!j.creative && j.held?.item!==j.target.block)approachSource();
            else dispatch('mc.place',{...cell(j.target),block:j.target.block},'place');
            // Absence is NOT proof of air. mc.place atomically refuses non-air or
            // unsupported targets; never dig to make an unseen target fit.
          }
        } else if(phase==='view')load(e?.items);
        else if(phase==='take') {
          if(e?.item!==a.payload.item||!positive(e.count)||e.count>a.payload.count||(!stack(e.held)||!same(e.held,{item:e.item,count:e.count})))stop({code:'invalid_take_evidence'});
          else {j.held=heldCopy(e.held);if(m.buildContext?.moves==='walk')inspectNext();else dispatch('mc.goto',{...j.source,y:j.cruiseY,r:1},'departure');}
        } else if(phase==='unload') {
          const n=(j.held?.count??0)-(e?.count??0);
          if(e?.item!==j.held?.item||!positive(e.count)||n<0 || (n===0?e.held!==null:(!stack(e.held)||!same(e.held,{item:e.item,count:n}))))stop({code:'invalid_store_evidence'});
          else {j.held=heldCopy(e.held);if(j.held)stop({code:'partial_unload'});else if(remaining().length)dispatch('mc.view_container',j.source,'view');else inspectNext();}
        } else if(phase==='place') {
          const n=j.creative?0:j.held.count-1, change=e?.changed;
          if(!Array.isArray(change)||change.length!==1||!point(change[0]?.pos)||cellKey(change[0].pos)!==cellKey(j.target)
            ||change[0].from!=='minecraft:air'||change[0].to!==j.target.block
            ||(j.creative===true ? (j.held===null?e.held!==null:(!inventoryStack(e.held)||!same(e.held,j.held)))
              : (n===0?e.held!==null:(!stack(e.held)||!same(e.held,{item:j.target.block,count:n})))))stop({code:'invalid_place_evidence'});
          else {j.held=heldCopy(e.held);j.completed.push(cellKey(j.target));j.explored=[];j.placed++;inspectNext();}
        }
      }
    }
  }
  return {actions,memory:m};
}
