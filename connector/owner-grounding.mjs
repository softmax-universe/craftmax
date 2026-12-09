// INTERNAL host command/effect authority, not arbitrary model prose or a wire op.
import {randomUUID} from 'node:crypto';
import {validateResult} from '../driver/src/schema.mjs';
const effects=new WeakMap();
const choices=['block','owner','adjacent','ask'];
const cell=p=>({x:Math.floor(p.x),y:Math.floor(p.y),z:Math.floor(p.z)});
const at=p=>`${p.x} ${p.y} ${p.z}`;
const names=Object.freeze({'minecraft:oak_log':'oak log','minecraft:stone':'stone',
  'minecraft:dirt':'dirt','minecraft:dandelion':'dandelion','minecraft:scaffolding':'scaffolding'});
export const groundingActuator={name:'mc_grounding',
  description:'State a planned target or ask one question using the authenticated command snapshot, through the normal owner text gate. No world mutation or success claim. Use the command_id from chat context; selection block means the looked-at block, owner means its floored position, adjacent means the observed face-adjacent cell, ask means unresolved/ambiguous. Inspect adapter evidence.shown; never retry a drop or uncertainty.',
  args:{type:'object',additionalProperties:false,required:['body','command_id','selection'],properties:{
    body:{type:'string'},command_id:{type:'string'},selection:{type:'string',enum:choices}}}};
export class GroundingCommands {
  constructor(connector) {this.connector=connector;this.latest=new Map();}
  capture(body,owner,snapshot,live) {
    const result={status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:snapshot}};
    if(!validateResult('mc.query',result).ok || typeof live!=='function' || !live()) throw Error('invalid command grounding');
    for(const [b,r] of this.latest) if(!this.connector.routes.has(b) || Date.now()>r.expires)this.latest.delete(b);
    if(this.latest.size>=256 && !this.latest.has(body))throw Error('command grounding capacity');
    const record={body,owner,snapshot:structuredClone(snapshot),live,route:this.connector.routes.get(body),
      command_id:`ground-${randomUUID()}`,expires:Date.now()+120_000,used:false};
    this.latest.set(body,record);return record.command_id;
  }
  invalidate(body) {this.latest.delete(body);}
  async reply(args) {
    if(!args || Object.keys(args).length!==3 || !choices.includes(args.selection))throw Error('invalid grounding selection');
    const r=this.latest.get(args.body);
    const live=()=>r && this.latest.get(args.body)===r && r.live() &&
      this.connector.routes.get(args.body)===r.route && Date.now()<=r.expires;
    if(!live() || r.used || r.command_id!==args.command_id)throw Error('stale command grounding');
    const s=r.snapshot,selection=args.selection;
    let text;
    if(selection==='ask')text='Which target do you mean? Look at it and try again.';
    else if(selection==='owner' && s)text=`Owner position: ${at(cell(s.pos))}.`;
    else if(s?.looking_at && !s.entity) {
      const p=cell(s.looking_at);
      if(selection==='block')text=`Target ${names[s.looking_at.block]??'block'} at ${at(p)}.`;
      if(selection==='adjacent') {
        const delta={up:[0,1,0],down:[0,-1,0],east:[1,0,0],west:[-1,0,0],south:[0,0,1],north:[0,0,-1]}[s.looking_at.face];
        if(delta)text=`Target cell: ${at({x:p.x+delta[0],y:p.y+delta[1],z:p.z+delta[2]})}.`;
      }
    }
    if(!text)throw Error('unresolved command grounding; ask instead');
    r.used=true; // No replay after pacing, drop, uncertainty or a rejected admission.
    const effect={};effects.set(effect,{body:r.body,owner:r.owner,text,live});
    return this.connector.act('mc.reply',r.body,{text},{hostGrounding:effect,admit:()=>live()?live:false});
  }
}
// Host-only adapter query shared by command frontends; no browser-claimed pose.
export async function freshOwnerCommand({connector,bridge,relay,body,owner,valid=()=>true}) {
  const route=connector.routes.get(body),epoch=bridge.epoch,thread=relay.thread;
  const live=()=>bridge.ready && relay.ready && bridge.bodies.get(body)?.owner?.player===owner &&
    connector.routes.get(body)===route && bridge.epoch===epoch && relay.thread===thread && valid();
  if(!route || !live())throw Error('Pinned helper/owner is not live');
  const receipt=await connector.act('mc.query',body,{what:'owner'},{deadline_s:10});
  if(!live())throw Error('Owner context changed during command; not delivered');
  const result=receipt?.result;
  if(receipt?.source!=='adapter' || result?.status!=='done' || !validateResult('mc.query',result).ok ||
      result.evidence.what!=='owner' || !Object.hasOwn(result.evidence,'owner_snapshot'))
    throw Error('Fresh owner context unavailable; command not delivered');
  return {current:live,context:{body,owner,server:route.server,owner_snapshot:structuredClone(result.evidence.owner_snapshot),
    ...(bridge.captureCommand?{command_id:bridge.captureCommand(result.evidence.owner_snapshot)}:{})}};
}
export function consumeGroundingEffect(effect,body,text) {
  const r=effects.get(effect);effects.delete(effect);
  if(!r || r.body!==body || r.text!==text || !r.live())return null;
  return r;
}
