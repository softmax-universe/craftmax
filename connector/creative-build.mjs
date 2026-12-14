// Local composite catalog, not server wire operations. Approval is host-owned.
import {CreativeBuildJob,buildRequest,BUILD_OPS} from '../driver/src/creative-build-job.mjs';
import {preflightBuild} from '../minds/core/build-plan.js';
import {BuildObservations} from './creative-build-context.mjs';
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const invalid=code=>Object.assign(Error(code),{code});
const position={type:'object',additionalProperties:false,required:['x','y','z'],properties:{x:{type:'integer'},y:{type:'integer'},z:{type:'integer'}}};
const placements={type:'array',minItems:1,maxItems:4096,items:{...position,required:['x','y','z','block'],properties:{...position.properties,block:{type:'string',pattern:'^minecraft:[a-z0-9_]+$'}}}};
const designCells={...placements,items:{...placements.items,properties:{...placements.items.properties,part:{type:'string',pattern:'^[-a-zA-Z0-9_]{1,48}$'}}}};
const body={type:'string',pattern:'^h_[0-9a-f]{8,64}$'};
export const buildActuator={name:'mc_build',description:'Local typed build job, NOT a server mc.build operation. Plan figures as multi-part voxel designs. Adult creative-sandbox helpers build directly: no source chest or preview approval is needed. Survival and public-minor profiles still require exact owner approval; source is required without live creative capability. Creative uses no chest actions. Takes survival stock only from the approved chest. Returns a job ID and honest progress, not completion; pull mc_build_status until done is true. Correct observed cells are skipped; conflicts/refusals never overwrite. Report partial results truthfully, never call a partial torso a finished animal. No uncertain action replay.',
  args:{type:'object',additionalProperties:false,required:['body'],oneOf:[{required:['placements'],not:{required:['design']}},{required:['design'],not:{required:['placements']}}],properties:{body,source:position,placements,dry:{type:'boolean',description:'Snapshot-only draft preflight: zero adapter requests; never approval or reachability proof.'},snapshots:{type:'object',description:'Explicit survey/claim/stock revision snapshots, each with fresh boolean. No implicit scan.'},
    approval:{type:'string',pattern:'^[A-Za-z0-9_-]{1,128}$',description:'Required outside adult creative-sandbox: single-use approval ID from the trusted owner preview/confirmation host, never invented by the model.'},
    design:{type:'object',additionalProperties:false,required:['revision','origin','cells'],properties:{revision:{type:'string',pattern:'^(?:[A-Za-z0-9_-]{1,128}|sha256:[0-9a-f]{64})$'},origin:position,cells:designCells}},
    deadline_s:{type:'integer',minimum:1,maximum:3600,default:300,description:'Whole job wall deadline; ordinary child acts remain bounded at 10s.'}}}};
export const buildSensor={name:'mc_build_status',description:'Pull bounded typed-build progress and up to 64 cell outcomes with actual receipt IDs. source controller is not an adapter receipt. Follow next_cursor for remaining cells. A started/waiting/failed job is not done; missing_materials is observed shortage, remaining_materials is the unverified bill. mc_stop cancels active work.',
  pull:{args:{type:'object',additionalProperties:false,required:['body','job_id'],properties:{body,job_id:{type:'string',maxLength:36},cursor:{type:'integer',minimum:0,maximum:4096,default:0}}}}};
