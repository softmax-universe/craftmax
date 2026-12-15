import { inspectorAssets } from './ui-inspector.mjs';
import { mergeObservedOwner, reconcileRosterReadings } from './inspector-custody.mjs';
import {TurnLatency} from './turn-latency.mjs';
import { helperSpawnRequest } from './helper-spawn.mjs';
// Read-only observation projection. This store never grants Minecraft authority.
import { voiceRoutes } from './voice.mjs';
import {pcmVoiceRoute} from './voice-pcm.mjs';
import {projectMemory} from './memory-inspector.mjs';
import {kbSearch,kbRead} from './minecraft-kb.mjs';
import {memoryCogletStatuses} from './memory-coglets.mjs';
import {MemoryUpdateLog} from './memory-updates.mjs';
import {voiceHudLabel,voiceHudMirror,voiceTurnId} from './hud.mjs';
import { realtimeRoutes } from './voice-session.mjs';
import { actionOutcome, unsuccessful } from './outcome.mjs';
import {slowActivity,attributePublisher} from './activity.mjs';
import {createBuildPlanTracker,createCreativeLedger} from './build-plan.mjs';
import {projectSlowLoopXRay} from './slow-xray.mjs';

import {createFaceObserver} from './face-presence.mjs';
import {createTrace,traceMarkdown} from './trace.mjs';
const shownAuthority=Symbol('host shown receipt');
const bodyId=value=>value?.body ?? value;
const buildTerminals=new Set(['done','failed','cancelled','stopped']);
const axes=['x','y','z'];
const cellKey=cell=>axes.map(axis=>cell[axis]).join(',');
// Observed spatial constraints for Flightdeck display only. Never grants authority:
// the adapter still enforces claim, reach, stock and exact preview consent.
const SPATIAL_BODIES=32;
const int=v=>Number.isSafeInteger(v);
const point3=p=>p && typeof p==='object' && axes.every(k=>int(p[k]));
export const validClaim=c=>c && point3(c.min) && point3(c.max) && axes.every(k=>c.min[k]<=c.max[k])
  ? {min:Object.fromEntries(axes.map(k=>[k,c.min[k]])),max:Object.fromEntries(axes.map(k=>[k,c.max[k]]))} : null;
