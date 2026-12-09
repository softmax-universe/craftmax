// @ts-check
// Concrete product controller: state/receipt transitions stay private. No raw
// step(event), action, callback-branding or caller-selected template privilege.
import {randomUUID,createHash} from 'node:crypto';
import * as fs from 'node:fs';
import path from 'node:path';
import {initialMemory,step} from '../../minds/core/index.js';
import {filterLine,rules} from '../../minds/reply-filter/index.js';
import {initialMenuMemory,menuStep} from '../../minds/menu/index.js';
export {SmallJobsHost} from './small-jobs-host.mjs';
export {GuardMindHost} from './guard-host.mjs';
export {ProgramMindHost,LimitsMindHost,OwnerRepliesMindHost} from './instruction-host.mjs';
export {TeamMindHost} from './team-host.mjs';
const clone=structuredClone;
const digest=v=>createHash('sha256').update(v).digest('hex');
const sync=dir=>{const fd=fs.openSync(dir,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}};
const textFacts=(a,memory)=>{
  // Derive the semantic class from private reducer state, never a tool's text.
  const j=memory.job, count=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000;
  if(j?.kind==='mine' && j.status==='done' && !j.held && !j.remaining.length
    && count(j.cleared) && count(j.total) && count(j.stored)
    && a.payload?.text===`Mining complete: cleared ${j.cleared} / ${j.total} blocks; stored ${j.stored} drops.`)
    return {template:'mine.done',cleared:j.cleared,total:j.total,stored:j.stored};
  if(j?.kind==='mine' && j.helpReported && j.status==='needs-help'
    && mineHelp.includes(a.payload?.text))return {template:'mine.help',reason:mineHelp.indexOf(a.payload.text)};
  if(j?.kind==='mine' && j.status==='running'
    && a.payload?.text==='I clipped the mining box to your claim. I will only dig inside that smaller box.')
    return {template:'mine.clip'};
  if(a.payload?.text===rules.templates.done && memory.job?.kind==='move-block'
    && memory.job.status==='done' && memory.job.dug===true && memory.job.cursor===memory.job.plan.length)
    return {template:'move-block.done'};
  if(j?.kind==='move-block' && j.status==='needs-help' && j.escalated && j.failure && !memory.model
    && a.payload?.text==='I cannot safely move that block. Please help me choose a clear route or placement.')
    return {template:'move-block.help',reason:'failed-prediction'};
  if(j?.kind==='haul' && j.status==='done' && j.phase==='done' && !j.held
    && count(j.moved) && count(j.total) && j.moved===j.total
    && a.payload?.text===`Haul complete: delivered ${j.moved} / ${j.total}.`)
    return {template:'haul.done',moved:j.moved,total:j.total};
  if(j?.kind==='build' && j.status==='done' && j.phase==='done' && !j.held
    && Array.isArray(j.completed) && Array.isArray(j.placements)
    && j.completed.length===j.placements.length && count(j.completed.length)
    && a.payload?.text===`Build complete: ${j.completed.length} / ${j.placements.length} cells verified.`)
    return {template:'build.done',completed:j.completed.length,total:j.placements.length};
  if(j?.kind==='build' && j.status==='waiting-material' && j.missingReported) {
    const key=p=>`${p.x},${p.y},${p.z}`;
    const remaining=j.placements.filter(p=>!j.completed.includes(key(p)));
    const next=remaining.find(p=>key(p)===key(j.target??{}))
      ??remaining.find(p=>p.y===remaining[0]?.y&&p.block===j.held?.item)??remaining[0];
    const needed=next?remaining.filter(p=>p.block===next.block).length-(j.held?.item===next.block?j.held.count:0):0;
    if(count(needed)&&needed>0&&a.payload?.text===`Build needs ${needed} ${next.block}. Restock the source chest; I will continue.`)
      return {template:'build.material',count:needed,block:next.block};
  }
  if(j?.kind==='build' && j.status==='needs-help' && j.helpReported
    && a.payload?.text==='Build stopped safely. Please check the route, support and destination. Held items are preserved.')
    return {template:'build.help'};
  if(j?.kind==='haul' && j.status==='needs-help' && j.helpReported && count(j.moved)
    && (j.total===null || j.total===undefined || count(j.total))
    && a.payload?.text===`Haul needs help: delivered ${j.moved} / ${j.total??'unknown'}. Held items are preserved; no automatic replan is supported.`)
    return {template:'haul.help',moved:j.moved,total:j.total??'unknown'};
  return null;
};
const render=facts=>{
  switch(facts?.template) {
    case 'move-block.done':return rules.templates.done;
    case 'move-block.help':return rules.templates.stuck;
    case 'mine.done':return `Mining complete: cleared ${facts.cleared} / ${facts.total} blocks; stored ${facts.stored} drops.`;
    case 'mine.help':return mineHelp[facts.reason];
    case 'mine.clip':return 'I clipped the mining box to your claim. I will only dig inside that smaller box.';
    case 'haul.done':return `Haul complete: delivered ${facts.moved} / ${facts.total}.`;
    case 'haul.help':return `Haul needs help: delivered ${facts.moved} / ${facts.total}. Held items are preserved; no automatic replan is supported.`;
    case 'build.done':return `Build complete: ${facts.completed} / ${facts.total} cells verified.`;
    case 'build.material':return `Build needs ${facts.count} ${facts.block}. Restock the source chest; I will continue.`;
    case 'build.help':return 'Build needs help. Please check the route, support and destination. Held items are preserved.';
    default:return null;
  }
};
// Explicit remaining setup gaps, NOT non-text classifications or story passes.
const mineHelp=Object.freeze([
  'Mining reached its safe action limit. Can you check the remaining box?',
  'A previous action failed. Can you help me check the area?',
  'Mining stopped with unconfirmed progress. Can you check the area and held items?',
  'My hand holds the mined blocks. Where should I store them?',
  'I cannot see supported ground beside the drop container. Can you check the route?',
  'Some box cells are not visible. Can you expose or confirm them before I dig?',
  'The selected block is no longer visible. Can you check the box?',
  'I see lava, water or a container beside the next block. Can you make this safe before I continue?',
  'This block may contain items or need special handling. Can you check it before I dig?',
  'I cannot get a safe overhead view inside your claim. Can you check this box?',
  'I cannot see supported ground beside the next block. Can you expose a safe route?',
  'I see lava, water or a container beside this dig. Can you make it safe before I continue?',
  'Your held items are preserved. Can you empty my hand before mining?'
]);
export const unsupportedProductJobs=Object.freeze([]);
export const productJobDeferrals=Object.freeze({});

