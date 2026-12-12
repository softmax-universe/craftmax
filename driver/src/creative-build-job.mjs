// @ts-check
// Typed controller host. Clock, authorization and ordinary gated acts stay outside minds.
import {randomUUID,createHash} from 'node:crypto';
import {initialMemory,step} from '../../minds/core/index.js';
import {expandBuild,cellKey,cell} from '../../minds/core/build-shapes.js';
import {validBuildContext} from '../../minds/core/build-access.js';
import {checkPreflight,billOfMaterials} from '../../minds/core/build-plan.js';
import {createArtifact} from '../../minds/design/index.js';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===[...keys].sort().join(',');
export const BUILD_OPS=Object.freeze(['mc.query','mc.goto','mc.view_container','mc.take','mc.store','mc.place','mc.stop','mc.reply']);
const fail=code=>Object.assign(Error(code),{code});
export function buildRequest(args,capabilities={}, {direct=false}={}) {
  const creative=capabilities.creative===true;
  const approvalOptional=creative&&direct===true;
  if(!args||!['placements','design'].some(k=>Object.hasOwn(args,k)))throw fail('invalid');
  const form=Object.hasOwn(args,'design')?'design':'placements';
  const fields=[...('source' in args?['source']:[]),form,...('approval' in args?['approval']:[])];
  if(!exact(args,fields)||(!creative&&!('source' in args))||(!approvalOptional&&!('approval' in args)))throw fail('invalid');
  if('approval' in args&&(typeof args.approval!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(args.approval)))throw fail('invalid');
  let placements=args.placements,revision=null;
  if(form==='design') {
    const d=args.design;
    if(!exact(d,['revision','origin','cells'])||typeof d.revision!=='string'||!/^(?:[A-Za-z0-9_-]{1,128}|sha256:[0-9a-f]{64})$/.test(d.revision)
      ||!exact(d.origin,['x','y','z'])||!Object.values(d.origin).every(Number.isSafeInteger)
      ||!Array.isArray(d.cells)||d.cells.length>4096)throw fail('invalid');
    revision=d.revision;
    // CB-1 digests include semantic part labels. Validate before projecting to
    // executor cells; never silently lose the revision by using placements.
    if(revision.startsWith('sha256:')) {
      try{if(createArtifact(d.cells).revision!==revision)throw fail('invalid');}catch{throw fail('invalid');}
    }
    placements=d.cells.map(p=>{
      if(!(exact(p,['x','y','z','block'])||exact(p,['x','y','z','block','part']))
        ||(p.part!==undefined&&(typeof p.part!=='string'||!/^[-a-zA-Z0-9_]{1,48}$/.test(p.part)))
        ||!['x','y','z'].every(k=>Number.isSafeInteger(p[k])))throw fail('invalid');
      return {x:p.x+d.origin.x,y:p.y+d.origin.y,z:p.z+d.origin.z,block:p.block};
    });
  }
  if(!Array.isArray(placements)||placements.length>4096)throw fail('invalid');
  try{placements=expandBuild({...('source' in args?{source:args.source}:{}),placements},{creative}).map(p=>({...cell(p),block:p.block}));}catch{throw fail('invalid');}
  const source=args.source==null?null:cell(args.source);
  // Preview approval identity is canonical, not the controller's travel route.
  // Keep the installed Java preview's stable bottom-up/squared-nearest order.
  const pending=[...placements]; placements=[]; let at=source??{x:0,y:0,z:0};
  const distance=p=>(p.x-at.x)**2+(p.y-at.y)**2+(p.z-at.z)**2;
  while(pending.length) {
    pending.sort((a,b)=>a.y-b.y||distance(a)-distance(b)||a.x-b.x||a.z-b.z);
    at=pending.shift();placements.push(at);
  }
  // Approval uses the single world-space bounding box, never an arbitrary
  // local-coordinate encoding's origin (which can be offset against its cells).
  const origin={},dimensions={};
  for(const k of ['x','y','z']) {
    origin[k]=Math.min(...placements.map(p=>p[k]));
    dimensions[k]=Math.max(...placements.map(p=>p[k]))-origin[k]+1;
  }
  const digest=createHash('sha256').update(JSON.stringify({source,placements,revision,origin,dimensions})).digest('hex');
  return {source,placements,revision,origin,designOrigin:form==='design'?{...args.design.origin}:origin,dimensions,digest,approval:args.approval};
}

