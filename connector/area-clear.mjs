// Connector-owned, in-memory whole-region controller. Native clear is the only
// inspection/commit primitive: sparse scans are never evidence of empty cells.
import {randomUUID} from 'node:crypto';
import {nextBatch,creditBatch} from './area-clear-batch.mjs';

const fail=code=>Object.assign(Error(code),{code});
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const keys=(v,allowed)=>object(v)&&Object.keys(v).every(k=>allowed.includes(k));
const axes=['x','y','z'];
const pointSchema={type:'object',additionalProperties:false,required:axes,properties:{
  x:{type:'integer',minimum:-30000000,maximum:30000000},
  y:{type:'integer',minimum:-2048,maximum:2047},
  z:{type:'integer',minimum:-30000000,maximum:30000000}}};
const bodySchema={type:'string',pattern:'^h_[0-9A-Za-z_-]+$',maxLength:72};
const blockPattern='^[a-z0-9_.-]+:[a-z0-9_./-]+$';
const resource=new RegExp(blockPattern);
const point=p=>keys(p,axes)&&axes.every(k=>Number.isInteger(p[k])&&p[k]>=pointSchema.properties[k].minimum&&p[k]<=pointSchema.properties[k].maximum);
const receipt=r=>r?.source==='adapter'&&typeof r.id==='string'&&r.id.length>0&&r.id.length<=256;
const stopped=r=>receipt(r)&&r.result?.status==='done'&&r.result.code==='stopped';
const resolved=c=>c.outcome==='removed'||c.outcome==='skipped';
const pose=p=>object(p)&&axes.every(k=>Number.isFinite(p[k]))&&p.x>=-30000000&&p.x<=30000000&&p.z>=-30000000&&p.z<=30000000;
const local=code=>({source:'local',result:{status:'rejected',code}});
const epoch=v=>typeof v==='string'&&v.length>0&&v.length<=36;
const OPS=['mc.clear_area','mc.stop','mc.query'];

export const clearActuator={name:'mc_clear',description:'Start a connector-owned whole-area clear (not native mc.clear_area). Inclusive min/max, top-down nearest-column order, preserve floor and all blocks not in blocks. Up to 32768 cells above floor. Returns an immediate job ID, NOT completion: poll mc_clear_status; only adapter receipts confirm cells. Native navigation and break time still apply. Transport reconnect pauses, then requires a fresh Stop before bounded current-world reconciliation; no disk-resume claim. mc_stop cancels independently.',
  args:{type:'object',additionalProperties:false,required:['body','min','max','floor','blocks'],properties:{
    body:bodySchema,min:pointSchema,max:pointSchema,floor:{type:'integer',minimum:-2049,maximum:2046},
    blocks:{type:'array',minItems:1,maxItems:16,uniqueItems:true,items:{type:'string',pattern:blockPattern,maxLength:128}},
    deadline_s:{type:'integer',minimum:1,maximum:3600,default:3600}}}};
export const clearSensor={name:'mc_clear_status',description:'Pull whole-area clear progress and up to 64 receipt-linked cell outcomes. source controller is not an adapter receipt. done requires every cell to be confirmed removed/already_air/filtered; not_in_claim is a refusal, never success. pending includes unknown effects. Follow next_cursor; mc_stop must be confirmed before the body slot is released.',
  pull:{args:{type:'object',additionalProperties:false,required:['body','job_id'],properties:{
    body:bodySchema,job_id:{type:'string',maxLength:36},cursor:{type:'integer',minimum:0,maximum:32768,default:0}}}}};
export const supportsClear=route=>Array.isArray(route?.capabilities?.ops)&&OPS.every(op=>route.capabilities.ops.includes(op));

