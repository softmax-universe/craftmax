import { createHash, randomUUID } from 'node:crypto';
import { areaBox } from './native-parcels.mjs';
import { actWithApproach } from './native-approach.mjs';

const principal = (kind, value) => `${kind}:${createHash('sha256').update(value).digest('hex')}`;
const done = r => r?.source === 'adapter' && r.result?.status === 'done';
const terminal = r => r?.source === 'adapter' && ['done','failed','rejected','cancelled'].includes(r.result?.status);
const stopped = () => ({source:'local',result:{status:'cancelled',code:'parcel_interrupted'}});
function split(boxes, n) {
  const parts=[...boxes];
  while(parts.length<n){const candidates=parts.flatMap((b,i)=>['x','z'].map(axis=>({i,axis,span:b[axis+'2']-b[axis]}))).sort((a,b)=>b.span-a.span);const s=candidates[0];if(!s?.span)break;const b=parts[s.i],m=b[s.axis]+Math.floor(s.span/2);parts.splice(s.i,1,{...b,[s.axis+'2']:m},{...b,[s.axis]:m+1});}
  return parts;
}

// Native Coglet owns assignment, overlapping reservations, receipts, cancellation
// leases and reports. This host adapter only translates geometry and performs
// the already-authorized Connector call for each committed body.work command.
export class NativeManyBodies {
  constructor({brain,changed=()=>{},workers}) { Object.assign(this,{brain,changed,workers}); this.installation=null; this.inFlight=new Map(); this.metadata=new Map(); this.reservations=[]; this.logicalTime=0; this.direct=new Set(); }
  hasWorkers(leader) { return [...(leader.advertisedOps??[])].filter(op=>['mc.fill_area','mc.clear_area'].includes(op)).some(op=>this.workers(leader,op).some(w=>w!==leader)); }
  assigned(body){return this.inFlight.has(body);}
  goal(body){return this.inFlight.get(body)?.goal;}
  correlation(body){return this.inFlight.get(body)?.turn;}
  admitEffect(body,op,args){
    const box=areaBox(op,{...args,hollow:false},Infinity); if(!box)return {};
    const own=this.inFlight.get(body)?.assignment?.parcel?.id;
    for(const held of this.reservations){if(own&&held.assignment.parcel.id===own)continue;const r=held.assignment.parcel.region;
      if(box.x<r.max[0]&&r.min[0]<=box.x2&&box.z<r.max[2]&&r.min[2]<=box.z2&&box.y<r.max[1]&&r.min[1]<=box.y2)return;}
    for(const held of this.direct) { const r=held.box; if(held.body!==body&&['x','y','z'].every(k=>box[k]<=r[k+'2']&&r[k]<=box[k+'2']))return; }
    const held={body,box}; this.direct.add(held); return {release:()=>this.direct.delete(held)};
  }
  recovered(body){for(const held of this.direct)if(held.body===body)this.direct.delete(held);const active=this.inFlight.get(body);this.inFlight.delete(body);if(active)this.metadata.delete(active.assignment.parcel.id);}
  interrupt(body){const f=this.inFlight.get(body);if(f)f.interrupted=true;}
  async ensure(leader,op) {
    if(this.installation)return this.installation;
    const all=[leader,...this.workers(leader,op).filter(w=>w!==leader)];
    const workers=[...new Map(all.map(w=>[w.body,w])).values()];
    if(workers.length<2)return null;
    const key=`${this.brain.owner}:${this.brain.env.CRAFTMAX_WORLD??'default-local'}`;
    const brain=Object.fromEntries(['fast','slow','face','factory','memory'].map(k=>[k,principal('coglet',`${key}:${k}`)]));
    const config={brain,workers:workers.map(w=>({coglet:principal('coglet',`${key}:worker:${w.body}`),body:principal('surface',w.body),skills:['build']}))};
    const byCog=new Map(workers.map((w,i)=>[config.workers[i].coglet,w]));
    await this.brain.many('open',{config});
    this.installation={config,byCog,workers};
    return this.installation;
  }
  async stepAll() { for(let n=0;n<64;n++){this.logicalTime=Math.max(this.logicalTime+1000,Date.now()*1000);const r=await this.brain.many('step',{logical_time:this.logicalTime});if(!r.stepped) return;} throw Error('native many-body routing did not quiesce'); }
  async refreshReservations(install) {
    const commands=await this.brain.many('commands');
    const flights=await this.brain.many('memory',{service:install.config.brain.fast});
    const settled=new Set(flights.map(r=>r.receipt?.assignment?.parcel?.id).filter(Boolean));
    this.reservations=commands.filter(c=>c.action?.capability==='body.work'&&!settled.has(c.action.args.assignment.parcel.id)).map(c=>({assignment:c.action.args.assignment}));
  }
  async run(leader,action,op,args,more,epoch) {
    const install=await this.ensure(leader,op); if(!install)return null;
    const eligible=new Set([leader,...this.workers(leader,op)]);
    if(!install.workers.includes(leader)||install.workers.some(w=>!eligible.has(w)||!w.current(w.epoch)||w.needsRecovery||w.pausing||!w.advertisedOps?.includes(op)))return null;
    if(!Array.isArray(more)||more.length>7)throw Error('invalid committed parcel group');
    const boxes=[args,...more].map(a=>areaBox(op,a));
    if(boxes.some((b,i)=>!b||boxes.slice(0,i).some(p=>['x','y','z'].every(k=>p[k]<=b[k+'2']&&b[k]<=p[k+'2']))))throw Error('invalid committed parcel group');
    const parts=split(boxes,install.workers.length); if(parts.length<2)return null;
    if(parts.some(box=>[...this.direct].some(held=>['x','y','z'].every(k=>box[k]<=held.box[k+'2']&&held.box[k]<=box[k+'2']))))return null;
    const pending=new Map();
    const parcels=parts.map((box)=>{const id=randomUUID();const a={...args,...box};pending.set(id,a);this.metadata.set(id,{op,args:a,leader:leader.body,turn:action.correlation_id});return {id,skill:'build',region:{space:this.brain.env.CRAFTMAX_WORLD??'world',min:[box.x,box.y,box.z],max:[box.x2+1,box.y2+1,box.z2+1]},resources:[]};});
    await this.brain.many('submit',{parcels}); await this.stepAll();
    const commands=(await this.brain.many('commands')).filter(c=>!c.attempted&&pending.has(c.action.args.assignment.parcel.id));
    const dispatched=[];
    for(const command of commands){const assignment=command.action.args.assignment,worker=install.byCog.get(command.worker);if(!worker)throw Error('native assigned an uninstalled body');
      if(assignment.body!==principal('surface',worker.body)||assignment.parcel.region.space!==(this.brain.env.CRAFTMAX_WORLD??'world'))throw Error('native assignment scope mismatch');
      const meta=this.metadata.get(assignment.parcel.id); this.inFlight.set(worker.body,{goal:worker.activeGoal,turn:action.correlation_id,assignment,command,worker,epoch:worker.epoch});
      this.logicalTime=Math.max(this.logicalTime+1000,Date.now()*1000);
      dispatched.push({command,assignment,worker,meta}); }
    // Mark every native output attempted before beginning any adapter call.
    for(const {command} of dispatched){this.logicalTime=Math.max(this.logicalTime+1000,Date.now()*1000);await this.brain.many('publish',{worker:command.worker,action:command.action.id,logical_time:this.logicalTime});}
    await this.refreshReservations(install);
    const outcomes=await Promise.all(dispatched.map(async ({command,assignment,worker,meta})=>{
      const result=await this.execute(worker,action,meta.op,meta.args,this.inFlight.get(worker.body)?.epoch);
      if(this.inFlight.get(worker.body)?.assignment!==assignment)return {body:worker.body,args:meta.args,receipt:stopped()};
      if(!terminal(result)){worker.needsRecovery=true;return {body:worker.body,args:meta.args,receipt:result};}
      await this.brain.many('receipt',{body:assignment.body,action:command.action.id,receipt:{assignment,outcome:result.result.status==='done'?'completed':'failed'}});
      this.inFlight.delete(worker.body);this.metadata.delete(assignment.parcel.id);return {body:worker.body,args:meta.args,receipt:result};
    }));
    await this.stepAll(); await this.refreshReservations(install);
    const allReports=await this.brain.many('memory',{service:install.config.brain.fast});
    const reports=allReports.filter(r=>pending.has(r.receipt?.assignment?.parcel?.id));
    const allDone=outcomes.length===parts.length&&outcomes.every(x=>done(x.receipt));
    return {source:'coordinator',result:{status:allDone?'done':outcomes.find(x=>!done(x.receipt))?.receipt.result?.status??'failed',code:allDone?'parcels_done':'parcel_incomplete',evidence:{parcels:outcomes.map(x=>({body:x.body,args:x.args,receipt_id:x.receipt.id,source:x.receipt.source,status:x.receipt.result?.status,code:x.receipt.result?.code,completed:x.receipt.result?.evidence?.completed})),reports}}};
  }
  async execute(worker,action,op,args,epoch) {
    const live=()=>worker.current(epoch)&&!worker.pausing&&worker.deckOpen()&&!worker.needsRecovery&&!this.inFlight.get(worker.body)?.interrupted;
    if(!live())return stopped();
    worker.lease??=worker.bodyBinding.acquire('slow');
    try { const receipt=await actWithApproach({act:(o,a,d)=>worker.bodyBinding.act(worker.lease,o,a,{deadline_s:d,admit:live}),op,args,deadline_s:10,playProfile:worker.playProfile,shouldContinue:live});
      worker.observeBuild({op,args,receipt,turn:action.correlation_id}); return receipt;
    } catch { return {source:'local',result:{status:'timed_out',code:'parcel_receipt_unknown'}}; }
  }
  async cancelConfirmed(body){
    const active=this.inFlight.get(body); if(!active)return false;
    const {assignment,command,worker}=active;
    await this.brain.many('cancel',{assignment}); await this.stepAll();
    const cancel=(await this.brain.many('commands')).find(c=>c.action?.capability==='body.cancel'&&c.action.args.assignment.parcel.id===assignment.parcel.id&&!c.attempted);
    if(!cancel)throw Error('native cancel command missing after confirmed adapter Stop');
    this.logicalTime=Math.max(this.logicalTime+1000,Date.now()*1000);
    await this.brain.many('publish',{worker:cancel.worker,action:cancel.action.id,logical_time:this.logicalTime});
    await this.brain.many('receipt',{body:assignment.body,action:cancel.action.id,receipt:{assignment,outcome:'drained'}});
    await this.stepAll();this.inFlight.delete(body);this.metadata.delete(assignment.parcel.id);await this.refreshReservations(this.installation);return true;
  }
}
