// Live, host-verified Skill-Memory for a deliberately narrow typed objective.
// No simulator or model-generated objective/rollback authority is used here.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, open, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { classifyRequest } from '../skills/cogent/gap-classifier.mjs';
import { synthesizeSkill } from '../skills/cogent/synthesizer.mjs';
import { createLiveTrialVerifier, LiveTrialError } from '../skills/cogent/live-trial.mjs';
import { reloadSynthesizedSkills, skills } from '../skills/cogent/library.mjs';
import { ALL_OPERATIONS } from '../skills/cogent/adapter.mjs';
import { validateContract, validateReceipt } from '../skills/cogent/schema.mjs';
import {previewApproval} from './creative-preview.mjs';
import {buildProfile,composeComposition,checkBuildBaseline,checkPlaced,checkPlaceReceipt,observedBlock} from './skill-build-profile.mjs';

const axes = ['x','y','z'];
const point = {type:'object',additionalProperties:false,required:axes,properties:{
  x:{type:'integer',minimum:-30000000,maximum:30000000},
  y:{type:'integer',minimum:-2048,maximum:2047},
  z:{type:'integer',minimum:-30000000,maximum:30000000}}};
export const skillActuator = {name:'mc_learn_route',
  description:'Learn or reuse a verified fixed route: visit explicit integer waypoints in order (1..4). Use for a missing movement composition, not arbitrary build/craft goals. Host generates sandboxed code, tries at most 3 live trials, checks real Adapter arrival receipts and fresh state, restores the starting cell after known failure, then saves Skill-Memory for identical body/owner/waypoints. No simulation. Returns terminal proof, not admission. Never invent coordinates; ask if ambiguous. Report face_text concisely. Missing body primitives use factory_ticket.',
  args:{type:'object',additionalProperties:false,required:['body','waypoints'],properties:{
    body:{type:'string',pattern:'^h_[0-9A-Za-z_-]+$',maxLength:72},
    waypoints:{type:'array',minItems:1,maxItems:4,items:point}}}};
const fatal = message => new LiveTrialError(message,{fatal:true});
const same = (a,b) => axes.every(k=>a?.[k]===b?.[k]);
const arrived = (a,b) => a&&b&&Math.hypot(...axes.map(k=>a[k]-b[k]))<=1;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Production source composer, NOT a canned simulator/fixture result. Each route
// becomes a new request-specific bounded FSM and still needs live qualification.
export function composeRoute({request}) {
  const {skillId,waypoints} = request;
  const steps = waypoints.map((p,i)=>`if (mem.next === ${i}) { mem.next = ${i+1}; return {act:{kind:'goto',x:${p.x},y:${p.y},z:${p.z},r:1,timeout:10,tag:'leg-${i}'}}; }`).join('\n');
  return `export default {id:'${skillId}',description:'Verified fixed waypoint route',requiredOps:['mc.goto'],phrases:['route ${skillId}'],step(obs,mem) {
    if (mem.next === undefined) mem.next = 0;
    if (obs.act && obs.act.status !== 'done') return {failed:'arrival refused'};
    ${steps}
    return {done:true};
  }};`;
}