export class CreativeBuildJob {
  #memory;#deliver;#valid;#deadline;#cells;#failure=null;#halt=null;#calls=0;#maxActions;#wake;#running=false;#settled=false;#stopTask=null;#stopInternal=true;#expiryTimer;
  constructor({body,request,context,preflight,valid,deliver,deadline_s=300,maxActions=32768}) {
    if(!validBuildContext(context)||typeof valid!=='function'||typeof deliver!=='function'
      ||!Number.isInteger(deadline_s)||deadline_s<1||deadline_s>3600
      ||!Number.isInteger(maxActions)||maxActions<1||maxActions>32768)throw fail('invalid');
    if(preflight?.report?.complete===true) {
      const expected={revision:request.revision??request.digest,origin:request.designOrigin};
      const design=preflight.current?.design;
      if(design?.revision!==expected.revision||!['x','y','z'].every(k=>design?.origin?.[k]===expected.origin[k]))throw fail('preflight_mismatch');
      const refusal=checkPreflight({source:request.source,placements:request.placements},preflight.report,preflight.current);
      if(refusal.code)throw Object.assign(fail(refusal.code),{diagnostics:refusal.cells??[]});
    }
    this.body=body;this.id=randomUUID();this.digest=request.digest;this.revision=request.revision;
    this.#memory=initialMemory(body);this.#deliver=deliver;this.#valid=valid;
    this.#deadline=performance.now()+deadline_s*1000;this.#maxActions=maxActions;
    this.#cells=request.placements.map(p=>({...p,outcome:'pending',receipt:null}));
    this.#feed({kind:'build.context',body,payload:structuredClone(context)});
    this.actions=this.#feed({kind:'job.start',body,payload:{id:this.id,kind:'build',params:{source:request.source,placements:request.placements}}});
    if(!this.#memory.job)throw fail('invalid');
  }
  #feed(event){const out=step(event,this.#memory);this.#memory=out.memory;return out.actions;}
  #authorized(){try{return this.#valid()===true;}catch{return false;}}
  get active(){return !this.#settled||!!this.#memory.stop;}
  // Called synchronously before an external Stop, disconnect or replacement.
  halt(code='cancelled'){this.#halt??=code;this.#wake?.();}
  confirmStop() {
    this.#memory.stop=null;this.#settled=true;clearTimeout(this.#expiryTimer);
  }
  #barrier(internal=true,requireScope=false) {
    if(this.#stopTask&&(this.#stopInternal===internal||internal&&!requireScope))return this.#stopTask;
    this.#stopInternal=internal;
    this.#memory.stop={unconfirmed:true};
    // Automatic cancellation belongs to this build's original preview lease.
    // A revoked scoped Stop may be refused; never retry it as a bare Stop that
    // could revoke an owner-created successor. Explicit emergency Stop is bare.
    const task=Promise.resolve().then(()=>this.#deliver({kind:'mc.stop',body:this.body,payload:{}},()=>true,true,internal))
      .then(outcome=>{
        if(outcome?.source==='adapter'&&outcome.result?.status==='done'&&outcome.result.code==='stopped') {
          this.confirmStop();
        }
        return outcome;
      }).catch(()=>({source:'local'})).finally(()=>{if(this.#stopTask===task)this.#stopTask=null;});
    this.#stopTask=task;return task;
  }
  async stop() {this.halt('cancelled');return this.#barrier(false);}
  // A watchdog retry cannot take its acknowledgement from a bare Stop.
  async stopScoped() {this.halt('cancelled');return this.#barrier(true,true);}
  async run() {
    if(this.#running)throw fail('busy');this.#running=true;
    this.#expiryTimer=setTimeout(()=>{
      // Confirmed cancellation relinquishes this body's custody even if an old
      // child receipt is held. Its deadline must never Stop successor work.
      if(this.#settled&&!this.#memory.stop||this.#halt==='owner_stopped')return;
      this.halt('timeout');void this.#barrier();
    },Math.max(0,this.#deadline-performance.now()));
    try {
      const queue=this.actions;delete this.actions;
      while(!this.#halt) {
        if(!this.#authorized()){this.halt('authority_revoked');break;}
        if(performance.now()>=this.#deadline){this.halt('timeout');break;}
        if(!queue.length) {
          if(this.#memory.job.status!=='waiting-material')break;
          await new Promise(resolve=>{
            const timer=setTimeout(()=>{this.#wake=null;resolve(undefined);},1000);
            this.#wake=()=>{clearTimeout(timer);this.#wake=null;resolve(undefined);};
          });
          if(!this.#halt)queue.push(...this.#feed({kind:'job.tick',body:this.body}));
          continue;
        }
        const a=queue.shift();
        if(++this.#calls>this.#maxActions){this.halt('capacity');break;}
        const admit=()=>!this.#halt&&performance.now()<this.#deadline&&this.#authorized();
        const before=this.#memory.job.completed.length,target=this.#memory.job.target;
        const outcome=await this.#deliver(a,admit,a.kind==='mc.stop',a.kind==='mc.stop');
        // A late/foreign/local disposition cannot confirm cells or resume work.
        if(this.#halt)break;
        if(!outcome||outcome.source!=='adapter'||typeof outcome.id!=='string') {this.halt('uncertain');break;}
        const more=this.#feed({kind:'mc.result',body:this.body,correlation_id:a.correlation_id,payload:outcome.result});
        const j=this.#memory.job;
        if(j.status==='needs-help'&&j.failure&&a.kind!=='mc.stop'&&a.kind!=='mc.reply') {
          this.#failure={reason:j.failure.code,receipt:{id:outcome.id,op:a.kind,status:outcome.result.status,code:outcome.result.code}};
        }
        if(j.completed.length>before) {
          const c=this.#cells.find(c=>cellKey(c)===cellKey(target));
          c.outcome=a.kind==='mc.place'?'placed':'observed-already-correct';
          c.receipt={id:outcome.id,op:a.kind,status:outcome.result.status,code:outcome.result.code};
        } else if(j.status==='needs-help'&&j.failure&&target&&a.kind!=='mc.stop'&&a.kind!=='mc.reply') {
          const c=this.#cells.find(c=>cellKey(c)===cellKey(target));
          if(c?.outcome==='pending'){c.outcome='failed';c.receipt={id:outcome.id,op:a.kind,status:outcome.result.status,code:outcome.result.code,reason:j.failure.code};}
        }
        // The controller retains all replay IDs/bans but old history is not an
        // authority input. Bound it without dropping per-cell receipt custody.
        this.#memory.history=this.#memory.history.slice(-8);
        queue.push(...more);
      }
      if(this.#halt&&!['cancelled','disconnected','owner_stopped'].includes(this.#halt)) {
        // A reserved Stop is available even after the ordinary action budget.
        if(this.#memory.stop||!this.#settled)await this.#barrier();
      }
    } catch {
      // A rejected child is uncertain, not proof of native cancellation. Preserve
      // an already confirmed Stop: late failures must not Stop successor work.
      this.halt('uncertain');
      if(!this.#settled||this.#memory.stop)await this.#barrier();
    }
    finally{clearTimeout(this.#expiryTimer);this.#settled=true;}
    return this.snapshot();
  }
  snapshot(cursor=0) {
    if(!Number.isInteger(cursor)||cursor<0||cursor>this.#cells.length)throw fail('invalid');
    const j=this.#memory.job,remaining=this.#cells.filter(c=>!['placed','observed-already-correct'].includes(c.outcome));
    const counts=remaining.length?billOfMaterials(remaining).needs:{};
    const missing=j.status==='waiting-material'&&j.target?[{block:j.target.block,count:Math.max(0,(counts[j.target.block]??0)-(j.held?.item===j.target.block?j.held.count:0))}]:[];
    const done=this.#settled&&!this.#halt&&j.status==='done'&&j.completed.length===this.#cells.length&&!this.#memory.stop;
    const cells=this.#cells.slice(cursor,cursor+64).map(c=>structuredClone(c));
    const result={source:'controller',job_id:this.id,digest:this.digest,revision:this.revision,
      status:this.#halt??j.status,done,total:this.#cells.length,placed:j.placed,skipped:j.skipped,
      refused:this.#cells.filter(c=>c.outcome==='failed').length,pending:remaining.filter(c=>c.outcome==='pending').length,
      missing_materials:missing,remaining_materials:Object.entries(counts).map(([block,count])=>({block,count})),
      held:structuredClone(j.held),failure:structuredClone(this.#failure),stop_unconfirmed:!!this.#memory.stop,cursor,next_cursor:cursor+cells.length<this.#cells.length?cursor+cells.length:null,cells};
    if(Buffer.byteLength(JSON.stringify(result))>32768)throw fail('capacity');
    return result;
  }
}