function request(e) {
  if(!keys(e,['body','min','max','floor','blocks','deadline_s'])||typeof e.body!=='string'||(e.body.length>72||!/^h_[0-9A-Za-z_-]+$/.test(e.body))
    ||!point(e.min)||!point(e.max)||axes.some(k=>e.min[k]>e.max[k])
    ||!Number.isInteger(e.floor)||e.floor<e.min.y-1||e.floor>=e.max.y
    ||!Array.isArray(e.blocks)||e.blocks.length<1||e.blocks.length>16||new Set(e.blocks).size!==e.blocks.length
    ||e.blocks.some(b=>typeof b!=='string'||b.length>128||!resource.test(b)))throw fail('invalid');
  const deadline=e.deadline_s??3600;
  if(!Number.isInteger(deadline)||deadline<1||deadline>3600)throw fail('invalid');
  const total=(e.max.x-e.min.x+1)*(e.max.z-e.min.z+1)*(e.max.y-e.floor);
  if(total>32768)throw fail('invalid_region');
  return {...structuredClone(e),deadline_s:deadline};
}
function plan(e,origin) {
  const cells=[];let at=origin;
  for(let y=e.max.y;y>e.floor;y--){
    const remaining=new Map();
    for(let x=e.min.x;x<=e.max.x;x++)for(let z=e.min.z;z<=e.max.z;z++)remaining.set(`${x},${z}`,{x,z});
    const compare=(a,b)=>(a.x-at.x)**2+(a.z-at.z)**2-((b.x-at.x)**2+(b.z-at.z)**2)||a.x-b.x||a.z-b.z;
    while(remaining.size){
      const adjacent=[[at.x,at.z],[at.x-1,at.z],[at.x+1,at.z],[at.x,at.z-1],[at.x,at.z+1]]
        .map(([x,z])=>remaining.get(`${x},${z}`)).filter(Boolean);
      const next=adjacent.length?adjacent.sort(compare)[0]:[...remaining.values()].reduce((a,b)=>compare(a,b)<=0?a:b);
      cells.push({...next,y,outcome:'pending',receipt:null});
      remaining.delete(`${next.x},${next.z}`);at=next;
    }
  }
  return cells;
}

