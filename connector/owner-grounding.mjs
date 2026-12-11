// INTERNAL host command/effect authority, not arbitrary model prose or a wire op.
import {randomUUID} from 'node:crypto';
import {validateResult} from '../driver/src/schema.mjs';
const effects=new WeakMap();
const choices=['block','entity','owner','adjacent','ask'];
const cell=p=>({x:Math.floor(p.x),y:Math.floor(p.y),z:Math.floor(p.z)});
const coordinate=new Intl.NumberFormat('en-US',{useGrouping:true,maximumFractionDigits:0});
const at=p=>`x=${coordinate.format(p.x)}, y=${coordinate.format(p.y)}, z=${coordinate.format(p.z)}`;
const names=Object.freeze({'minecraft:oak_log':'oak log','minecraft:stone':'stone',
  'minecraft:dirt':'dirt','minecraft:dandelion':'dandelion','minecraft:scaffolding':'scaffolding'});
export const groundingActuator={name:'mc_grounding',
  description:'State a planned target or ask one question using the authenticated command snapshot, through the normal owner text gate. No world mutation or success claim. Use the command_id from chat context; selection block means the looked-at block, entity means the observed entity type and distance (no entity position is supplied), owner means its floored position, adjacent means the observed face-adjacent cell, ask means unresolved/ambiguous. Inspect adapter evidence.shown; never retry a drop or uncertainty.',
  args:{type:'object',additionalProperties:false,required:['body','command_id','selection'],properties:{
    body:{type:'string'},command_id:{type:'string'},selection:{type:'string',enum:choices}}}};
export class GroundingCommands {
  constructor(connector) {this.connector=connector;this.latest=new Map();this.revision=0;}
  prepare(body,owner,snapshot,live,custody) {
    const result={status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:snapshot}};
    if(!validateResult('mc.query',result).ok || typeof live!=='function' || !live()) throw Error('invalid command grounding');
    for(const [b,r] of this.latest) if(!this.connector.routes.has(b) || Date.now()>r.expires)this.latest.delete(b);
    if(this.latest.size>=256 && !this.latest.has(body))throw Error('command grounding capacity');
    const revision=this.revision;
    const record={body,owner,snapshot:structuredClone(snapshot),live,custody,route:this.connector.routes.get(body),
      command_id:`ground-${randomUUID()}`,expires:Date.now()+120_000,used:false};
    return {command_id:record.command_id,commit:()=>{
      if(this.revision!==revision || !live())return false;
      this.latest.set(body,record);this.revision++;return true;
    }};
  }
  capture(body,owner,snapshot,live,custody) {
    const prepared=this.prepare(body,owner,snapshot,live,custody);prepared.commit();return prepared.command_id;
  }
  invalidate(body) {this.latest.delete(body);this.revision++;}
  async reply(args,onResult=()=>{}) {
    if(!args || Object.keys(args).length!==3 || !choices.includes(args.selection))throw Error('invalid grounding selection');
    const r=this.latest.get(args.body);
    const live=()=>r && this.latest.get(args.body)===r && r.live() &&
      this.connector.routes.get(args.body)===r.route && Date.now()<=r.expires;
    if(!live() || r.used || r.command_id!==args.command_id)throw Error('stale command grounding');
    const s=r.snapshot,selection=args.selection;
    let text;
    if(selection==='ask')text='Which target do you mean? Look at it and try again.';
    else if(selection==='owner' && s)text=`Owner position: ${at(cell(s.pos))}.`;
    else if(selection==='entity' && s?.entity)text=`Target entity ${s.entity.type} at distance ${s.entity.distance.toFixed(3)} blocks.`;
    else if(s?.looking_at && !s.entity) {
      const p=cell(s.looking_at);
      if(selection==='block')text=`Target ${names[s.looking_at.block]??s.looking_at.block} at ${at(p)}.`;
      if(selection==='adjacent') {
        const delta={up:[0,1,0],down:[0,-1,0],east:[1,0,0],west:[-1,0,0],south:[0,0,1],north:[0,0,-1]}[s.looking_at.face];
        if(delta)text=`Target cell: ${at({x:p.x+delta[0],y:p.y+delta[1],z:p.z+delta[2]})}.`;
      }
    }
    if(!text)throw Error('unresolved command grounding; ask instead');
    r.used=true; // No replay after pacing, drop, uncertainty or a rejected admission.
    const presenceEpoch=r.snapshot?.presence_epoch??r.custody?.presenceEpoch;
    const stopEpoch=r.snapshot?.stop_epoch??r.custody?.stopEpoch;
    if(typeof presenceEpoch!=='string' || !presenceEpoch || typeof stopEpoch!=='string' || !stopEpoch)throw Error('unavailable owner custody');
    const effect={};effects.set(effect,{body:r.body,owner:r.owner,text,live,presenceEpoch,stopEpoch});
    const result=await this.connector.act('mc.reply',r.body,{text},{hostGrounding:effect,admit:()=>live()?live:false});
    if(live())onResult({body:r.body,command_id:r.command_id,custody:r.custody,result});
    return result;
  }
}
// Host-only adapter query shared by command frontends; no browser-claimed pose.
export async function freshOwnerCommand({connector,bridge,relay,body,owner,valid=()=>true}) {
  const route=connector.routes.get(body),epoch=bridge.epoch,thread=relay.thread,threadGeneration=bridge.threadGeneration??0,order=bridge.beginCommand?.();
  const originLive=()=>bridge.ready && relay.ready && bridge.bodies.get(body)?.owner?.player===owner &&
    connector.routes.get(body)===route && bridge.epoch===epoch && (bridge.threadGeneration??0)===threadGeneration && relay.thread===thread && valid();
  const live=()=>originLive() && (order===undefined || bridge.commandCurrent(order));
  if(!route || !live())throw Error('Pinned helper/owner is not live');
  const receipt=await connector.act('mc.query',body,{what:'owner'},{deadline_s:10});
  if(!live())throw Error('Owner context changed during command; not delivered');
  const result=receipt?.result;
  if(receipt?.source!=='adapter' || result?.status!=='done' || !validateResult('mc.query',result).ok ||
      result.evidence.what!=='owner' || !Object.hasOwn(result.evidence,'owner_snapshot'))
    throw Error('Fresh owner context unavailable; command not delivered');
  const context={body,owner,server:route.server,owner_snapshot:structuredClone(result.evidence.owner_snapshot)};
  return {current:live,send:deliver=>{
    if(!live())throw Error('Owner context changed during command; not delivered');
    // Prepare only in the synchronous send turn: two query completions cannot
    // reserve the same revision before either frontend continuation runs.
    // Keep relay/thread/submission custody through final native text admission,
    // not just this query/send turn. The bridge can outlive its local relay.
    const prepared=bridge.prepareCommand?.(result.evidence.owner_snapshot,order,originLive);
    const admission=deliver({...context,...(prepared?{command_id:prepared.command_id}:{})});
    if(prepared && !prepared.commit())throw Error('Owner context changed during send; outcome unknown; do not replay');
    return admission;
  }};
}
export function consumeGroundingEffect(effect,body,text) {
  const r=effects.get(effect);effects.delete(effect);
  if(!r || r.body!==body || r.text!==text || !r.live())return null;
  return r;
}