export class DirectMindHost {
  #body; #context; #deliver; #memory; #busy=false; #closed=false;
  #custody; #save; #outcomes=[];
  #claim; #reach; #background=new Set(); #fault; #wake; #observeTransition;
  #replan; #replanCalls=0; #failures=[];
  /** @param {{body: string, context: (body: string) => any, deliver: (...args: any[]) => any, persist?: (entry: any, id?: string) => void, claim?: any, reach?: number, observeTransition?: (...args: any[]) => void, replan?: (request: any) => any}} options */
  constructor({body,context,deliver,persist=()=>{},claim,reach,replan,observeTransition}) {
    if(replan!==undefined && typeof replan!=='function')throw TypeError('replan must be a scripted model port');
    this.#body=body;this.#context=context;this.#deliver=deliver;this.#save=persist;
    this.#replan=replan;
    this.#claim=claim?clone(claim):null;
    this.#reach=reach;
    this.#memory=initialMemory(body);this.#observeTransition=observeTransition;
  }
  #advance(event) {
    const before=this.#memory,out=step(event,before);
    try {
      // Detached diagnostic values cannot select actions or mint text authority.
      // A write/parity failure fences this controller before memory/effects commit.
      this.#observeTransition?.(clone(event),clone(before),clone(out));
    } catch(error) {this.#fault=error;this.close();throw error;}
    this.#memory=out.memory;
    const f=this.#memory.job?.kind==='move-block'?this.#memory.job.failure:null;
    if(f && !this.#failures.some(old=>old.action.correlation_id===f.action.correlation_id))
      this.#failures.push(clone(f));
    return out;
  }
  // Detached, read-only reducer facts. Neither API accepts events, templates or
  // arbitrary text; mutating a returned record cannot affect producer authority.
  diagnostics() {
    const j=this.#memory.job;
    return clone({job:j?{id:j.id,kind:j.kind,status:j.status}:null,
      replan_attempts:this.#replanCalls,failures:this.#failures});
  }
  triage() {
    const j=this.#memory.job;
    if(j?.kind!=='move-block'||j.status!=='needs-help'||!j.failure)return null;
    return clone({job_id:j.id,kind:j.kind,reason:'failed-prediction',
      named_help:'move-block.help',replan_attempts:this.#replanCalls,failure:j.failure});
  }
  receive(message) {
    // Receipts never enter through this notification path. Only the private
    // actual dispatch continuation below can advance a physical operation.
    if(message.params?.body!==this.#body||this.#closed)return;
    if(['body.gone','body.departed','body.appeared'].includes(message.method))this.close();
    if(message.method==='mc.state'){
      const out=this.#advance({kind:'mc.state',body:this.#body,payload:clone(message.params.data)});
      this.#memory=out.memory;
      // Hazard stops run while an ordinary receipt is still unresolved.
      if(out.actions.length){
        const task=this.#effects(out.actions).catch(e=>{this.#fault=e;this.close();})
          .finally(()=>this.#background.delete(task));
        this.#background.add(task);
      }
    }
  }
  // Only AgentSession's private, actually-sent wire task mapping calls this.
  // Public notification ingress deliberately does not accept logical IDs.
  nativeStuck(event) {
    const c=this.#context(this.#body);
    const pending=this.#memory.inFlight;
    if(this.#closed || c?.custody!==this.#custody
      || event.body!==this.#body || event.kind!=='mc.stuck'
      || (pending?.action??pending)?.correlation_id!==event.correlation_id)return;
    const out=this.#advance(clone(event));
    if(out.actions.length){
      const task=this.#effects(out.actions).catch(e=>{this.#fault=e;this.close();})
        .finally(()=>this.#background.delete(task));
      this.#background.add(task);
    }
  }
  async start(job) {
    if(this.#closed || this.#busy)throw Error('product controller unavailable');
    if(this.#memory.seenJobs.length>=128)throw Error('product job admission capacity exhausted');
    const c=this.#context(this.#body);
    if(!c || c.villager || !c.custody)throw Error('missing authenticated helper authority');
    if(!['move-block','haul','build','mine'].includes(job?.kind))return {disposition:'suppressed',reason:'no-reviewed-product-job',kind:job?.kind??null};
    if(job.kind==='mine'){
      if(!this.#claim || !c.pos || !c.capabilities)throw Error('mine requires trusted claim and current authenticated position/capabilities');
      const out=this.#advance({kind:'mine.context',body:this.#body,payload:{claim:this.#claim,pos:c.pos,
        capabilities:{moves:c.capabilities.moves,inventory_stacks:c.capabilities.inventory_stacks,reach:this.#reach}}});
      this.#memory=out.memory;
      if(!this.#memory.mineContext)throw Error('invalid trusted mining context');
    }
    const input=clone(job);input.id??=randomUUID();
    const r=this.#advance({kind:'job.start',body:this.#body,payload:input});
    if(!r.actions.length)return {disposition:'suppressed',reason:'invalid-or-occupied-job'};
    this.#outcomes=[];this.#replanCalls=0;this.#failures=[];
    this.#memory=r.memory;this.#custody=c.custody;this.#busy=true;
    try {await this.#effects(r.actions);
      // The reducer's job.tick is read-only admission: it reinspects the source,
      // never replays the failed take/place. Keep the exclusive slot until the
      // existing instruction finishes, is stopped, or loses current custody.
      while(!this.#closed && this.#memory.job?.status==='waiting-material') {
        await new Promise(resolve=>{
          const timer=setTimeout(()=>{this.#wake=undefined;resolve(undefined);},1000);
          this.#wake=()=>{clearTimeout(timer);this.#wake=undefined;resolve(undefined);};
        });
        if(this.#closed)break;
        if(this.#context(this.#body)?.custody!==this.#custody){this.close();break;}
        const tick=this.#advance({kind:'job.tick',body:this.#body});
        this.#memory=tick.memory;await this.#effects(tick.actions);
      }
      while(this.#background.size)await Promise.all([...this.#background]);
      if(this.#fault)throw this.#fault;
      return {disposition:'settled',status:this.#memory.job?.status,outcomes:clone(this.#outcomes)};}
    finally {this.#busy=false;}
  }
  async #effects(actions) {
    for(const action of actions) {
      const c=this.#context(this.#body);
      if(this.#closed || c?.custody!==this.#custody) {
        this.#outcomes.push({logical_id:action.correlation_id,disposition:'suppressed',reason:'custody'});this.close();return;
      }
      if(action.kind==='llm.complete') {
        if(action.payload?.purpose==='haul-needs-help') {
          // The haul contract permits only an empty plan here. This is local
          // authored policy, not an adapter receipt or a model response claim.
          const r=this.#advance({kind:'llm.reply',body:this.#body,correlation_id:action.correlation_id,
            payload:{reply:{plan:[]}}});
          this.#memory=r.memory;await this.#effects(r.actions);continue;
        }
        if(action.payload?.purpose==='move-block-replan' && this.#replan) {
          // The private reducer alone selects the request/correlation and bounds
          // escalation. The port returns schema data, never actions or receipts.
          const current=()=>!this.#closed && this.#context(this.#body)?.custody===this.#custody
            && this.#memory.job?.kind==='move-block' && this.#memory.job.status==='stopped'
            && !this.#memory.stop && this.#memory.model?.correlation_id===action.correlation_id;
          if(!current() || this.#replanCalls!==0) {
            this.#outcomes.push({logical_id:action.correlation_id,disposition:'suppressed',reason:'superseded'});continue;
          }
          this.#replanCalls++;
          let reply=null;
          try {
            const value=await this.#replan(clone(action.payload));
            // Bound the model seam before giving data to the portable validator.
            if(JSON.stringify(value)?.length<=16384)reply=clone(value);
          } catch { /* Invalid/failed scripted response takes the reducer's help path. */ }
          if(!current()) {
            this.#outcomes.push({logical_id:action.correlation_id,disposition:'suppressed',reason:'superseded'});continue;
          }
          const r=this.#advance({kind:'llm.reply',body:this.#body,correlation_id:action.correlation_id,payload:{reply}});
          await this.#effects(r.actions);continue;
        }
        // No backend chosen. Preserve stop/needs-help; never fabricate a replan.
        this.#outcomes.push({logical_id:action.correlation_id,disposition:'suppressed',reason:'no-product-replan-port'});continue;
      }
      let a=clone(action),facts;
      if(a.kind==='mc.reply') {
        facts=textFacts(a,this.#memory);
        const text=render(facts);
        if(!text || filterLine(text,{data_class:c.policy.data_class,reply_chars:{minor:512,adult:512}},[],'template').decision!=='allow') {
          this.#outcomes.push({logical_id:a.correlation_id,disposition:'suppressed',reason:'no-exact-reviewed-template'});continue;
        }
        a.payload={text};
      } else facts={operation:a.kind,arguments:clone(a.payload)};
      const admit=()=>{
        if(this.#closed || this.#context(this.#body)?.custody!==this.#custody)return false;
        if(a.kind==='mc.reply')return !this.#memory.stop;
        const current=a.kind==='mc.stop'?this.#memory.stop:this.#memory.inFlight;
        return (current?.action??current)?.correlation_id===a.correlation_id && (a.kind==='mc.stop'||!this.#memory.stop);
      };
      if(!admit()){this.#outcomes.push({logical_id:a.correlation_id,disposition:'suppressed',reason:'superseded'});continue;}
      const entry={logical_id:a.correlation_id,kind:a.kind,structured_facts:facts,custody:this.#custody};
      this.#save(entry); // Durable uncertainty BEFORE effect, never trusted text.
      const event=await this.#deliver(a,this.#custody,admit,e=>this.nativeStuck(e));
      this.#save(null,a.correlation_id);
      this.#outcomes.push({logical_id:a.correlation_id,disposition:event.kind==='mc.result'?'receipt':'suppressed',
        ...(event.kind==='mc.result'?{status:event.payload.status,code:event.payload.code}:{reason:event.reason})});
      if(event.kind==='mc.result'&&!this.#closed) {
        const r=this.#advance(event);this.#memory=r.memory;await this.#effects(r.actions);
      }
    }
  }
  close() {this.#closed=true;this.#wake?.();}
}

// A product memory owner is not HelperRuntime.drain(deliver). Loaded data is
// diagnostic/recovery input only, never a trusted text/reducer action. Physical
// job resumption needs its own world reconciliation and is intentionally absent.
export class MemoryHost {
  #host; #file; #directory; #recovery=[]; #pending=new Map();
  constructor({body,root,context,deliver,claim,reach}) {
    const c=context(body);
    if(!c?.owner || !c.custody)throw Error('missing authenticated memory authority');
    this.#directory=path.join(`${root}-hosts`,digest(c.owner));
    fs.mkdirSync(this.#directory,{recursive:true,mode:0o700});
    for(const dir of [path.dirname(this.#directory),this.#directory]) {
      const s=fs.lstatSync(dir);
      if(!s.isDirectory() || s.isSymbolicLink() || (s.mode&0o077)!==0)throw Error('unsafe product memory directory');
    }
    this.#file=path.join(this.#directory,`${digest(body)}.json`);
    if(fs.existsSync(this.#file)) {
      const stat=fs.lstatSync(this.#file);
      if(!stat.isFile() || stat.isSymbolicLink() || stat.size>65536)throw Error('unsafe product memory');
      const old=JSON.parse(fs.readFileSync(this.#file,'utf8'));
      if(old.pending)this.#recovery.push({disposition:'suppressed',reason:
        old.pending.custody!==c.custody?'restored-custody-mismatch':'restored-without-live-producer'});
      // Legacy/plain text, unknown entries and in-flight physical operations are
      // all terminally suppressed on recovery. No callback or resend is invoked.
      if(old.version!==1 || old.outbox || old.core)this.#recovery.push({disposition:'suppressed',reason:'legacy-or-unrecognized-checkpoint'});
    }
    this.#persist(null);
    this.#host=new DirectMindHost({body,context,deliver,claim,reach,persist:(e,id)=>this.#persist(e,id)});
  }
  #persist(entry,id) {
    if(entry)this.#pending.set(entry.logical_id,entry);
    else if(id)this.#pending.delete(id);
    else this.#pending.clear();
    const entries=[...this.#pending.values()],pending=entries.length>1?{entries}:entries[0]??null;
    const temp=`${this.#file}.${randomUUID()}`;
    const fd=fs.openSync(temp,'wx',0o600);
    try{fs.writeFileSync(fd,JSON.stringify({version:1,pending,recovery:this.#recovery})+'\n');fs.fsyncSync(fd);}
    finally{fs.closeSync(fd);}
    fs.renameSync(temp,this.#file);sync(this.#directory);
  }
  receive(...args){this.#host.receive(...args);}
  start(job){return this.#host.start(job);}
  recovery(){return clone(this.#recovery);}
  diagnostics(){return this.#host.diagnostics();}
  triage(){return this.#host.triage();}
  close(){this.#host.close();}
}

// Private menu reducer, fed only by AgentSession's authenticated observation tap.
// Setup coordinates are host-owned configuration, never MCP/CLI/model payloads.
export class MenuHost {
  #observeTransition;
  #body; #context; #deliver; #memory; #custody; #tail=Promise.resolve(); #closed=false; #fault; #queued=0; #clicks=0;
  constructor({body,context,deliver,source,destination,claim,observeTransition}) {
    const c=context(body);if(!c?.custody||c.villager)throw Error('missing menu authority');
    this.#body=body;this.#context=context;this.#deliver=deliver;this.#custody=c.custody;
    this.#memory=initialMenuMemory(body,{owner:c.owner,acts:c.ops,source,destination,claim});
    this.#observeTransition=observeTransition;
  }
  #advance(event) {
    const before=this.#memory,out=menuStep(event,before);
    // Diagnostics see detached values only; their return value cannot choose
    // actions or mint text authority. Errors fail closed before dispatch.
    this.#observeTransition?.(clone(event),clone(before),clone(out));
    this.#memory=out.memory;return out;
  }
  receive(message,custody) {
    if(message.params?.body!==this.#body||this.#closed)return;
    if(custody!==this.#custody||message.method==='body.gone'||message.method==='body.appeared'){this.close();return;}
    if(++this.#queued>128||(['mc.clicked','menu.chosen'].includes(message.method)&&++this.#clicks>128)){this.close();return;}
    const event={kind:message.method,body:this.#body,seq:message.params.seq,payload:clone(message.params.data)};
    this.#tail=this.#tail.then(async()=>{
      if(this.#closed)return;
      const out=this.#advance(event);await this.#effects(out.actions);
    }).catch(e=>{this.#fault=e;this.close();}).finally(()=>{this.#queued--;});
  }
  async #effects(actions) {
    for(const action of actions) {
      const c=this.#context(this.#body);
      if(this.#closed||c?.custody!==this.#custody){this.close();return;}
      let a=clone(action);
      if(a.kind==='mc.reply') {
        const text=render(textFacts(a,this.#memory.core));
        if(!text||filterLine(text,{...c.policy,reply_chars:{minor:512,adult:512}},[],'template').decision!=='allow')continue;
        a.payload={text};
      }
      if(a.kind==='llm.complete')throw Error('menu requires authored local policy, not model I/O');
      // Carry private producer admission through pacing and the final socket
      // check. Closing a controller must fence already queued menu work, not only
      // prevent the next reducer turn. Exact memory/page/action identity also
      // prevents reentrant observers from reviving an obsolete continuation.
      const memory=this.#memory;
      const admit=()=>{
        if(this.#closed||this.#context(this.#body)?.custody!==this.#custody||this.#memory!==memory)return false;
        if(a.kind==='menu.open')return memory.page?.id===a.correlation_id;
        const current=memory[memory.engine];
        if(a.kind==='mc.reply')return !current.stop;
        const pending=a.kind==='mc.stop'?current.stop:(current.inFlight??current.pending);
        const id=typeof pending==='string'?pending:(pending?.action??pending)?.correlation_id;
        return id===a.correlation_id&&(a.kind==='mc.stop'||!current.stop);
      };
      if(!admit())continue;
      const event=await this.#deliver(a,this.#custody,admit);
      if(event.kind==='mc.result') {
        const out=this.#advance(event);await this.#effects(out.actions);
      }
    }
  }
  async flush(){await this.#tail;if(this.#fault)throw this.#fault;return clone(this.#memory);}
  close(){this.#closed=true;}
}
