// Local composite catalog, not server wire operations. Approval is host-owned.
import {CreativeBuildJob,buildRequest,BUILD_OPS} from '../driver/src/creative-build-job.mjs';
import {BuildObservations} from './creative-build-context.mjs';
const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
const invalid=code=>Object.assign(Error(code),{code});
const position={type:'object',additionalProperties:false,required:['x','y','z'],properties:{x:{type:'integer'},y:{type:'integer'},z:{type:'integer'}}};
const placements={type:'array',minItems:1,maxItems:4096,items:{...position,required:['x','y','z','block'],properties:{...position.properties,block:{type:'string',pattern:'^minecraft:[a-z0-9_]+$'}}}};
const body={type:'string',pattern:'^h_[0-9a-f]{8,64}$'};
export const buildActuator={name:'mc_build',description:'Local typed build job, NOT a server mc.build operation. Plan figures as multi-part voxel designs. Adult creative-sandbox helpers build directly: no source chest or preview approval is needed. Survival and public-minor profiles still require exact owner approval; source is required without live creative capability. Creative uses no chest actions. Takes survival stock only from the approved chest. Returns a job ID and honest progress, not completion; pull mc_build_status until done is true. Correct observed cells are skipped; conflicts/refusals never overwrite. Report partial results truthfully, never call a partial torso a finished animal. No uncertain action replay.',
  args:{type:'object',additionalProperties:false,required:['body'],oneOf:[{required:['placements'],not:{required:['design']}},{required:['design'],not:{required:['placements']}}],properties:{body,source:position,placements,
    approval:{type:'string',pattern:'^[A-Za-z0-9_-]{1,128}$',description:'Required outside adult creative-sandbox: single-use approval ID from the trusted owner preview/confirmation host, never invented by the model.'},
    design:{type:'object',additionalProperties:false,required:['revision','origin','cells'],properties:{revision:{type:'string',pattern:'^[A-Za-z0-9_-]{1,128}$'},origin:position,cells:placements}},
    deadline_s:{type:'integer',minimum:1,maximum:3600,default:300,description:'Whole job wall deadline; ordinary child acts remain bounded at 10s.'}}}};
export const buildSensor={name:'mc_build_status',description:'Pull bounded typed-build progress and up to 64 cell outcomes with actual receipt IDs. source controller is not an adapter receipt. Follow next_cursor for remaining cells. A started/waiting/failed job is not done; missing_materials is observed shortage, remaining_materials is the unverified bill. mc_stop cancels active work.',
  pull:{args:{type:'object',additionalProperties:false,required:['body','job_id'],properties:{body,job_id:{type:'string',maxLength:36},cursor:{type:'integer',minimum:0,maximum:4096,default:0}}}}};