export class SkillController {
  constructor({connector,body,owner,synthesizedDir,registration,isLive=()=>true,provider=input=>input.request.steps?composeComposition(input):composeRoute(input),approve=previewApproval(connector),stateTimeoutMs=3000}) {
    if(!connector?.routes || typeof registration!=='function' || !synthesizedDir || typeof provider!=='function')throw Error('live skill host configuration required');
    Object.assign(this,{connector,body,owner,synthesizedDir,registration,isLive,provider,approve,stateTimeoutMs});
    this.current=null;this.closed=false;this.blocked=false;
  }
  active(body){return body===this.body&&!!this.current;}
  cancel(body=this.body){if(body===this.body&&this.current)this.current.revoked=true;}
  close(){this.closed=true;this.cancel();}
  #check(ctx) {
    if(this.closed||ctx.revoked||!this.isLive()||this.connector.routes.get(this.body)!==ctx.route)throw fatal('live skill custody lost; reconcile without replay');
  }
  #state(ctx, state) {
    this.#check(ctx);validateContract(state,'events/mc.state.json');
    const owner=state.data.owner;
    if(state.body!==this.body||owner.player!==this.owner||owner.online!==true||!owner.stop_epoch)throw fatal('pinned owner/Stop custody unavailable');
    if(ctx.stopEpoch!==undefined&&(ctx.stopEpoch!==owner.stop_epoch||ctx.presenceEpoch!==owner.presence_epoch))throw fatal('owner custody changed');
    ctx.stopEpoch=owner.stop_epoch;ctx.presenceEpoch=owner.presence_epoch;
    if(state.data.task!==null)throw fatal('body busy; do not adopt another action');
    return state;
  }
  #receipt(ctx,raw,op,payload) {
    this.#check(ctx);
    if(raw?.source!=='adapter'||typeof raw.id!=='string'||!raw.id||ctx.ids.has(raw.id))throw fatal(`exact unique Adapter receipt required (${raw?.source}/${raw?.result?.code}); reconcile without replay`);
    ctx.ids.add(raw.id);
    validateReceipt(raw.result,op,payload);
    return raw.result;
  }
  async #send(ctx,op,payload) {
    this.#check(ctx);
    if(ctx.profile&&(!ctx.lease||await ctx.lease.refresh()!==true))throw fatal('preview approval revoked; reconcile without replay');
    this.#check(ctx);
    // Respect the negotiated Connector pacing BEFORE the one and only send.
    // This is not a retry of a local/protocol/unknown outcome.
    const server=this.connector.servers?.get(ctx.route.server);
    if(server) {
      const now=this.connector.options.now();
      const wait=Math.max(server.lastSend+server.connectionGap,server.bodyNext.get(this.body)??-Infinity)-now;
      if(wait>0)await delay(Math.ceil(wait)+2);
    }
    this.#check(ctx);
    return this.connector.act(op,this.body,payload.args,{deadline_s:payload.deadline_s,
      ...(ctx.lease?{previewLease:ctx.lease.previewLease}:{}),
      admit:()=>!this.closed&&!ctx.revoked&&this.isLive()&&this.connector.routes.get(this.body)===ctx.route&&(!ctx.lease||ctx.lease.valid()===true)});
  }
  async #fresh(ctx) {
    this.#check(ctx);
    // mc.query causes the real Adapter's afterResult state emission. Subscribe
    // before dispatch; cached bridge pulls are never objective witnesses.
    let timer, listener, barrier, accept;
    const buffered=[];
    const pending=new Promise((resolve,reject)=>{
      accept=state=>{
        if(barrier===undefined){buffered.push(structuredClone(state));return;}
        if(state.seq<=barrier||(ctx.seq!==undefined&&state.seq<=ctx.seq))return;
        try {this.#state(ctx,state);ctx.seq=state.seq;resolve(structuredClone(state));}
        catch(e){reject(e);}
      };
      timer=setTimeout(()=>reject(fatal('fresh Adapter state deadline exceeded')),this.stateTimeoutMs);
      listener=({server,message})=>{
        if(server!==ctx.route.server||message?.method!=='mc.state'||message.params?.body!==this.body)return;
        accept(message.params);
      };
      this.connector.on('notification',listener);
    });
    // Attach the rejection handler before waiting for the query terminal result.
    pending.catch(()=>{});
    try {
      const payload={body:this.body,deadline_s:2,args:{what:'inventory'}};
      const raw=await this.#send(ctx,'mc.query',payload);
      const receipt=this.#receipt(ctx,raw,'mc.query',payload);
      if(receipt.status!=='done')throw fatal('fresh-state query refused');
      barrier=this.connector.receiptSequence?.(raw);
      if(!Number.isSafeInteger(barrier)||barrier<0)throw fatal('query receipt ordering unavailable');
      for(const state of buffered)accept(state);
      return await pending;
    } finally {clearTimeout(timer);this.connector.off('notification',listener);}
  }
  async #act(ctx,op,payload,{cleanup=false}={}) {
    this.#check(ctx);
    const next=ctx.expected[ctx.acts.length];
    if(!cleanup) {
      if(ctx.profile) {
        const {kind,...args}=next??{};if(kind==='goto')args.r=1;
        const equal=JSON.stringify(Object.entries(payload.args).sort())===JSON.stringify(Object.entries(args).sort());
        if(op!==`mc.${kind}`||payload.body!==this.body||payload.deadline_s!==10||!equal)throw fatal('candidate action outside typed ExpectedDelta composition');
        if(op==='mc.place') {
          const state=await this.#fresh(ctx);
          if(observedBlock(state,next)!=='minecraft:air')throw fatal('target no longer explicit air');
          ctx.placeAttempted=true;
        }
      } else if(op!=='mc.goto'||!next||!same(payload.args,next)||payload.args.r!==1||payload.deadline_s!==10||Object.keys(payload.args).sort().join(',')!=='r,x,y,z')throw Error('candidate action outside typed ExpectedDelta route');
    }
    validateContract(payload,`ops/${op}.json`);
    const raw=await this.#send(ctx,op,payload);
    // Keep the complete Connector envelope for memory/evidence; never synthesize
    // provenance from an unwrapped result. Runner receives only validated result.
    ctx.envelopes.push(structuredClone(raw));
    const receipt=this.#receipt(ctx,raw,op,payload);
    if(!cleanup)ctx.acts.push({payload:structuredClone(payload),receipt:structuredClone(raw)});
    if(ctx.profile&&op==='mc.place') {
      if(!checkPlaceReceipt(receipt,next))throw fatal('exact placement delta receipt required; no rollback or retry');
      checkPlaced(await this.#fresh(ctx),next);
    }
    return receipt;
  }
  #verifier(ctx) {
    const config={app:'craftmax',body:this.body,owner:this.owner,state:'mc_state',operations:Object.fromEntries(ctx.ops.map(op=>[op,op.replace('.','_')]))};
    // Pin the catalog to this exact immutable Connector route; every IO call
    // still checks route identity, so replacement can never use stale grants.
    const catalog=this.registration();
    const io={
      registry:async()=>{this.#check(ctx);return {apps:[{...catalog,connected:true,unchecked:[]}]};},
      pull:async()=>this.#fresh(ctx),
      act:async(name,payload)=>this.#act(ctx,name.replace('_','.'),payload),
    };
    const snapshot=async({phase}={})=>{
      const state=await this.#fresh(ctx);
      if(ctx.profile&&phase==='before')checkBuildBaseline(ctx.profile,state);
      return {pos:state.data.pos,hp:state.data.hp,inventory:state.data.inventory,state};
    };
    const unchanged=(before,after)=>before.hp===after.hp&&JSON.stringify(before.inventory)===JSON.stringify(after.inventory);
    const port={snapshot,
      verifyExpectedDelta:async({before,after})=>{
        this.#check(ctx);
        if(ctx.profile) {
          const proved=ctx.acts.length===ctx.expected.length&&ctx.acts.every((a,i)=>{
            const step=ctx.expected[i],r=a.receipt.result;
            return step.kind==='place'?checkPlaceReceipt(r,step):r.status==='done'&&r.code==='arrived'&&arrived(r.evidence.pos,step);
          });
          if(!proved)return false; // Incomplete pre-place trials may still restore and retry.
          for(const p of ctx.profile.placements)checkPlaced(after.state,p);
          const lastMove=ctx.expected.findLast(s=>s.kind==='goto');
          return proved&&arrived(after.pos,lastMove)&&unchanged(before,after);
        }
        return ctx.acts.length===ctx.expected.length&&ctx.acts.every((a,i)=>a.receipt.result.status==='done'&&a.receipt.result.code==='arrived'&&arrived(a.receipt.result.evidence.pos,ctx.expected[i]))&&arrived(after.pos,ctx.expected.at(-1))&&unchanged(before,after);
      },
      cleanup:async({before})=>{
        if(ctx.placeAttempted)throw fatal('block mutation attempted; retain partial effects for reconciliation, never dig or retry');
        // Only goto is admitted, so rollback can affect only this body's cell.
        // Never stop/rollback after route, owner or Stop revocation/uncertainty.
        let after=await snapshot();
        if(!unchanged(before,after))throw fatal('unexpected health/inventory delta; manual reconciliation required');
        if(!same(after.pos,before.pos)) {
          const payload={body:this.body,deadline_s:10,args:{...before.pos,r:1}};
          const receipt=await this.#act(ctx,'mc.goto',payload,{cleanup:true});
          if(receipt.status!=='done'||!same(receipt.evidence.pos,before.pos))return false;
          after=await snapshot();
        }
        const restored=same(after.pos,before.pos)&&unchanged(before,after);
        if(restored)ctx.acts=[];
        return restored;
      }};
    return createLiveTrialVerifier({io,config,port,maxTrials:3});
  }
  async run(input) {
    const profile=input?.steps?buildProfile(input,this.body):null;
    if(!profile&&(!input||Object.keys(input).some(k=>!['body','waypoints'].includes(k))||input.body!==this.body||!Array.isArray(input.waypoints)||input.waypoints.length<1||input.waypoints.length>4))throw Error('invalid typed route');
    const waypoints=profile?null:input.waypoints.map(p=>{
      if(!p||Object.keys(p).sort().join(',')!=='x,y,z')throw Error('invalid waypoint');
      validateContract({body:this.body,deadline_s:10,args:p},'ops/mc.goto.json');return {x:p.x,y:p.y,z:p.z};
    });
    if(this.current||this.blocked)throw Error('skill controller busy or reconciliation required');
    const route=this.connector.routes.get(this.body);
    const ops=profile?.ops??['mc.goto'];
    const gap=classifyRequest({request:{requiredOps:profile?.requiredOps??['mc.goto','mc.query']},advertisedOps:route?.capabilities.ops??[]});
    if(gap.kind==='missing_capability')return {...gap,face_text:'This route needs a missing body primitive; use factory_ticket to persist the gap.'};
    if(profile&&route?.capabilities.creative!==true)throw Error('creative mode required for typed composition');
    const ctx={route,profile,ops,expected:profile?.steps??waypoints,ids:new Set(),acts:[],envelopes:[],revoked:false};this.current=ctx;
    const fence=({server,message})=>{
      if(server!==route.server||message?.params?.body!==this.body)return;
      const owner=message.params.data?.owner;
      if(['body.gone','body.appeared','body.stopped'].includes(message.method)||
        (owner&&(owner.player!==this.owner||owner.online!==true||
          (ctx.stopEpoch!==undefined&&(owner.stop_epoch!==ctx.stopEpoch||owner.presence_epoch!==ctx.presenceEpoch)))))ctx.revoked=true;
    };
    this.connector.on('notification',fence);
    const key=digest(profile?{profile:'creative-composition-v1',body:this.body,owner:this.owner,steps:profile.steps}:{body:this.body,owner:this.owner,waypoints}),manifest=join(this.synthesizedDir,`${key}.json`);
    try {
      this.#check(ctx);
      if(profile) {
        ctx.lease=await this.approve({body:this.body,request:profile.request,route,current:()=>this.current===ctx&&!ctx.revoked&&!this.closed&&this.isLive()});
        if(!ctx.lease||!ctx.lease.previewLease||ctx.lease.valid()!==true||typeof ctx.lease.refresh!=='function')throw fatal('exact preview approval required');
        this.#check(ctx);
      }
      await reloadSynthesizedSkills({synthesizedDir:this.synthesizedDir,advertisedOps:ALL_OPERATIONS});
      let saved;
      try {saved=JSON.parse(await readFile(manifest,'utf8'));}catch(e){if(e.code!=='ENOENT')throw fatal('Skill-Memory manifest unreadable');}
      const verifyLive=this.#verifier(ctx);
      const release=async()=>{
        if(!ctx.lease||ctx.leaseReleased)return;
        // Release is part of qualification, before any source/manifest publish.
        // Mark attempted first: an uncertain release must not be replayed.
        ctx.leaseReleased=true;
        try {await ctx.lease.release();}catch(error){throw fatal(`preview cleanup failed: ${error.message}`);}
      };
      const verifyCandidate=async candidate=>{
        const proof=await verifyLive(candidate);
        await release();
        return proof;
      };
      if(saved) {
        const skill=skills[saved.skillId];
        if(saved.key!==key||saved.mode!=='live'||!skill?.synthesized||skill.digest!==saved.digest)throw fatal('Skill-Memory identity/proof mismatch');
        let verification;
        try {verification=await verifyCandidate({skill,advertisedOps:ops,maxTicks:12});}
        catch(error) {
          if(error.fatal)this.blocked=true;
          return {kind:'reuse_failed',fatal:!!error.fatal,receipts:ctx.envelopes,
            face_text:error.fatal?'I could not verify the saved route safely; I stopped and need reconciliation.':'The saved route failed verification; cleanup was verified. Nothing was replayed.'};
        }
        return {kind:'reused',skillId:skill.id,verification,receipts:ctx.envelopes,face_text:profile?'I reused the saved composition and verified its receipts and fresh block deltas.':'I reused the saved route and verified every waypoint in the live world.'};
      }
      const skillId=`${profile?'composition':'route'}-${key.slice(0,20)}-${randomUUID().slice(0,8)}`;
      const result=await synthesizeSkill({request:{text:profile?'Execute the exact approved typed composition':'Visit the explicit waypoints in order',requiredOps:ops,skillId,...(profile?{steps:profile.steps}:{waypoints})},advertisedOps:ops,provider:this.provider,verifyCandidate,synthesizedDir:this.synthesizedDir,maxAttempts:3,maxTicks:12});
      if(result.kind!=='synthesized') {
        if(result.fatal)this.blocked=true;
        return {...result,receipts:ctx.envelopes,face_text:result.fatal?'I could not verify the skill safely; I stopped trials and need reconciliation.':'The skill failed verification after bounded trials; cleanup was verified. Nothing was learned.'};
      }
      this.#check(ctx);
      await mkdir(this.synthesizedDir,{recursive:true,mode:0o700});
      const temp=`${manifest}.${randomUUID()}.tmp`,handle=await open(temp,'wx',0o600);
      try {await handle.writeFile(JSON.stringify({key,mode:'live',skillId:result.skillId,digest:skills[result.skillId].digest,...(profile?{steps:profile.steps}:{waypoints}),receipts:ctx.envelopes}));await handle.sync();}finally{await handle.close();}
      await rename(temp,manifest);
      const directory=await open(this.synthesizedDir,'r');
      try {await directory.sync();}finally{await directory.close();}
      return {...result,receipts:ctx.envelopes,face_text:profile?'I learned the composition, verified real receipts and fresh block deltas, and saved it for reuse.':'I learned the route, verified every waypoint in the live world, and saved it for reuse.'};
    } catch(error) {
      // Do not turn a post-effect publication error into permission to re-run.
      if(ctx.envelopes.some(r=>r.source==='adapter'&&r.result?.status==='done'&&r.result?.code==='arrived')||error.fatal)this.blocked=true;
      throw error;
    } finally {
      try {if(!ctx.leaseReleased){ctx.leaseReleased=true;await ctx.lease?.release?.();}}catch(error){this.blocked=true;throw fatal(`preview cleanup failed: ${error.message}`);}
      finally {this.connector.off('notification',fence);this.current=null;}
    }
  }
}