export class AreaClears {
  #connector;#jobs=new Map();#bodies=new Map();#observed=new Map();#closed=false;
  #lane=Promise.resolve();#onStatus;#onNotification;#onEnded;
  constructor(connector,onEnded=()=>{}) {
    this.#onEnded=onEnded;
    this.#connector=connector;
    this.#onStatus=()=>this.#checkRoutes();
    this.#onNotification=e=>this.#notification(e);
    connector.on('status',this.#onStatus);connector.on('notification',this.#onNotification);
  }
  active(body,job_id){const j=this.#bodies.get(body);return j?.active===true&&(job_id===undefined||j.id===job_id);}
  start(envelope, onEnded = this.#onEnded) {
    const e=request(envelope),route=this.#connector.routes.get(e.body);
    if(this.#closed||!supportsClear(route))throw fail('not_found');
    if(this.active(e.body))throw fail('busy');
    if(this.#jobs.size>=128)throw fail('capacity');
    const seen=this.#observed.get(e.body),trusted=seen?.route===route?seen:null;
    if(trusted?.owner?.online===false||route.closed===true)throw fail('authority_revoked');
    if(!epoch(trusted?.owner?.stop_epoch))throw fail('stop_epoch_required');
    const origin=pose(trusted?.pos)?trusted.pos:pose(route.pos)?route.pos:e.min;
    const job={id:randomUUID(),body:e.body,request:e,route,owner:trusted?.owner?.player??route.owner?.player,
      stopEpoch:trusted?.owner?.stop_epoch,
      cells:plan(e,origin),onEnded,active:true,status:'running',code:null,version:0,terminal:false,
      stop_unconfirmed:false,stopTask:null,stopAttempts:0,scopedStopAttempts:0,barrierRoute:null,inflight:null,
      deadline:performance.now()+e.deadline_s*1000};
    job.timer=setTimeout(()=>this.#cancel(job,'deadline'),e.deadline_s*1000);
    job.timer.unref?.();
    this.#jobs.set(job.id,job);this.#bodies.set(job.body,job);
    // Schedule after creating the immediate snapshot; no predicted success.
    const snapshot=this.#snapshot(job);
    queueMicrotask(()=>{void this.#run(job,job.version);});
    return snapshot;
  }
  status(p) {
    if(!keys(p,['body','job_id','cursor']))throw fail('invalid');
    const job=this.#jobs.get(p.job_id);
    if(!job||job.body!==p.body)throw fail('not_found');
    return this.#snapshot(job,p.cursor??0);
  }
  stop(body) {return this.#stop(this.#bodies.get(body),false);}
  stopJob(body,id) {
    const j=this.#bodies.get(body);
    if(j?.id!==id)return Promise.resolve(null);
    // Keep this scope if a route change triggers another barrier for this job.
    j.scopedStop=true;
    return this.#stop(j,true);
  }
  #stop(j,scoped) {
    if(!j?.active)return Promise.resolve(null);
    if(!j.terminal) {
      this.#fence(j);j.terminal=true;j.status='cancelled';j.code='cancelled';
      clearTimeout(j.timer);
    }
    return this.#barrier(j,false,scoped);
  }
  gone(body,terminal=false) {
    const j=this.#bodies.get(body);
    if(!j?.active)return;
    if(terminal){this.#cancel(j,'gone');return;}
    if(j.status==='suspended')return;
    this.#fence(j);j.status=j.terminal?j.status:'suspended';j.stop_unconfirmed=true;
  }
  close() {
    if(this.#closed)return;
    this.#closed=true;
    this.#connector.off('status',this.#onStatus);this.#connector.off('notification',this.#onNotification);
    this.#observed.clear();
    for(const j of this.#jobs.values())if(j.active)this.#cancel(j,'closed');
  }
  #fence(j) {
    j.version++;
    if(j.inflight){for(const cell of j.inflight.batch){cell.outcome='unknown';cell.receipt=null;}j.inflight=null;}
  }
  #cancel(j,code) {
    if(!j.active||j.terminal)return;
    this.#fence(j);j.terminal=true;j.status=code;j.code=code;j.stop_unconfirmed=true;
    clearTimeout(j.timer);
    void this.#barrier(j,false);
  }
  #current(j,version,route) {
    return j.active&&!j.terminal&&!this.#closed&&j.status==='running'&&j.version===version
      &&performance.now()<j.deadline&&this.#connector.routes.get(j.body)===route&&supportsClear(route);
  }
  #checkRoutes() {
    for(const j of this.#bodies.values()) {
      if(!j.active)continue;
      const route=this.#connector.routes.get(j.body);
      if(j.status==='running'&&route!==j.route)this.gone(j.body,false);
      if(route&&route!==j.route&&(j.status==='suspended'||j.terminal))this.#fresh(j,route);
    }
    for(const [body,seen] of this.#observed)if(this.#connector.routes.get(body)!==seen.route)this.#observed.delete(body);
  }
  #notification({server,message}={}) {
    if(!message?.params)return;
    const {method,params:p}=message,route=this.#connector.routes.get(p.body);
    if(method==='body.gone'){this.#observed.delete(p.body);this.gone(p.body,true);return;}
    if(!route||route.server!==server)return;
    const old=this.#observed.get(p.body),j=this.#bodies.get(p.body);
    if(method==='body.stopped') {
      if(p.data?.reason!=='owner_stop'||!epoch(p.data.stop_epoch))return;
      this.#observed.set(p.body,{...(old?.route===route?old:{}),route,
        owner:{...(old?.route===route?old.owner:{}),stop_epoch:p.data.stop_epoch}});
      if(j?.active&&!j.terminal)this.#cancel(j,'owner_stopped');
      // A scoped watchdog Stop that lost the race to an owner Stop under the old epoch is
      // superseded: the adapter stopped this body, so the fenced job holds nothing.
      else this.#supersedeScoped(j);
      return;
    }
    if(method==='body.appeared') {
      this.#observed.set(p.body,{route,pos:structuredClone(p.data?.pos),owner:structuredClone(p.data?.owner)});
      if(!j?.active)return;
      if(j.stopEpoch!==undefined&&p.data?.owner?.stop_epoch!==j.stopEpoch){if(!Object.hasOwn(p.data?.owner??{},'stop_epoch')||!this.#supersedeScoped(j))this.#cancel(j,'owner_stopped');return;}
      j.stopEpoch??=p.data?.owner?.stop_epoch;
      if(p.data?.owner?.online===false||j.owner&&p.data?.owner?.player!==j.owner){this.#cancel(j,'authority_revoked');return;}
      j.owner??=p.data?.owner?.player;
      // An unsolicited presence replacement is not transport recovery.
      if(j.status==='running'&&route!==j.route){this.#cancel(j,'presence_changed');return;}
      if(j.status==='suspended'||j.terminal)this.#fresh(j,route);
    } else if(method==='mc.state') {
      this.#observed.set(p.body,{route,pos:structuredClone(p.data?.pos),owner:{...(old?.route===route?old.owner:{}),...p.data?.owner}});
      if(j?.active&&p.data?.owner?.online===false)this.#cancel(j,'authority_revoked');
      else if(j?.active&&Object.hasOwn(p.data?.owner??{},'stop_epoch')) {
        if(j.stopEpoch!==undefined&&p.data.owner.stop_epoch!==j.stopEpoch)this.#cancel(j,'owner_stopped');
        else if(epoch(p.data.owner.stop_epoch))j.stopEpoch??=p.data.owner.stop_epoch;
      }
    }
  }
  // A scoped watchdog Stop whose epoch was superseded by an owner Stop (seen live or on
  // reappearance after an offline Stop) can never confirm; the owner's Stop freed the body.
  #supersedeScoped(j) {
    if(!(j?.active&&j.terminal&&j.scopedStop&&j.stop_unconfirmed))return false;
    j.stop_unconfirmed=false;j.active=false;clearTimeout(j.timer);this.#ended(j);return true;
  }
  #fresh(j,route) {
    if(j.barrierRoute===route||j.stopTask&&j.stopRoute===route||!j.active||this.#closed||!j.terminal&&route===j.route)return;
    if(!supportsClear(route)||route.closed===true){this.#cancel(j,'authority_revoked');return;}
    if(performance.now()>=j.deadline&&!j.terminal){this.#cancel(j,'deadline');return;}
    j.barrierRoute=route;
    // The barrier binds the CURRENT route, never the disconnected generation.
    void this.#barrier(j,!j.terminal);
  }
  #barrier(j,resume,scoped=j.scopedStop===true) {
    j.stop_unconfirmed=true;
    const route=this.#connector.routes.get(j.body);
    if(j.stopTask&&j.stopRoute===route&&j.stopScoped===scoped)return j.stopTask;
    if(!route)return Promise.resolve(local('disconnected'));
    const attempts=scoped?'scopedStopAttempts':'stopAttempts';
    if(j[attempts]>=8)return Promise.resolve(local('capacity'));
    j[attempts]++;
    const version=j.version;
    j.stopRoute=route;
    j.stopScoped=scoped;
    const args=scoped?{owner_stop_epoch:j.stopEpoch}:{};
    const task=Promise.resolve().then(()=>this.#connector.act('mc.stop',j.body,args, {
      deadline_s:Math.min(10,this.#connector.servers.get(route.server)?.hello?.limits?.deadline_s_max??60),safetyStop:true,admit:()=>j.active&&this.#connector.routes.get(j.body)===route
    })).catch(()=>local('uncertain')).then(outcome=>{
      if(!stopped(outcome)||this.#connector.routes.get(j.body)!==route||!j.active)return outcome;
      // Explicit cancellation can supersede an in-flight recovery barrier.
      j.stop_unconfirmed=false;
      if(j.terminal||this.#closed||performance.now()>=j.deadline) {
        if(!j.terminal){j.terminal=true;j.status='deadline';j.code='deadline';}
        j.active=false;clearTimeout(j.timer);this.#ended(j);
      } else if(resume&&j.version===version) {
        j.route=route;j.status='running';j.code=null;
        queueMicrotask(()=>{void this.#run(j,j.version);});
      }
      return outcome;
    }).finally(()=>{if(j.stopTask===task)j.stopTask=null;});
    j.stopTask=task;
    return task;
  }
  async #deliver(j,batch,version,route) {
    // Serialize sends (not held receipts) across all jobs. Stop bypasses the
    // lane. Every wake re-reads route, server and pace state, including after a
    // clock callback or another body's action has consumed the endpoint budget.
    let release;
    const previous=this.#lane;
    this.#lane=new Promise(r=>{release=r;});
    await previous;
    try {
      for(;;) {
        if(!this.#current(j,version,route))return local('superseded');
        const s=this.#connector.servers.get(route.server);
        if(!s||s.ready===false)return local('disconnected');
        const now=this.#connector.options.now();
        const wait=Math.max(0,(s.lastSend??-Infinity)+(s.connectionGap??0)-now,(s.bodyNext?.get(j.body)??-Infinity)-now);
        if(!this.#current(j,version,route))return local('superseded');
        if(wait>0){await new Promise(r=>setTimeout(r,Math.min(100,Math.ceil(wait)+1)));continue;}
        const cell=batch[0],last=batch.at(-1);
        j.inflight={batch,version};
        const pending=this.#connector.act('mc.clear_area',j.body,{
          x:cell.x,y:cell.y,z:cell.z,x2:last.x,y2:last.y,z2:last.z,blocks:[...j.request.blocks]
        },{deadline_s:Math.max(1,Math.min(60,s.hello?.limits?.deadline_s_max??60,Math.ceil((j.deadline-performance.now())/1000))),
          admit:()=>this.#current(j,version,route)});
        // Connector's non-text act dispatches synchronously up to send custody.
        // Do not hold the send lane for a receipt, which may be lost forever.
        return pending.then(outcome=>{
          // Cancellation fences continuation, not a current native cancellation
          // receipt proving an already committed prefix. Never accept late done,
          // disconnected/replaced routes, or receipts after a successor job.
          const r=outcome?.result;
          if(j.terminal&&j.version===version+1&&this.#bodies.get(j.body)===j
            &&this.#connector.routes.get(j.body)===route&&receipt(outcome)
            &&(['owner_stopped','cancelled'].includes(j.status)&&r?.status==='cancelled'&&r.code==='stopped'
              ||j.status==='deadline'&&r?.status==='timed_out'&&r.code==='deadline'))
            creditBatch(batch,outcome,j.request.blocks);
          return outcome;
        });
      }
    } finally {release();}
  }
  async #run(j,version) {
    const route=j.route;
    try {
      for(let index=0;index<j.cells.length;index++) {
        const cell=j.cells[index];
        if(!this.#current(j,version,route))return;
        if(resolved(cell))continue;
        const batch=nextBatch(j.cells,index,route.capabilities.creative===true);
        let outcome;
        // Local paced means certified no-send; fresh attempts are allowed. A
        // transport uncertainty, on the other hand, never enters this retry loop.
        do {
          outcome=await this.#deliver(j,batch,version,route);
          if(!this.#current(j,version,route))return;
          if(outcome?.source==='local'&&outcome.result?.code==='paced') {
            j.inflight=null;
            await new Promise(r=>setTimeout(r,10));
          } else break;
        } while(this.#current(j,version,route));
        if(!this.#current(j,version,route))return;
        j.inflight=null;
        if(!receipt(outcome)) {
          for(const c of batch)c.outcome='unknown';
          if(outcome?.source==='local'&&['disconnected','superseded'].includes(outcome.result?.code))this.gone(j.body,false);
          else this.#cancel(j,outcome?.result?.code??'uncertain');
          return;
        }
        const error=creditBatch(batch,outcome,j.request.blocks);
        if(error){this.#cancel(j,error);return;}
      }
      if(!this.#current(j,version,route))return;
      j.status='done';j.active=false;clearTimeout(j.timer);this.#ended(j);
    } catch {
      if(this.#current(j,version,route))this.#cancel(j,'uncertain');
    } finally {
      // Route loss may have occurred without a status event (disabled endpoint).
      if(j.active&&!j.terminal&&j.version===version&&this.#connector.routes.get(j.body)!==route)this.gone(j.body,false);
    }
  }
  #ended(j) {
    if(j.ended)return;j.ended=true;
    const status=j.status==='done'?'done':j.status==='cancelled'?'cancelled':j.status==='owner_stopped'?'stopped':'failed';
    j.onEnded({job_id:j.id,kind:'clear',status,code:j.code??j.status});
  }
  #snapshot(j,cursor=0) {
    if(!Number.isInteger(cursor)||cursor<0||cursor>j.cells.length)throw fail('invalid');
    const removed=j.cells.filter(c=>c.outcome==='removed').length,skipped=j.cells.filter(c=>c.outcome==='skipped').length;
    const cells=structuredClone(j.cells.slice(cursor,cursor+64));
    return {source:'controller',job_id:j.id,status:j.status,code:j.code,done:j.status==='done'&&removed+skipped===j.cells.length,
      total:j.cells.length,cells_done:removed+skipped,removed,skipped,pending:j.cells.length-removed-skipped,
      stop_unconfirmed:j.stop_unconfirmed,cursor,next_cursor:cursor+cells.length<j.cells.length?cursor+cells.length:null,cells};
  }
}