export const supportsBuild=route=>BUILD_OPS.filter(op=>route?.capabilities.creative===true?!['mc.view_container','mc.take','mc.store'].includes(op):true).every(op=>route?.capabilities.ops.includes(op));
export class CreativeBuilds {
  #connector;#approve;#observations;#onOutcome;#jobs=new Map();#bodies=new Map();#pending=new Map();#closed=false;#dispatch=Promise.resolve();#previewRoutes=new Map();
  constructor(connector,approve,{onOutcome}={}){
    if(typeof approve!=='function'||onOutcome!==undefined&&typeof onOutcome!=='function')throw invalid('invalid');
    this.#connector=connector;this.#approve=approve;this.#onOutcome=onOutcome;this.#observations=new BuildObservations(connector);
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
  active(body){const j=this.#bodies.get(body);return this.#pending.has(body)||j?.active===true||j?.cleanup===true;}
  async start(envelope,{landmark,owner}={}) {
    if(!object(envelope)||Object.keys(envelope).some(k=>!['body','deadline_s','source','placements','design','approval'].includes(k)))throw invalid('invalid');
    const {body,deadline_s=300,...args}=envelope,route=this.#connector.routes.get(body);
    if(this.#closed||!supportsBuild(route))throw invalid('not_found');
    if(this.active(body))throw invalid('busy');
    if(this.#jobs.size+this.#pending.size>=128)throw invalid('capacity');
    if(!Number.isInteger(deadline_s)||deadline_s<1||deadline_s>3600)throw invalid('invalid');
    const direct=this.#observations.direct(body,route)&&this.#previewRoutes.get(body)?.route!==route&&!Object.hasOwn(args,'approval');
    const request=buildRequest(args,route.capabilities,{direct});
    // The trusted port atomically consumes approval bound to owner/session,
    // digest/revision/source/claim. It returns fresh context + a restrictive
    // synchronous lease predicate, never an action or pre-made receipt.
    const pending={cancel:()=>!direct&&this.#approve.cancel?.({body,request,route})};this.#pending.set(body,pending);
    let lease,accepted=false;
    try {
    lease=direct?this.#observations.lease(body,route,request)
      :await this.#approve({body,request:structuredClone(request),route,current:()=>this.#pending.get(body)===pending});
    if(this.#pending.get(body)!==pending)throw invalid("cancelled");
    if(!lease||typeof lease.valid!=='function'||lease.valid()!==true)throw invalid('approval_required');
    const valid=()=>!this.#closed&&this.#connector.routes.get(body)===route&&supportsBuild(route)&&lease.valid()===true;
    let job;
    const deliver=async(a,admit,safetyStop,internalBarrier=false)=>{
      // Serialize ordinary build deliveries across bodies, including awaited text
      // admission. Stop bypasses this lane, including a held child receipt.
      let release;
      if(!safetyStop){const previous=this.#dispatch;this.#dispatch=new Promise(r=>{release=r;});await previous;}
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
        return await this.#connector.act(a.kind,body,a.payload,{deadline_s:10,safetyStop,...((!safetyStop||internalBarrier)&&lease.previewLease?{previewLease:lease.previewLease}:{}),
          admit:safetyStop?()=>this.#connector.routes.get(body)===route&&(!direct||!internalBarrier||lease.canStop()):()=>valid()&&admit()});
      } finally {release?.();}
    };
    job=new CreativeBuildJob({body,request,context:{...lease.context,creative:route.capabilities.creative===true},valid,deliver,deadline_s});
    if(!valid())throw invalid('approval_required');
    this.#jobs.set(job.id,job);this.#bodies.set(body,job);
    accepted=true;this.#previewRoutes.delete(body);job.release=()=>lease.release?.();job.cleanup=!!lease.release;
    void job.run().finally(()=>{
      // Memory is advisory: observer failure cannot alter consent cleanup or effects.
      try {this.#publish(job,route,landmark,owner);} catch { /* Host owns diagnostics. */ }
      return job.release();
    }).then(()=>{job.cleanup=false;},()=>{job.cleanup=false;if(!job.nativeStopped)job.cleanupError=true;});return job.snapshot();
    } finally {if(this.#pending.get(body)===pending)this.#pending.delete(body);if(!accepted)await lease?.release?.();}
  }
  status(p) {
    if(!object(p)||Object.keys(p).some(k=>!['body','job_id','cursor'].includes(k)))throw invalid('invalid');
    const job=this.#jobs.get(p.job_id);
    if(!job||job.body!==p.body)throw invalid('not_found');
    const out=job.snapshot(p.cursor??0);if((job.cleanup&&!job.active)||job.cleanupError){out.done=false;out.status=job.cleanupError?'cleanup_failed':'settling';}return out;
  }
  async stop(body) {
    const p=this.#pending.get(body),job=this.#bodies.get(body),route=this.#connector.routes.get(body);this.#pending.delete(body);
    // Stop must reach the native runner even if consent cleanup is uncertain or
    // pending approval never created a build job (ordinary work can still run).
    const cleanup=Promise.resolve().then(()=>p?.cancel?.()).then(()=>null,e=>e);
    const out=job?.active?await job.stop():route?await this.#connector.act('mc.stop',body,{},
      {deadline_s:10,safetyStop:true,admit:()=>this.#connector.routes.get(body)===route}):null;
    if(out?.source==='adapter'&&out.result?.status==='done'&&out.result.code==='stopped') {
      // A bare native Stop synchronously revokes all preview custody. Its
      // receipt is authoritative even when an earlier scoped release is held.
      if(this.#connector.routes.get(body)===route)this.#previewRoutes.delete(body);
      if(job){job.nativeStopped=true;job.cleanup=false;job.cleanupError=false;}
      void Promise.resolve(job?.release?.()).catch(()=>{});return out;
    }
    const error=await cleanup;
    if(job?.release)await job.release();
    if(error)throw error;
    return out;
  }
  gone(body){
    this.#previewRoutes.delete(body);
    const p=this.#pending.get(body),job=this.#bodies.get(body);
    this.#pending.delete(body);this.#bodies.delete(body);
    // Retain the old job's honest history, not its reservation on a new route.
    // In particular, an unconfirmed scoped Stop must not trap emergency Stop
    // behind the retired route's admission guard after this body reappears.
    job?.halt('disconnected');void Promise.resolve(p?.cancel?.()).catch(()=>{});
  }
  close(){this.#closed=true;this.#observations.close();for(const b of this.#pending.keys())this.gone(b);for(const j of this.#jobs.values()){j.halt('disconnected');void Promise.resolve(j.release?.()).catch(()=>{});}}
}