function designParts(design) {
  if(!design?.origin || !Array.isArray(design.cells) || design.cells.length>4096 ||
    !design.cells.some(cell=>cell?.part))return null;
  // One-cell parts preserve holes and mixed materials.
  const parts=new Map();
  for(const [index,cell] of design.cells.entries()) {
    if(!cell || !axes.every(axis=>Number.isSafeInteger(design.origin[axis]) && Number.isSafeInteger(cell[axis])))return null;
    const point=Object.fromEntries(axes.map(axis=>[axis,design.origin[axis]+cell[axis]]));
    const name=cell.part ?? 'Unlabelled cells', key=cellKey(point);
    if(typeof name!=='string' || !name.length || name.length>256 ||
        typeof cell.block!=='string' || cell.block.length>128 || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(cell.block) ||
        Math.abs(point.x)>30000000 || Math.abs(point.z)>30000000 || point.y < -2048 || point.y > 2047 || parts.has(key))return null;
    parts.set(key,{id:String(index),name,block:cell.block,min:point,max:point});
  }
  return parts;
}
// Read-only progress: planned blocks versus receipt-confirmed mutations.
import {planOptional,validateCompositeReceipt} from '../../driver/src/optional-acts.mjs';
import {validateParams,validateResult} from '../../driver/src/schema.mjs';
const composites = new Set(['mc.clear_area','mc.fill_area','mc.blueprint']);
const supported = new Set([...composites,'mc.place','mc.dig','mc.collect']);
const air = value => ['minecraft:air','minecraft:cave_air','minecraft:void_air'].includes(value);
function sourcedReceipt(receipt) {
  let value = receipt;
  for (let depth=0; depth<8 && value && typeof value==='object'; depth++) {
    if (value.error) return null;
    if (value.source) return value;
    value = value.result ?? value.value;
  }
  return null;
}
function plan(op,args) {
  if (!validateParams(op,{body:'h_progress',deadline_s:60,args}).ok) return null;
  if (composites.has(op)) return planOptional(op,args);
  if (op==='mc.collect') return Number.isSafeInteger(args.count) && args.count>0 && args.count<=64 ? args.count : null;
  return ['x','y','z'].every(k=>Number.isSafeInteger(args[k])) ? 1 : null;
}
function confirmed(action,result) {
  const {op,args,cells}=action, e=result.evidence;
  if (!validateResult(op,result).ok || !e || !Array.isArray(e.changed)) return 0;
  if (composites.has(op)) {
    validateCompositeReceipt(op,args,cells,result);
    return e.changed.length;
  }
  const seen=new Set();
  for (const c of e.changed) {
    if (!c.pos || !['x','y','z'].every(k=>Number.isSafeInteger(c.pos[k])) || c.from===c.to) return 0;
    const key=JSON.stringify([c.pos.x,c.pos.y,c.pos.z]); if(seen.has(key))return 0; seen.add(key);
    if (op==='mc.collect') {if(c.from!==args.block || !air(c.to))return 0;}
    else if (!['x','y','z'].every(k=>c.pos[k]===args[k]) || (op==='mc.dig'
      ? air(c.from) || !air(c.to) || (args.expectedBlock && c.from!==args.expectedBlock)
      : !air(c.from) || c.to!==args.block)) return 0;
  }
  if (op==='mc.collect') {
    if (result.status==='rejected' || !Array.isArray(e.skipped)) return 0;
    for (const s of e.skipped) {
      if (!s.pos || !['x','y','z'].every(k=>Number.isSafeInteger(s.pos[k])) || s.code!=='not_in_claim') return 0;
      const key=JSON.stringify([s.pos.x,s.pos.y,s.pos.z]); if(seen.has(key))return 0; seen.add(key);
    }
    return e.completed===e.changed.length && e.completed<=action.total ? e.completed : 0;
  }
  return result.status==='done' && e.changed.length===1 ? 1 : 0;
}
export function createProgressTracker(limit=500) {
  if (!Number.isSafeInteger(limit) || limit<1 || limit>2000) throw Error('Invalid progress limit');
  const actions=new Map();
  const idle=()=>({active:false,label:'No block work recorded',done:0,total:null,unit:'blocks changed',pct:null});
  function snapshot() {
    const values=[...actions.values()]; const a=values.findLast(a=>a.active) ?? values.at(-1);
    return a ? {active:a.active,label:a.op,done:a.done,total:a.total,unit:'blocks changed',pct:a.total===null?null:a.total===0?0:Math.floor(a.done/a.total*100)} : idle();
  }
  return {snapshot,update(type,data) {
    if (!['action.start','action.result'].includes(type) || data.id==null) return snapshot();
    let a=actions.get(data.id);
    if (!a) {
      if (!supported.has(data.op)) return snapshot();
      const args=data.args ?? {}; let cells=null;
      try {cells=plan(data.op,args);} catch { /* Invalid/unknown plan is never a fabricated denominator. */ }
      a={op:data.op,args,cells,total:Array.isArray(cells)?cells.length:cells,done:0,active:true};
      actions.set(data.id,a);
      while(actions.size>limit) {const oldest=[...actions].find(([,v])=>!v.active)?.[0] ?? actions.keys().next().value;actions.delete(oldest);}
    }
    if (type==='action.result' && a.active) {
      const receipt=sourcedReceipt(data.receipt), r=receipt?.source==='adapter' ? receipt.result : null;
      const outcome=actionOutcome(data.receipt);
      if (r && ['done','failed','rejected','stuck','cancelled','timed_out'].includes(r.status)) {
        if(a.total!==null)try {a.done=confirmed(a,r);} catch {a.done=0;}
        a.active=false;
      } else if (['failed','rejected','stuck','cancelled','timed_out'].includes(outcome.status)) a.active=false;
    }
    return snapshot();
  }};
}
export function hint(value) {
  const text = JSON.stringify(value);
  for (const [pattern, advice] of [
    [/not_in_claim/, 'Stand near your helper and run /helper claim in Minecraft.'],
    [/owner_away/, 'Join the server or enable away-work.'],
    [/busy/, 'Wait for the current operation, or cancel it before retrying.'],
    [/401|unauthorized/i, 'Check the configured provider credential.'],
    [/429|rate.limit/i, 'Provider rate limit: wait before retrying.'],
    [/disconnect|offline|unavailable/i, 'Check Paper and the adapter WebSocket connection.'],
    [/schema|invalid|32602/i, 'Check the action arguments against the registered schema.'],
  ]) if (pattern.test(text)) return advice;
  return 'Inspect the authoritative receipt and service logs before retrying.';
}
import {projectWatchdog} from './watchdog-status.mjs';
import {sanitize} from './diagnostic-sanitize.mjs';
export {sanitize} from './diagnostic-sanitize.mjs';
export class Sidecar {
  constructor(limit = 500, {now=()=>performance.now()}={}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 2000) throw Error('Invalid buffer limit');
    this.latency = new TurnLatency({emit:(type,data)=>this.emit(type,data)});
    this.thread = null; this.noticePairs = [];
    this.memoryUpdates = new MemoryUpdateLog(); this.limit = limit; this.sequence = 0; this.clients = new Set();this.draining = new Map();
    this.progress = createProgressTracker(limit);
    this.buildPlan = createBuildPlanTracker();
    this.creativeLedger = createCreativeLedger();
    this.buildViews = new Map();
    this.spatial = new Map();
    this.buildEndings = new Map();
    this.face = createFaceObserver({now});
    this.trace = createTrace({sanitize,limit});
    this.traceTasks = new Map(); this.traceChat = new Map(); this.traceSlow = null;
    this.serverSession = crypto.randomUUID(); // lets browsers detect a restarted server and drop stale errors
    this.view = {status:{connected:false,flaps:0,hud:''},bodies:[],state:null,coglets:[],memory:{},tasks:[],goals:[],chat:[],thoughts:[],recent_events:[],errors:[],presence:this.face.snapshot(),progress:this.progress.snapshot()};
  }
  attachUsage(logger) {
    this.detachUsage?.();
    this.view.spend = logger.snapshot();
    this.detachUsage = logger.subscribe(record => this.emit('usage.update', record));
  }
  pinThread(thread) {
    if (typeof thread !== 'string' || !thread) throw Error('Expected conversation thread');
    if (this.thread && this.thread !== thread) throw Error('Cannot replace pinned conversation thread; restart the deck');
    this.thread = thread;
  }
  acceptThread(thread) {
    if (this.thread && thread === this.thread) return true;
    this.error({message:'Rejected foreign or unpinned conversation thread',thread,expected:this.thread});
    return false;
  }
  notice(message, source='relay') {
    if (!this.acceptThread(message.params?.thread)) return false;
    // Controller and relay each deliver the same notice. Pair across sources,
    // never dedupe by label: successive genuine calls can have identical text.
    const key=JSON.stringify([message.method,message.params]);
    const duplicate=this.noticePairs.findIndex(n=>n.source!==source && n.key===key);
    if(duplicate>=0) {this.noticePairs.splice(duplicate,1);return true;}
    this.noticePairs.push({source,key});this.noticePairs=this.noticePairs.slice(-32);
    const p = message.params;
    if (['chat.message','chat.thought'].includes(message.method) && p.message) this.emit(message.method,{
      ...p.message,id:p.message.id ?? `${p.thread}:${p.message.seq}`,time:p.message.at,thread:p.thread,
    });
    if (message.method === 'chat.state') this.emit('state.update',{status:{...this.view.status,busy:p.busy,
      live_activity:slowActivity(this.view.status.busy?this.view.status.live_activity:null,p),
      activity:p.activity,started_at:p.busy?(this.view.status.started_at ?? Date.now()):null}});
    if(message.method==='chat.message' && ['assistant','cogent'].includes(p.message?.role) && this.view.status.busy) {
      this.emit('state.update',{status:{...this.view.status,live_activity:slowActivity(this.view.status.live_activity,{busy:true,summary:p.message.text})}});
    }
    return true;
  }
  buildSnapshot(body=this.view.status.body) {
    const id=typeof body==='string'?body:body?.body;
    const plan=this.buildPlan.snapshot(id);
    const spatial=this.spatialFor(id);
    const creative=this.view.bodies.find(b=>b.body===id)?.capabilities?.creative===true;
    const undo=creative?this.creativeLedger.preview({body:id}):null;
    if(plan)plan.undo=undo;
    const steering_scope = id===bodyId(this.view.status.body) ? this.view.status.steering_scope ?? null : null;
    const group=this.buildViews.get(id)?.group;
    const collaborators=group && plan?.owner ? [...this.buildViews].filter(([other,view])=>other!==id && view.group===group)
      .map(([other])=>this.buildPlan.snapshot(other)).filter(other=>other?.owner===plan.owner).map(other=>this.decorateBuild(other)) : [];
    return plan ? {...this.decorateBuild(plan),collaborators,spatial,steering_scope} : {body:id??null,total:0,done:0,counts:{planned:0,inflight:0,confirmed:0,refused:0},parts:[],materials:[],voxels:[],revision:0,spatial,steering_scope};
  }
  spatialFor(body) {
    const s=this.spatial.get(body);
    return structuredClone({preview:s?.preview ?? null,claim:s?.claim ?? null,floor_y:s?.floor?.y ?? null,floor_bounds:s?.floor?.bounds ?? null});
  }
  setSpatial(body,patch) {
    if(typeof body!=='string')return;
    const next={...this.spatial.get(body),...patch};
    this.spatial.delete(body);this.spatial.set(body,next);
    while(this.spatial.size>SPATIAL_BODIES)this.spatial.delete(this.spatial.keys().next().value);
    this.emit('spatial.update',{body,...this.spatialFor(body)});
  }
  retireSpatial(body) {
    if(!this.spatial.delete(body))return;
    this.emit('spatial.update',{body,...this.spatialFor(body)});
  }
  ownerEpoch(body) {
    const state=this.view.state;
    const item=state?.body===body ? state.data?.owner : this.view.bodies.find(item=>item.body===body)?.owner;
    return typeof item?.stop_epoch==='string' && item.stop_epoch ? item.stop_epoch : null;
  }
  projectSpatial(type,d) {
    if(type==='state.update') {
      const readings=new Map();
      if(typeof d.state?.body==='string')readings.set(d.state.body,d.state.data?.claim);
      for(const item of d.bodies ?? [])if(Object.hasOwn(item,'claim'))readings.set(item.body,item.claim);
      for(const [body,value] of readings) {
        const claim=validClaim(value), current=this.spatial.get(body);
        const epoch=this.ownerEpoch(body), preview=current?.preview;
        const patch={};
        if(JSON.stringify(claim)!==JSON.stringify(current?.claim ?? null))patch.claim=claim;
        if(preview?.owner_stop_epoch && epoch && preview.owner_stop_epoch!==epoch)patch.preview=null;
        const floor=current?.floor;
        if(floor && floor.epoch!==epoch)patch.floor=null;
        if(Object.keys(patch).length)this.setSpatial(body,patch);
      }
      return;
    }
    if(!['action.start','action.result','trace.action'].includes(type) || typeof d.body!=='string')return;
    const op=String(d.op ?? '').replace(/^mc_/,'mc.'), body=d.body;
    if(this.transportTrace && type!=='trace.action')return;
    const phase=type==='trace.action' ? (d.phase==='result'?'action.result':'action.start') : type;
    const args=d.args ?? {}, current=this.spatial.get(body);
    if(op==='mc.clear_area' && d.id!=null) {
      if(phase==='action.result' && current?.floor?.id===d.id)this.setSpatial(body,{floor:null});
      if(phase==='action.start' && int(args.floor_y) && axes.every(k=>int(args[k])&&int(args[k+'2']))) {
        const min=Object.fromEntries(axes.map(k=>[k,Math.min(args[k],args[k+'2'])]));
        const max=Object.fromEntries(axes.map(k=>[k,Math.max(args[k],args[k+'2'])]));
        this.setSpatial(body,{floor:{id:d.id,y:args.floor_y,bounds:{min,max},epoch:this.ownerEpoch(body)}});
      }
    }
    if(phase!=='action.result')return;
    const receipt=sourcedReceipt(d.receipt), r=receipt?.source==='adapter'?receipt.result:null, p=r?.evidence?.preview;
    if(op==='mc.stop' && r?.status==='done' && !d.keepsPreview) {
      if(current?.preview || current?.floor)this.setSpatial(body,{preview:null,floor:null});
      return;
    }
    if(op!=='mc.preview' || r?.status!=='done' || !p || typeof p!=='object')return;
    if(p.state==='cancelled') {
      if(current?.preview && !args.approval && !args.lease && !args.upload &&
        (!args.preview_id || this.sameDraft({...args,body})))this.setSpatial(body,{preview:null});
      return;
    }
    if(p.state==='uploading') {
      if(current?.preview)this.setSpatial(body,{preview:null});
      return;
    }
    if(typeof p.id!=='string' || typeof p.digest!=='string' || !['draft','confirmed','leased'].includes(p.state))return;
    this.setSpatial(body,{preview:{body,preview_id:p.id,digest:p.digest,state:p.state,revision:typeof p.revision==='string'?p.revision:null,
      count:int(p.count)?p.count:null,bbox:validClaim(p.bbox),owner_stop_epoch:typeof p.owner_stop_epoch==='string'?p.owner_stop_epoch:null,
      expires_at:int(p.expires_at)?p.expires_at:null}});
  }
  sameDraft({body,preview_id,digest,owner_stop_epoch}) {
    const current=this.spatial.get(body)?.preview;
    return !!current && current.state==='draft' && current.preview_id===preview_id && current.digest===digest &&
      typeof owner_stop_epoch==='string' && !!owner_stop_epoch && current.owner_stop_epoch===owner_stop_epoch;
  }
  previewMatches(tuple) {
    return this.sameDraft(tuple) && this.ownerEpoch(tuple.body)===tuple.owner_stop_epoch &&
      this.spatial.get(tuple.body).preview.expires_at>Date.now();
  }
  async decidePreview(request,execute) {
    if(!request || typeof request!=='object' || Array.isArray(request))throw Error('Expected preview decision');
    const {decision,body,preview_id,digest,owner_stop_epoch}=request;
    if(decision!=='clear' || typeof body!=='string')throw Error('Invalid preview decision');
    const tuple={body,preview_id,digest,owner_stop_epoch};
    if(!this.previewMatches(tuple))throw Error('Stale preview or unavailable draft; refresh before clearing');
    await execute({decision,...tuple});
    if(this.sameDraft(tuple))this.setSpatial(body,{preview:null});
    return {accepted:true,decision};
  }
  decorateBuild(plan) {
    const view=this.buildViews.get(plan.body);
    if(!view)return plan;
    if(view.parts && plan.job_id===view.job?.id) {
      const label=cell=>{
        const part=view.parts.get(cellKey(cell));
        return part ? {...cell,part:part.id} : cell;
      };
      plan={...plan,parts:[...view.parts.values()],
        ...(plan.voxels && {voxels:plan.voxels.map(label)}),
        ...(plan.upserts && {upserts:plan.upserts.map(label)})};
    }
    const life=view.job && (!plan.job_id || plan.job_id===view.job.id) ? view.job : null;
    const directActive=view.pending?.size>0 && life?.status!=='running';
    return {...plan,build_group:view.group ?? null,revision:view.revision,...(directActive?{job_id:null,job_status:'running'}:life?{job_id:life.id,job_status:life.status}:view.pending?{job_status:view.pending.size?'running':'done'}:{})};
  }
  publishBuild(plan,view) {
    const base_revision=view.revision++;
    const undo=this.view.bodies.find(b=>b.body===plan.body)?.capabilities?.creative===true ? this.creativeLedger.preview({body:plan.body}) : null;
    this.emit('voxel.delta',{...this.decorateBuild(plan),base_revision,undo});
  }
  projectBuild(type,d) {
    if(type==='controller.job.ended') {
      if(d.kind!=='build' || !buildTerminals.has(d.status) || typeof d.job_id!=='string')return;
      const match=[...this.buildViews].find(([,view])=>view.job?.id===d.job_id);
      if(!match) {
        // A fast job can settle before Controller publishes its admission page.
        this.buildEndings.set(d.job_id,{body:d.body,status:d.status});
        if(this.buildEndings.size>this.limit)this.buildEndings.delete(this.buildEndings.keys().next().value);
        return;
      }
      const [body,view]=match;
      if((d.body!=null && d.body!==body) || view.job.ended)return;
      view.job={id:d.job_id,status:d.status,ended:true};
      const {voxels,...summary}=this.buildPlan.snapshot(body);
      this.publishBuild({...summary,reset:false,upserts:[]},view);
      return;
    }
    if(!['action.start','action.result','trace.action'].includes(type))return;
    const metadata=this.view.bodies.find(b=>b.body===d.body);
    if(type!=='trace.action')this.creativeLedger.consume(type,{...d,owner:metadata?.owner?.player},{creative:metadata?.capabilities?.creative,parts:this.decorateBuild(this.buildPlan.snapshot(d.body) ?? {body:d.body})?.voxels});
    const op=String(d.op ?? '').replace(/^mc_/,'mc.');
    const outcome=type==='action.result' && ['mc.build','mc.build_status'].includes(op) ? actionOutcome(d.receipt) : null;
    const id=typeof outcome?.job_id==='string' && outcome.job_id.length<=256 ? outcome.job_id : null;
    const existing=this.buildViews.get(d.body);
    if(id && op==='mc.build_status' && existing?.job && existing.job.id!==id)return;
    // Include planned cells in the same page as the admission. The tracker
    // checks request identity and epoch before replacing the current structure.
    let parts;
    const owner=this.inspectorOwner(d.body);
    let tracked={...d,owner:d.owner ?? owner.uuid ?? owner.player};
    if(id && op==='mc.build' && id!==existing?.job?.id) {
      const page=sourcedReceipt(d.receipt);
      if(Array.isArray(page?.cells) && page.cells.length<=4096) {
        parts=designParts(d.args?.design);
        if(parts) {
          const cells=new Map([...parts].map(([key,part])=>[key,{...part.min,block:part.block}]));
          for(const cell of page.cells)if(cell)cells.set(cellKey(cell),cell);
          if(cells.size<=4096)tracked={...tracked,receipt:{...page,cells:[...cells.values()]}};
          else parts=null;
        }
      }
    }
    const direct=/^mc\.(place|dig|fill_area|clear_area|blueprint)$/.test(op);
    const group=typeof d.message_id==='string' && d.message_id ? d.message_id : null;
    // Wire traces and late results cannot establish a new user turn.
    const newDirectTurn=direct && type==='action.start' && !!existing && existing.group!==group;
    const delta=this.buildPlan.consume(type,tracked,{newDirectTurn});
    if(newDirectTurn && !delta)return;
    if(!delta && !id && !(direct && existing))return;
    const plan=delta ?? this.buildPlan.snapshot(d.body);
    if(!plan || (!existing && !delta) || (tracked.owner && plan.owner!==tracked.owner))return;
    const view=existing ?? {revision:0};
    this.buildViews.set(plan.body,view);
    if(delta?.reset) {
      view.group=group;
      view.pending=undefined;
      if(direct) {view.job=undefined;view.parts=undefined;}
    } else if(!existing) view.group=group;
    if(direct) {
      view.pending ??= new Set();
      const phase=type==='trace.action' ? (d.phase==='result'?'action.result':'action.start') : type;
      if(phase==='action.start')view.pending.add(d.id);
      else if(phase==='action.result' && actionOutcome(d.receipt).status!=='running')view.pending.delete(d.id);
    }
    const previous=view.job;
    if(id && plan.job_id===id && !(previous?.id===id && previous.ended)) {
      const status=outcome.status==='unknown' ? outcome.controller_status : outcome.status;
      const ending=this.buildEndings.get(id);
      // A late running page can contribute receipts without reactivating a terminal job.
      if(ending && (ending.body==null || ending.body===plan.body)) {
        this.buildEndings.delete(id);
        view.job={id,status:ending.status,ended:true};
      } else if(previous?.id!==id || previous.status==='running' || status!=='running')view.job={id,status};
      if(previous?.id!==id)view.parts=parts;
    }
    if(delta)this.publishBuild(delta,view);
    else if(direct || view.job?.status!==previous?.status) {
      const {voxels,...summary}=plan;
      this.publishBuild({...summary,reset:false,upserts:[]},view);
    }
  }
  slowSnapshot(context={}) {
    const v=this.view, body=typeof v.status.body==='string'?v.status.body:v.status.body?.body;
    // Only host-bound context may select disk-backed diagnostic sources. The
    // launch(env) workspace can differ from process.env; guessing can show a
    // different workspace as though it were the live helper's prompt.
    const owner = this.inspectorOwner().player;
    const matches = command => command?.thread === this.thread && command?.context &&
      (command.context.body == null || command.context.body === body) &&
      (owner == null || command.context.owner == null || command.context.owner === owner);
    const admitted = matches(this.lastCommand) ? this.lastCommand :
      v.chat.findLast(message => message.role === 'user' && matches(message));
    // The projector derives its conversation scope from lastCommand.thread.
    // Pin that scope even before the first command; until pinning, do not open
    // disk sources that otherwise fall back to workspace-wide conversations.
    const xray=projectSlowLoopXRay({activeBody:body,
      bodies:v.bodies,states:v.state?[v.state]:[],registration:this.registration,
      ...context,workspaceDir:this.thread ? context.workspaceDir : undefined,
      lastCommand:admitted ?? (this.thread && context.nativePrompt===undefined ? {thread:this.thread} : null),sanitize});
    // Native layers come from the live native.slow_loop.prompt_xray.
    if(context.nativePrompt===undefined && !admitted)xray.layers[2]={id:'L3',title:'Command-Time Envelope & Gaze Grounding',available:false,owner_snapshot:null};
    return xray;
  }
  observeMemory(body) {
    const view = body ? {...this.view,status:{...this.view.status,body}} : this.view;
    const projection = sanitize(projectMemory({view,...this.memoryContext}));
    // An unrelated helper's state is unavailable, not an ownership revocation.
    const owner = view.bodies.find(b=>b.body===projection.body)?.owner?.player;
    this.memoryUpdates.bind(projection.body,owner);
    if (projection.owner) {
      this.memoryUpdates.observe(projection.body,sanitize(projectMemory({view,...this.memoryContext,forLog:true})));
      const timelines = this.view.memory?.['memory/timeline'];
      const timeline = timelines?.owner ?? timelines?.[projection.body];
      if (timeline) this.memoryUpdates.observeTimeline(projection.body,timeline.entries);
    }
    return projection;
  }
  memorySnapshot() {
    const projection = this.observeMemory();
    return {...projection,'memory/timeline':this.view.memory?.['memory/timeline'] ?? {},
      'memory/updates':sanitize(this.memoryUpdates.list(projection.body))};
  }
  inspectorOwner(body = bodyId(this.view.status.body) ?? null) {
    const {status,bodies,state} = this.view;
    const roster = bodies.find(row => row.body === body) ?? (bodyId(status.body) === body ? status.body : null);
    const reading = Array.isArray(state?.bodies) ? state.bodies.find(row => row.body === body)
      : (state?.body ?? bodyId(status.body) ?? null) === body ? state : null;
    return mergeObservedOwner(roster?.owner,(reading?.data ?? reading)?.owner);
  }
  inspectorScope(body = bodyId(this.view.status.body) ?? null) {
    const owner = this.inspectorOwner(body);
    return JSON.stringify([this.serverSession,owner.uuid ?? owner.player,body]);
  }
  snapshot() {
    const memory=this.memorySnapshot();
    const scope = this.inspectorScope();
    const work = this.workInspectorScope === scope ? {} : {tasks:[],goals:[]};
    const native = this.nativeInspectorScope === scope ? {} : {native:null};
    return structuredClone({...this.view,...work,...native,inspector_since:this.inspectorSince,server_session:this.serverSession,memory,coglets:[...this.view.coglets.filter(c=>!c.name.startsWith('memory/')),...memoryCogletStatuses(memory)],build_plan:this.buildSnapshot()});
  }
  traceSnapshot() {
    const body=this.view.status.body;
    return sanitize({thread:this.thread,body:body?.body ?? body ?? null,entries:this.trace.entries()});
  }
  recordTrace(type,d,at) {
    const append=(kind,data)=>this.trace.append(kind,data,at);
    if(type==='chat.message') {
      const key=d.id ?? `${d.thread}:${d.seq}`, stamp=JSON.stringify(d);
      if(this.traceChat.get(key)===stamp)return;
      this.traceChat.set(key,stamp);
      while(this.traceChat.size>this.limit)this.traceChat.delete(this.traceChat.keys().next().value);
      if(['user','assistant','cogent'].includes(d.role))append(d.role==='user'?'user':'cogent',d);
    } else if(type==='hud.update')append('hud',d);
    else if(type==='trace.action' || (!this.transportTrace && ['action.start','action.result'].includes(type)))append('action',d);
    else if(type==='error')append('error',d);
    else if(type==='state.update' && typeof d.status?.busy==='boolean') {
      const value={loop:'slow',busy:d.status.busy,activity:d.status.activity};
      const stamp=JSON.stringify(value);
      if(stamp!==this.traceSlow){this.traceSlow=stamp;append('task',value);}
    } else if(type==='task.update') {
      const next=new Map();
      for(const t of (d.tasks ?? []).slice(-200)) {
        const value={loop:'builder',id:t.id,title:t.title,status:t.status,phase:t.loop?.phase,error:t.error ?? t.last_error};
        const stamp=JSON.stringify(value);next.set(t.id,stamp);
        if(this.traceTasks.get(t.id)!==stamp)append('task',value);
      }
      for(const id of this.traceTasks.keys())if(!next.has(id))append('task',{loop:'builder',id,status:'no longer observed'});
      this.traceTasks=next;
    }
  }
  shown({conversation_text,...data}) {
    // A capped reply keeps its full conversation text, not a second flattened
    // bubble. Never badge the unshown suffix as adapter-confirmed speech.
    return this.emit('chat.message', {...data,receipt:conversation_text===undefined,
      ...(conversation_text===undefined ? {} : {text:conversation_text,shown_text:data.text})}, shownAuthority);
  }
  emit(type, data, authority) {
    if ((type === 'native.context' || type === 'task.update') &&
        authority !== undefined && authority !== this.inspectorScope()) return null;
    const chat = type === 'chat.message' || type === 'chat.thought';
    if (chat && !this.acceptThread(data.thread)) return null;
    if (type === 'chat.thought') data = {...data,role:'thought'};
    if(type==='chat.message' && authority!==shownAuthority) {
      const {receipt,source,command_id,shown_text,conversation_text,...ordinary}=data;
      data={...ordinary,...(String(ordinary.id).startsWith('shown:')?{id:`conversation:${ordinary.id}`}:{})};
    }
    if(type==='coglet.status')data={...this.view.coglets.find(c=>c.name===data.name.replace(/\/[^/]+$/, '')),...this.view.coglets.find(c=>c.name===data.name),...data};
    if(type==='hud.update')data={...data,body:data.body ?? bodyId(this.view.status.body)};
    const v = this.view, d = sanitize(data);
    if(type==='usage.update') v.spend = d.cumulative;
    if(type==='turn.latency') {v.latency=this.latency.snapshot();this.persistLatency?.(d);}
    let timelineMutated = false;
    if (chat) {
      const key = type === 'chat.thought' ? 'thoughts' : 'chat';
      const messages = [...v[key]];
      const at = messages.findIndex(m => m.id === d.id);
      if (at < 0) messages.push(d); else messages[at] = d;
      const next = messages.slice(-(type === 'chat.message' ? Math.min(100, this.limit) : this.limit));
      if (type === 'chat.message') this.persistChat?.(next);
      v[key] = next;
    }
    const event = {id:++this.sequence,type,time:new Date().toISOString(),data:d};
    if (['bus','error','action.start','action.result','presence.update','trace.action'].includes(type))
      event.inspector_scope = this.inspectorScope();
    this.recordTrace(type,d,event.time);
    // Share the action feed envelope with the browser while keeping transport
    // observations on their existing trace, presence and build projection paths.
    const feedEvent = type==='trace.action' && d.phase==='result' && d.source==='adapter' && d.id!=null
      ? {...event,type:'action.result',data:{...d,id:`adapter:${d.id}`,wire_id:d.id,
        ...attributePublisher('adapter'),latency_ms:d.duration_ms}}
      : event;
    if (type === 'action.start' || type === 'action.result') {
      v.progress = this.progress.update(type,d); d.progress ??= v.progress;
    }
    if (type === 'state.update') {
      const previousScope = this.inspectorScope();
      const status={...v.status,...d.status};
      if(bodyId(status.body)!==bodyId(v.status.body))Object.assign(status,{hud:'',hud_source:null,hud_mood:null});
      if (d.bodies) {
        const state = Object.hasOwn(d,'state') ? d.state : v.state;
        const reconciled = reconcileRosterReadings(state,d.bodies,bodyId(status.body));
        if (reconciled !== state) d.state = reconciled;
        const changed = new Set(v.bodies.filter(old => old.owner?.player && old.owner.player !== d.bodies.find(b=>b.body===old.body)?.owner?.player).map(b=>b.body));
        if (changed.size) {
          v.chat=v.chat.filter(m=>!changed.has(m.body));
          v.recent_events=v.recent_events.filter(e=>!changed.has(e.data?.body));
          for (const body of changed) {this.memoryUpdates.bind(body,null); delete v.memory?.['memory/timeline']?.[body];}
        }
      }
      Object.assign(v,d);v.status=status;
      const scope = this.inspectorScope();
      if (previousScope !== scope) {
        this.nativeInspectorScope = this.workInspectorScope = undefined;
        v.native = null;
        v.tasks = []; v.goals = [];
        if (!Object.hasOwn(d,'intent') && Object.hasOwn(v,'intent')) v.intent = null;
        this.inspectorSince = event.id;
        const [,previousOwner,previousBody] = JSON.parse(previousScope);
        const [,owner] = JSON.parse(scope);
        if (previousOwner !== owner && v.memory?.['memory/timeline']) {
          const timelines = {...v.memory['memory/timeline']};
          delete timelines.owner;
          delete timelines[previousBody];
          v.memory = {...v.memory,'memory/timeline':timelines};
        }
      }
      for (const state of (Array.isArray(d.state?.bodies) ? d.state.bodies : [d.state])) {
        if (state?.body) this.observeMemory(state.body);
      }
      d.memory = this.memorySnapshot(); v.memory = d.memory;
      d.coglets = [...v.coglets.filter(c=>!c.name.startsWith('memory/')),...memoryCogletStatuses(d.memory)];
      v.coglets = d.coglets;
    }
    if (type === 'hud.update' && (d.body==null || d.body===bodyId(v.status.body))) {
      v.status.hud=d.text;v.status.hud_source=d.source;v.status.hud_mood=d.mood;
    }
    if (type === 'presence.update') v.presence = d;
    const selected = bodyId(v.status.body);
    const matchesHelper = selected == null || d.body == null || d.body === selected;
    if (type === 'memory.update' && matchesHelper) {
      v.memory = {...d,'memory/timeline':v.memory?.['memory/timeline']};
      v.coglets = [...v.coglets.filter(c=>!c.name.startsWith('memory/')),...memoryCogletStatuses(v.memory)];
    }
    // Fast Loop episodic timeline projection: latest bounded snapshot per body, keyed by coglet name.
    if (type === 'memory.timeline' && typeof d.body === 'string') {
      const {body,...snapshot} = d;
      // Bound the aggregate reconnect projection as well as each persisted timeline.
      const timelines = {...v.memory?.['memory/timeline']}; delete timelines[body];
      const brief = rows => (rows ?? []).slice(-8).map(({children,...row}) => ({...row, expandable: !!children?.length}));
      timelines[body] = {...snapshot, entries:(snapshot.entries ?? []).slice(-100),
        ...(snapshot.tiers ? {tiers:{l0:snapshot.tiers.l0.slice(-20),l1:brief(snapshot.tiers.l1),l2:brief(snapshot.tiers.l2)}} : {})};
      v.memory = {...v.memory,'memory/timeline':Object.fromEntries(Object.entries(timelines).slice(-8))};
      const target = body === 'owner' ? bodyId(v.status.body) : body;
      const owner=v.bodies.find(b=>b.body===target)?.owner?.player;
      this.memoryUpdates.bind(target,owner);
      timelineMutated = owner && this.memoryUpdates.observeTimeline(target,snapshot.entries) > 0;
    }
    if (['state.update','watchdog.stall','watchdog.clear','action.start'].includes(type))projectWatchdog(v,type,d);
    if (type === 'task.update' && matchesHelper) {
      if (Object.hasOwn(d,'tasks')) v.tasks = d.tasks;
      if (Object.hasOwn(d,'goals')) v.goals = d.goals;
      this.workInspectorScope = this.inspectorScope();
    }
    if (type === 'native.context' && matchesHelper) {v.native = d; this.nativeInspectorScope = this.inspectorScope();}
    if (type === 'coglet.status') {
      v.coglets = [...v.coglets.filter(c => c.name !== d.name),{...v.coglets.find(c => c.name === d.name),...d}];
    }
    if (type === 'error') v.errors = [...v.errors,event].slice(-this.limit);
    if (type !== 'memory.update' && type !== 'memory.timeline' && type !== 'memory.world' && type !== 'state.update' && type !== 'task.update' && type !== 'native.context' && (type!=='presence.update' || d.milestoneText)) v.recent_events = [...v.recent_events,feedEvent].slice(-this.limit);
    // No subscriber needs a wire frame yet; the sanitized projection above is
    // still retained for reconnect snapshots.
    if (this.clients.size) {
      const frame = `id: ${feedEvent.id}\nevent: ${feedEvent.type}\ndata: ${JSON.stringify(feedEvent)}\n\n`;
      for (const res of this.clients) this.write(res,frame);
    }
    this.projectPresence(type,d);
    this.projectBuild(type,d);
    this.projectSpatial(type,d);
    if (timelineMutated || ['chat.message','action.result','skill.recall','memory.world'].includes(feedEvent.type)) {
      if (d.body) this.observeMemory(d.body);
      this.emit('memory.update',this.memorySnapshot());
    }
    return event;
  }
  projectPresence(type,data={}) {
    let d=data, input=type;
    if(type==='trace.action') {
      input=data.phase==='result'?'action.result':'action.start';
    } else if(type==='action.result') {
      const outcome=actionOutcome(data.receipt);
      // Connector outcomes are preferred when transport tracing is installed.
      if(this.transportTrace && outcome.source!=='controller') {
        input='action.settled';
      } else d={...data,...outcome};
    } else if(!['action.start','state.update','task.update','intent.report','loop.activity','controller.job.ended','tick','watchdog.stall','watchdog.clear'].includes(type))return;
    let presence=this.face.consume(input,d,this.view);
    if (this.view.status.thinking && !['working','snag','revising','done'].includes(presence.mood) && this.view.status.connected !== false && !this.view.status.watchdog)
      presence={mood:'thinking',label:'💭 Thinking…',detail:'',milestoneText:null};
    const previous=this.view.presence;
    const body=bodyId(this.view.status.body);
    if(body!==previous.body || presence.mood!==previous.mood || presence.label!==previous.label || presence.detail!==previous.detail || presence.milestoneText)
      this.emit('presence.update',{...presence,body});
  }
  write(res,frame) {
    if (res.writableLength + Buffer.byteLength(frame) > 1048576) {res.destroy();return;}
    if (!res.write(frame) && !this.draining.has(res)) {
      const timer=setTimeout(()=>{this.draining.delete(res);res.destroy();},5000);
      this.draining.set(res,timer);
      res.once('drain',()=>{clearTimeout(timer);this.draining.delete(res);});
    }
  }
  error(value) {
    const data = typeof value === 'string' ? {message:value} : value;
    return this.emit('error',{...data,hint:hint(data)});
  }
  stream(req,res) {
    if (this.clients.size >= 20) {res.writeHead(503);res.end();return;}
    res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache','connection':'keep-alive','x-accel-buffering':'no'});
    const snap = this.snapshot();
    // The browser refreshes /api/build-plan after every snapshot. Defer large
    // geometry to that response so reconnects retain the complete team plan.
    const {recent_events,errors,thoughts,chat,...current}=snap;
    if (Buffer.byteLength(JSON.stringify(current)) > 524288) delete snap.build_plan;
    // Histories duplicate streamed data; trim the projection, never live state.
    while (Buffer.byteLength(JSON.stringify(snap)) > 524288) {
      // Diagnostics can repeat large wire frames. Shed those before conversation;
      // a busy turn must not evict the session's small chat transcript.
      const items = [recent_events,errors,thoughts,chat].find(items=>items.length);
      if (!items) break;
      items.splice(0,Math.ceil(items.length/2));
    }
    this.write(res,`retry: 1500\nevent: snapshot\ndata: ${JSON.stringify(snap)}\n\n`);
    this.clients.add(res);
    const heartbeat = setInterval(() => this.write(res,': heartbeat\n\n'),15000);
    res.on('close',()=>{clearInterval(heartbeat);clearTimeout(this.draining.get(res));this.draining.delete(res);this.clients.delete(res);});
  }
  // Ephemeral companion partials: streamed to Flightdeck only. No id, view, trace or chat retention, so a
  // partial can never be replayed on reconnect or mistaken for an admitted turn.
  voiceMirror(data) {
    if(!this.clients.size)return;
    const frame=`event: voice.hud\ndata: ${JSON.stringify(data)}\n\n`;
    for(const res of this.clients)this.write(res,frame);
  }
  close() {this.detachUsage?.();for(const timer of this.draining.values())clearTimeout(timer);this.draining.clear();for(const res of this.clients) res.end();this.clients.clear();}
}
export function createSidecarHandler(sidecar, {html,origin,chat,steer,captureVoiceChat,prewarm,cancel,history,selectHelper,spawnHelper,action,undoCreative,previewDecision,getState,getTasks,getModels,setModels,getSlowLoop,proposeFactoryPatch,voiceContext,voiceHud=()=>{},voice={}}) {
  if (!origin || new URL(origin).origin!==origin || !['http:','https:'].includes(new URL(origin).protocol) || !['127.0.0.1','localhost','[::1]'].includes(new URL(origin).hostname)) throw Error('Loopback origin required');
  const handleVoice=voiceRoutes({sidecar,chat,captureVoiceChat,...voice});
  const handlePCM=pcmVoiceRoute({sidecar,voiceHud,chat,captureVoiceChat,voiceContext,...voice});
  const handleRealtime=realtimeRoutes({sidecar,chat,captureVoiceChat,...voice});
  return async (req,res) => {
    const path = req.url;
    const asset = req.method === 'GET' && inspectorAssets(path);
    const traceRequest=path==='/api/trace' || path==='/api/trace?format=md';
    if (path === '/api/models' && !(req.method === 'GET' ? getModels : (setModels ?? getModels))) return false;
    if (path === '/api/factory/patches' && !(req.method === 'POST' && proposeFactoryPatch)) return false;
    const timelineRequest=req.method==='GET' && /^\/api\/timeline\?/.test(path);
    const kbRequest=req.method==='GET' && /^\/api\/kb\/(search|read)(\?|$)/.test(path);
    const json = (code,data) => {res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(sanitize(data)));};
    if (path === '/api/helper/spawn') { await helperSpawnRequest(req,json,origin,spawnHelper); return true; }
    if (!asset && !traceRequest && !kbRequest && !timelineRequest && path !== '/' && !['/api/creative-undo','/api/build-plan','/api/factory/patches','/api/introspect/slow-loop','/api/models','/api/history','/api/overview','/api/stream','/api/chat','/api/cancel','/api/helper','/api/action','/api/preview','/api/state','/api/tasks','/api/voice/pcm','/api/voice/prewarm','/api/voice/hud','/api/voice/stt','/api/voice/tts','/api/voice/session','/api/voice/turn','/api/voice/end'].includes(path)) return false;
    try {
      if (req.headers.origin && req.headers.origin !== origin) throw Error('Foreign origin');
      // Defend localhost endpoints against DNS rebinding as well as cross-origin writes.
      if (origin && req.headers.host !== new URL(origin).host) throw Error('Foreign host');
      if (asset) {
        res.writeHead(200,{'content-type':asset[0]+'; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
        res.end(asset[1]);return true;
      }
      voiceTurnId(req.headers['x-craftmax-voice-turn']);
      if(path === '/api/voice/pcm') {
        if(req.headers.origin !== origin)throw Error('Exact voice Origin required');
        await handlePCM(req,res,json);return true;
      }
      if(path === '/api/voice/hud') {
        if(req.headers.origin !== origin)throw Error('Exact voice Origin required');
        if(req.method !== 'POST' || (req.headers['content-type'] ?? '').split(';')[0] !== 'application/json')throw Error('Expected JSON POST');
        let body='';const timer=setTimeout(()=>req.destroy(),1000);timer.unref();
        try {for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>1024)throw Error('Request too large');}}
        finally {clearTimeout(timer);}
        const value=JSON.parse(body);voiceHudLabel(value);
        // The server's selected roster entry owns the target, not client display data.
        value.helper=sidecar.view.bodies.find(b=>b.body===sidecar.view.status.body)?.name;
        sidecar.voiceMirror?.(voiceHudMirror(value));voiceHud(value);json(200,{accepted:true});return true;
      }
      if (['/api/voice/session','/api/voice/turn','/api/voice/end'].includes(path)) {
        if(req.headers.origin !== origin)throw Error('Exact voice Origin required');
        await handleRealtime(req,res,json);return true;
      }
      if (path==='/api/voice/prewarm' && req.headers.origin!==origin)throw Error('Exact voice Origin required');
      if (path.startsWith('/api/voice/') && path!=='/api/voice/prewarm') {await handleVoice(req,res,json);return true;}
      if (req.method === 'GET') {
        if(kbRequest) {
          // Offline, read-only memory/minecraft lookup (bounded; never reaches the Minecraft server).
          const url=new URL(path,origin),q=url.searchParams;
          if(url.pathname==='/api/kb/search')json(200,kbSearch({q:q.get('q')??'',category:q.get('category')||undefined,k:q.has('k')?Number(q.get('k')):undefined}));
          else json(200,kbRead(q.get('id')));
        }
        else if(traceRequest) {
          const trace=sidecar.traceSnapshot();
          if(path.endsWith('?format=md')) {res.writeHead(200,{'content-type':'text/markdown; charset=utf-8','cache-control':'no-store'});res.end(traceMarkdown(trace));}
          else json(200,trace);
        }
        else if (path === '/') {res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end(html.replace('<script>', () => '<script id="cm-boot-snapshot" type="application/json">'+JSON.stringify(sidecar.snapshot()).replaceAll('<','\\u003c')+'</script><script>'));}
        else if (path === '/api/build-plan') json(200,sidecar.buildSnapshot());
        else if (path === '/api/introspect/slow-loop') json(200,getSlowLoop ? await getSlowLoop() : sidecar.slowSnapshot());
        else if (path === '/api/history') json(200,await history());
        else if (timelineRequest) {
          const id = new URL(path,origin).searchParams.get('id');
          const timeline = sidecar.memoryContext?.timeline;
          const summary = timeline?.temporal.summary(id);
          if (!summary) json(404,{error:'Timeline summary unavailable'});
          else json(200,timeline.children(id));
        }
        else if (path === '/api/overview') json(200,sidecar.snapshot());
        else if (path === '/api/stream') sidecar.stream(req,res);
        else if (path === '/api/state') json(200,await getState());
        else if (path === '/api/tasks') json(200,await getTasks());
        else if (path === '/api/models' && getModels) json(200,await getModels());
        else throw Error('Method not allowed');
      } else if (req.method === 'POST') {
        if ((req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') throw Error('Expected application/json');
        const chunks=[];let bytes=0;
        for await(const chunk of req) {const buffer=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);bytes+=buffer.length;if(bytes>16384)throw Error('Request too large');chunks.push(buffer);}
        const p = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
        if (path === '/api/models' && setModels) {
          if (req.headers.origin !== origin) throw Error('Exact settings Origin required');
          json(200,await setModels(p));
        } else if (path === '/api/factory/patches' && proposeFactoryPatch) {
          if (req.headers.origin !== origin) throw Error('Exact Factory Origin required');
          json(200,await proposeFactoryPatch(p));
        } else if (path === '/api/chat') {
          if(typeof p.text !== 'string' || !p.text.trim()) throw Error('Expected nonempty text');
          if(Object.hasOwn(p,'steer')) {
            if(!steer || req.headers.origin!==origin)throw Error('Steering requires the Flightdeck Origin');
            json(200,await steer(p.text,p.steer));
          } else json(200,await chat(p.text,{source:p.source==='voice'?'voice':'web',timing:p.timing},req.headers['x-craftmax-voice-turn']));
        } else if (path === '/api/voice/prewarm') {
          if(!p || typeof p!=='object' || Array.isArray(p) || Object.keys(p).length)throw Error('Expected empty object');
          if(!prewarm)json(503,{error:'Prewarm not configured'});
          else json(202,prewarm());
        } else if (path === '/api/cancel') {
          if(p.body!==undefined && (typeof p.body!=='string' || !sidecar.view.bodies.some(b=>b.body===p.body)))throw Error('Invalid Stop target');
          json(200,await cancel({body:p.body,fleet:p.fleet===true}));
        }
        else if (path === '/api/helper') {if(typeof p.body !== 'string') throw Error('Expected body');json(200,await selectHelper(p.body));}
        else if (path === '/api/creative-undo') {
          if(!undoCreative || req.headers.origin!==origin)throw Error('Creative Undo requires exact Flightdeck Origin');
          json(200,await undoCreative(p));
        }
        else if (path === '/api/preview') {
          if (!previewDecision) throw Error('Preview decisions unavailable');
          if (req.headers.origin !== origin) throw Error('Exact preview Origin required');
          json(200,await sidecar.decidePreview(p,previewDecision));
        }
        else if (path === '/api/action') {
          // Host controls revalidate live ownership at dispatch without changing
          // the fleet lock, chat body, or HUD target.
          if(p.body!==undefined) {
            if(p.op!=='mc.stop' || !sidecar.view.bodies.some(b=>b.body===p.body))throw Error('Invalid Stop target');
            json(200,await action('mc.stop',{},p.body));
          } else json(200,await action(p.op,p.args ?? {}));
        }
        else if (path === '/api/models' && getModels) json(200,await getModels());
        else throw Error('Method not allowed');
      } else throw Error('Method not allowed');
    } catch(error) {sidecar.error({message:error.message});if(!res.headersSent) json(400,{error:error.message});else res.end();}
    return true;
  };
}
// Detect nested refusal/error receipts without converting dispatch acknowledgements to success.
export function failure(value) {
  if (!value || typeof value !== 'object') return null;
  if (value.error) return value.error;
  if (['refused','rejected','failed','stuck','cancelled','error','timeout','unknown'].includes(value.status)) return value;
  for(const child of Object.values(value)) {const found = failure(child);if(found) return found;}
  return null;
}
export function observeController(sidecar) {
  const seen = new Set(), metrics = new Map(), actions = new Map(), busSamples=[];
  return observation => {
    const {kind,name,event,reply,call_id,latency_ms} = observation;
    // Capture only acknowledged public hello and admitted command metadata.
    // These are observations, never a reconstructed or fabricated prompt.
    if(kind==='call.result' && !reply?.error && reply?.result && event) {
      if(event.type==='hello' && event.params?.app?.id==='craftmax')sidecar.registration=sanitize(event.params);
      if(event.type==='chat.send' && reply.result.accepted===true && sidecar.thread &&
          (event.params?.thread==null || event.params.thread===sidecar.thread))
        sidecar.lastCommand=sanitize({...event.params,thread:sidecar.thread});
    }
    if (kind === 'diagnostic') {sidecar.error({name,message:observation.message});return;}
    if (kind === 'coglet.status') {sidecar.emit(kind,observation);return;}
    if (kind === 'call.result') {
      if(Number.isFinite(latency_ms) && latency_ms>=0) {
        busSamples.push(latency_ms);if(busSamples.length>200)busSamples.shift();
        const ordered=[...busSamples].sort((a,b)=>a-b);
        sidecar.emit('state.update',{status:{bus_p95_ms:ordered[Math.ceil(ordered.length*.95)-1]}});
      }
      const m = metrics.get(name) ?? {calls:0,samples:[]};m.calls++;m.samples.push(latency_ms);m.samples=m.samples.slice(-200);metrics.set(name,m);
      const sorted=[...m.samples].sort((a,b)=>a-b);
      sidecar.emit('coglet.status',{name,health:sidecar.view.coglets.find(c=>c.name===name)?.health ?? 'running',calls:m.calls,p50_ms:sorted[Math.ceil(sorted.length*.5)-1],p95_ms:sorted[Math.ceil(sorted.length*.95)-1]});
      if(reply?.error) sidecar.error({name,...reply.error});
    }
    if (!event || kind !== 'event' || seen.has(event.id)) return;
    seen.add(event.id);if(seen.size>2000)seen.delete(seen.values().next().value);
    const p=event.params ?? {};
    // Reject before projecting onto any retained or streamed surface, not only
    // the chat transcript. Diagnostics include thread identity, never its text.
    if(['chat.message','chat.thought','chat.state'].includes(event.type) && !sidecar.notice({method:event.type,params:p},'controller')) return;
    sidecar.emit('bus',{publisher:name,event,direction:event.from?'-> Coglet':'<- Bus'});
    if(event.type === 'craftmax.act' || (['act','pull'].includes(event.type) && (p.actuator?.startsWith('mc_') || ['mc_query','mc_clear_status','mc_build_status'].includes(p.sensor)))) {
      const id=p.request_id ?? event.id, op=p.op ?? (p.actuator ?? p.sensor).replace('_','.');
      const attribution=attributePublisher(name);
      const message_id = attribution.origin==='builder' || op==='mc.stop' ? undefined : [...sidecar.view.chat].reverse().find(m=>m.role==='user')?.id;
      const envelope = p.args ?? {};
      const {body,deadline_s,wait_for,landmark,...flatArgs} = envelope;
      // Typed status sensors receive flat args at the Connector. An extra nested
      // args object must not supply a different job ID for a refused poll.
      const typedStatus=event.type==='pull' && ['mc_clear_status','mc_build_status'].includes(p.sensor);
      const args = typedStatus ? flatArgs : ['act','pull'].includes(event.type) ? envelope.args ?? flatArgs : p.args;
      const task_id=/^factory\/builder\/(.+)$/.exec(name ?? '')?.[1];
      actions.set(id,{id,op,args,body:typedStatus ? body : p.body ?? body,...attribution,task_id,publisher:name,message_id,started:Date.now()});
      if(actions.size>500)actions.delete(actions.keys().next().value);
      sidecar.emit('action.start',{...actions.get(id),direction:'-> Minecraft',status:'running'});
    }
    if(event.type === 'craftmax.act.result' || event.type === 'answered') {
      const id=p.request_id, start=actions.get(id);
      if(start) {const outcome=actionOutcome(p);if(['done','rejected','failed','stuck','cancelled','timed_out'].includes(outcome.status))actions.delete(id);sidecar.emit('action.result',{...start,receipt:p,...outcome,latency_ms:Date.now()-start.started,direction:'<- Minecraft'});if(unsuccessful(outcome.status))sidecar.error({op:start.op,receipt:p});}
    }
    const bad=failure(p);if(bad && !['answered','craftmax.act.result'].includes(event.type))sidecar.error({event:event.type,receipt:bad});
  };
}