export const supportsBuild=route=>BUILD_OPS.filter(op=>route?.capabilities.creative===true?!['mc.view_container','mc.take','mc.store'].includes(op):true).every(op=>route?.capabilities.ops.includes(op));
export class CreativeBuilds {
  #connector;#approve;#observations;#onOutcome;#onEnded;#jobs=new Map();#bodies=new Map();#pending=new Map();#closed=false;#dispatch=Promise.resolve();#previewRoutes=new Map();
  constructor(connector,approve,options={}) {
    const {onOutcome,onEnded=()=>{}}=typeof options==='function'?{onEnded:options}:options;
    if(typeof approve!=='function'||typeof onEnded!=='function'||onOutcome!==undefined&&typeof onOutcome!=='function')throw invalid('invalid');
    this.#connector=connector;this.#approve=approve;this.#onOutcome=onOutcome;this.#onEnded=onEnded;this.#observations=new BuildObservations(connector);
  }
  previewRequested(body){
    const route=this.#connector.routes.get(body);
    if(!route)return;
    const pending={route,previous:this.#previewRoutes.get(body)};
    this.#previewRoutes.set(body,pending);return pending;
  }
  previewResult(body,pending,out){
    // Uncertain dispatch retains the fence. Only proven refusal rolls back this
    // request, preserving any earlier preview on the same route.
    if(pending&&this.#previewRoutes.get(body)===pending
      &&((out?.source==='adapter'&&out.result?.status==='rejected')||(out?.source==='local'&&['paced','bad_args','unsupported','limit_exceeded','authority_revoked','host_action_superseded','draining','bad_trace'].includes(out.result?.code)))) {
      if(pending.previous)this.#previewRoutes.set(body,pending.previous);else this.#previewRoutes.delete(body);
    }
  }
  previewActive(body){return this.#previewRoutes.get(body)?.route===this.#connector.routes.get(body)&&this.#previewRoutes.has(body);}
  #publish(job,route,landmark,owner) {
    if(!this.#onOutcome)return;
    // Snapshot pages retain controller-validated receipt/observation custody.
    // Publish one aggregate per settled job, never one landmark per child act.
    const first=job.snapshot(),cells=[];let page=first;
    while(true) {
      cells.push(...page.cells.filter(c=>['placed','observed-already-correct'].includes(c.outcome)&&c.receipt?.status==='done')
        .map(({x,y,z,block})=>({x,y,z,block})));
      if(page.next_cursor===null)break;page=job.snapshot(page.next_cursor);
    }
    this.#onOutcome({id:job.id,body:job.body,route,landmark,owner,cells,complete:first.done});
  }
  active(body,job_id){const j=this.#bodies.get(body);return (job_id===undefined&&this.#pending.has(body))||!!j&&(job_id===undefined||j.id===job_id)&&!!(j.active||j.ownerStop||(j.cleanup||j.cleanupError)&&!j.nativeStopped);}
  async start(envelope,options={}) {
    const {landmark,owner,onEnded=this.#onEnded}=typeof options==='function'?{onEnded:options}:options;
    if(!object(envelope)||Object.keys(envelope).some(k=>!['body','deadline_s','source','placements','design','approval','dry','snapshots'].includes(k)))throw invalid('invalid');
    const {body,deadline_s=300,dry=false,snapshots,...args}=envelope,route=this.#connector.routes.get(body);
    if(typeof dry!=='boolean'||!dry&&snapshots!==undefined)throw invalid('invalid');
    if(this.#closed||!supportsBuild(route))throw invalid('not_found');
    if(this.active(body))throw invalid('busy');
    if(this.#jobs.size+this.#pending.size>=128)throw invalid('capacity');
    if(!Number.isInteger(deadline_s)||deadline_s<1||deadline_s>3600)throw invalid('invalid');
    const direct=!dry&&this.#observations.direct(body,route)&&this.#previewRoutes.get(body)?.route!==route&&!Object.hasOwn(args,'approval');
    const request=buildRequest(dry?{...args,approval:args.approval??'dry'}:args,route.capabilities,{direct});
    if(dry) {
      const design={revision:request.revision??request.digest,origin:request.designOrigin};
      return {source:'planner',dry:true,...preflightBuild({source:request.source,placements:request.placements},{...snapshots,design})};
    }
    // The trusted port atomically consumes approval bound to owner/session,
    // digest/revision/source/claim. It returns fresh context + a restrictive
    // synchronous lease predicate, never an action or pre-made receipt.
    const pending={cancel:()=>!direct&&this.#approve.cancel?.({body,request,route})};this.#pending.set(body,pending);
    let lease,accepted=false;
    try {
    lease=direct?this.#observations.lease(body,route,request)
      :await this.#approve({body,request:structuredClone(request),route,current:()=>this.#pending.get(body)===pending,previewActive:()=>this.previewActive(body)});
    if(this.#pending.get(body)!==pending)throw invalid("cancelled");
    if(!lease||typeof lease.valid!=='function'||lease.valid()!==true)throw invalid('approval_required');
    const valid=()=>!this.#closed&&this.#connector.routes.get(body)===route&&supportsBuild(route)&&lease.valid()===true;
    let job,retireDispatch;
    const retired=new Promise(r=>{retireDispatch=r;});
    const deliver=async(a,admit,safetyStop,internalBarrier=false)=>{
      // Serialize ordinary build deliveries across bodies, including awaited text
      // admission. Stop bypasses this lane, including a held child receipt.
      let release;
      if(!safetyStop){
        const previous=this.#dispatch,finished=new Promise(r=>{release=r;});
        // Retirement releases only this job's reservation, never a predecessor.
        this.#dispatch=previous.then(()=>Promise.race([finished,retired]));
        await previous;
      }
      try {
        if(!safetyStop&&typeof lease.refresh==="function"&&await lease.refresh()!==true)return {source:"local"};
        const s=this.#connector.servers.get(route.server);
        while(!safetyStop) {
          if(!valid()||!admit())return {source:'local'};
          const now=this.#connector.options.now();
          const wait=Math.max(0,s.lastSend+s.connectionGap-now,(s.bodyNext.get(body)??0)-now);
          if(wait<=0)break;
          await new Promise(r=>setTimeout(r,Math.ceil(wait)+1));
        }
        const payload=safetyStop&&internalBarrier&&lease.stopArgs?{...a.payload,...lease.stopArgs}:a.payload;
        return await this.#connector.act(a.kind,body,payload,{deadline_s:10,safetyStop,...((!safetyStop||internalBarrier)&&lease.previewLease?{previewLease:lease.previewLease}:{}),
          // Cancellation may outlive work consent, but only with the original
          // trusted scope. Recheck at final wire admission; native epoch/preview
          // scope also fences a Stop already admitted before owner Stop.
          // Explicit bare emergency Stop retains its independent path.
          admit:safetyStop?()=>this.#connector.routes.get(body)===route&&(!internalBarrier||(direct?lease.canStop():!!lease.previewLease||(lease.stopArgs&&typeof lease.canStop==='function'?lease.canStop():valid()))):()=>valid()&&admit()});

      } finally {release?.();}
    };
    job=new CreativeBuildJob({body,request,context:{...lease.context,creative:route.capabilities.creative===true},preflight:lease.preflight,valid,deliver,deadline_s});
    if(!valid())throw invalid('approval_required');
    this.#jobs.set(job.id,job);this.#bodies.set(body,job);
    accepted=true;this.#previewRoutes.delete(body);
    job.retireDispatch=retireDispatch;job.route=route;job.onEnded=onEnded;job.cleanup=!!lease.release;
    job.release=lease.release&&(()=>lease.release());
    job.hasStopScope=!!(lease.previewLease||lease.stopArgs?.owner_stop_epoch);
    void job.run().catch(()=>{job.runError=true;}).then(()=>{
      // Advisory memory failure cannot alter cleanup or terminal notification.
      try {this.#publish(job,route,landmark,owner);} catch { /* Host owns diagnostics. */ }
      return this.#settle(job);
    });
    return job.snapshot();
    } finally {if(this.#pending.get(body)===pending)this.#pending.delete(body);if(!accepted)await lease?.release?.();}
  }
  #settle(job) {
    job.settlement??=Promise.resolve().then(()=>job.release?.()).then(
      ()=>{job.cleanup=false;this.#ended(job);},
      ()=>{job.cleanup=false;job.cleanupError=true;this.#ended(job);});
    return job.settlement;
  }
  #ended(job) {
    if(job.ended||job.active||job.ownerStop||job.cleanup||job.stopping||job.retired)return;
    const out=job.runError?{done:false,status:'uncertain'}:job.snapshot();
    job.ended=true;
    const status=job.cleanupError?'failed':out.done?'done':out.status==='cancelled'?'cancelled':out.status==='owner_stopped'?'stopped':'failed';
    job.onEnded({job_id:job.id,kind:'build',status,code:job.cleanupError?'cleanup_failed':out.status});
  }
  status(p) {
    if(!object(p)||Object.keys(p).some(k=>!['body','job_id','cursor'].includes(k)))throw invalid('invalid');
    const job=this.#jobs.get(p.job_id);
    if(!job||job.body!==p.body)throw invalid('not_found');
    const out=job.snapshot(p.cursor??0);
    if(job.ownerStop)out.stop_unconfirmed=true;
    if((job.cleanup&&!job.active)||job.cleanupError){out.done=false;out.status=job.cleanupError?'cleanup_failed':'settling';}
    return out;
  }
  async stopJob(body,id) {
    const job=this.#bodies.get(body);
    if(!job||job.id!==id||!(job.active||job.ownerStop))return null;
    if(!job.hasStopScope)throw invalid('stop_scope_required');
    job.stopping=(job.stopping??0)+1;
    try {
      const out=await job.stopScoped();
      if(out?.source==='adapter'&&out.result?.status==='done'&&out.result.code==='stopped')this.#confirmedStop(job);
      return out;
    } finally {
      job.stopping--;this.#ended(job);
    }
  }
  async stop(body) {
    const p=this.#pending.get(body),job=this.#bodies.get(body),route=this.#connector.routes.get(body),preview=this.#previewRoutes.get(body);this.#pending.delete(body);
    // Stop must reach the native runner even if consent cleanup is uncertain or
    // pending approval never created a build job (ordinary work can still run).
    const cleanup=Promise.resolve().then(()=>p?.cancel?.()).then(()=>null,e=>e);
    if(job)job.stopping=(job.stopping??0)+1;
    try {
      const out=job?.active?await job.stop():route?await this.#connector.act('mc.stop',body,{},
        {deadline_s:10,safetyStop:true,admit:()=>this.#connector.routes.get(body)===route}):null;
      if(out?.source==='adapter'&&out.result?.status==='done'&&out.result.code==='stopped') {
        // Native Stop retires physical custody even if host cleanup is held.
        if(this.#connector.routes.get(body)===route&&this.#previewRoutes.get(body)===preview)this.#previewRoutes.delete(body);
        if(job)this.#confirmedStop(job);
        return out;
      }
      const error=await cleanup;
      if(job?.release)await this.#settle(job);
      if(error)throw error;
      return out;
    } finally {
      if(job){job.stopping--;this.#ended(job);}
    }
  }
  #confirmedStop(job) {
    job.confirmStop();job.nativeStopped=true;job.ownerStop=null;job.retireDispatch?.();
    void this.#settle(job);
  }
  observeStop(method, {body,data}) {
    const route=this.#connector.routes.get(body),preview=this.#previewRoutes.get(body);
    // Native owner Stop cancels previews even without a build job. Wait for the
    // post-cancellation state epoch; never retire a newer preview on that route.
    if(preview&&preview.route===route) {
      if(method==='body.stopped'&&data.reason==='owner_stop'&&data.stop_epoch)preview.ownerStop=data.stop_epoch;
      else if(method==='mc.state'&&preview.ownerStop&&data.owner?.stop_epoch===preview.ownerStop)this.#previewRoutes.delete(body);
    }
    const job=this.#bodies.get(body);
    if(!job||route!==job.route)return;
    if(method==='body.stopped'&&data.reason==='owner_stop'&&(job.active||job.ownerStop)) {
      // The adapter emits this before cancelling the runner, then publishes
      // state with the new epoch after cancellation.
      job.ownerStop=data.stop_epoch;
      job.halt('owner_stopped');
    } else if(method==='mc.state'&&job.ownerStop&&data.owner?.stop_epoch===job.ownerStop) {
      this.#confirmedStop(job);
    }
  }
  gone(body){
    this.#previewRoutes.delete(body);
    const p=this.#pending.get(body),job=this.#bodies.get(body);
    this.#pending.delete(body);this.#bodies.delete(body);
    // Retain the old job's honest history, not its reservation on a new route.
    // In particular, an unconfirmed scoped Stop must not trap emergency Stop
    // behind the retired route's admission guard after this body reappears.
    if(job?.active||job?.ownerStop){job.retired=true;job.halt('disconnected');}
    job?.retireDispatch?.();
    void Promise.resolve().then(()=>p?.cancel?.()).catch(()=>{});
  }
  close(){
    this.#closed=true;this.#observations.close();
    for(const b of this.#pending.keys())this.gone(b);
    for(const job of this.#jobs.values()){
      if(job.active||job.ownerStop){job.retired=true;job.halt('disconnected');}
      job.retireDispatch?.();void this.#settle(job);
    }
  }
}