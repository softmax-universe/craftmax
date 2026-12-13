// Adapter observations only; never model-supplied owner/capability context.
import {playProfile} from './play-profile.mjs';
import {buildPosition,cell} from '../minds/core/build-shapes.js';
const fail=code=>Object.assign(Error(code),{code});
// Normalize before merging observations: a prior snapshot must never supply
// custody missing from the current state. Offline snapshots confer no authority.
const observedOwner=owner=>({...structuredClone(owner),
  stop_epoch:owner.stop_epoch??(owner.online===true?owner.snapshot?.stop_epoch:undefined)});
export class BuildObservations {
  #connector;#seen=new Map();#listener;
  constructor(connector) {
    this.#connector=connector;
    this.#listener=e=>this.#observe(e);
    connector.on?.('notification',this.#listener);
  }
  #observe({server,message:{method,params}}) {
    const route=this.#connector.routes.get(params.body);
    if(method==='body.gone'){this.#seen.delete(params.body);return;}
    if(!route||route.server!==server)return;
    if(method==='body.appeared')this.#seen.set(params.body,{route,...structuredClone(params.data),
      owner:observedOwner(params.data.owner),generation:Symbol()});
    if(method==='mc.state') {
      const old=this.#seen.get(params.body);
      if(old?.route!==route)return;
      // State omits data_class: retain the class from this route's appearance.
      // A different owner in state is revocation, never class inheritance.
      const owner=observedOwner(params.data.owner);
      const revoked=owner.online!==true||owner.player!==old.owner.player
        ||typeof owner.stop_epoch!=='string'||!owner.stop_epoch.length
        ||owner.stop_epoch!==old.owner.stop_epoch
        ||(old.owner.presence_epoch!==undefined&&owner.presence_epoch!==old.owner.presence_epoch);
      this.#seen.set(params.body,{...old,generation:revoked?Symbol():old.generation,pos:structuredClone(params.data.pos),
        owner:{...old.owner,...owner,
          ...(owner.player&&owner.player!==old.owner.player?{data_class:null}:{})}});
    }
    if(method==='body.stopped') {
      const old=this.#seen.get(params.body);
      if(old?.route===route)this.#seen.set(params.body,{...old,generation:Symbol(),owner:{...old.owner,stop_epoch:params.data.stop_epoch}});
    }
  }
  get(body,route) {
    const seen=this.#seen.get(body);
    return seen?.route===route?seen:null;
  }
  direct(body,route){return playProfile(this.get(body,route))==='creative-sandbox';}
  lease(body,route,request) {
    const initial=this.get(body,route),owner=structuredClone(initial?.owner);
    if(!owner?.player||owner.online!==true||typeof owner.stop_epoch!=='string'||!owner.stop_epoch.length)throw fail('context_required');
    const pos=initial?.pos&&Object.fromEntries(['x','y','z'].map(k=>[k,Math.floor(initial.pos[k])]));
    if(!buildPosition(pos))throw fail('context_required');
    const caps=structuredClone(route.capabilities);
    // The wire exposes no claim box without preview. This box bounds local
    // navigation planning only; it confers NO claim authority. Every query,
    // goto and place still passes the adapter's unchanged live claim checks.
    const points=[pos,...request.placements],min={},max={};
    for(const k of ['x','y','z']) {
      min[k]=Math.max(k==='y'?-2047:-29999968,Math.min(...points.map(p=>p[k]))-4);
      max[k]=Math.min(k==='y'?2045:29999968,Math.max(...points.map(p=>p[k]))+4);
    }
    // Notification-time generation fences offline/return ABA even when no
    // lease predicate runs between observations. First online epoch is adopted.
    const generation=initial.generation;
    const sameOwner=()=>{
      const now=this.get(body,route);
      return this.#connector.routes.get(body)===route&&now?.owner.player===owner.player
        &&now.owner.stop_epoch===owner.stop_epoch;
    };
    return {canStop:sameOwner,stopArgs:{owner_stop_epoch:owner.stop_epoch},context:{moves:caps.moves,inventory_stacks:caps.inventory_stacks,reach:4,
      creative:true,pos,claim:{min,max},reserved:request.placements.map(cell)},valid:()=>{
      const now=this.get(body,route);
      return sameOwner()&&this.direct(body,route)
        &&route.capabilities.creative===true&&route.capabilities.moves===caps.moves
        &&route.capabilities.inventory_stacks===caps.inventory_stacks
        &&now.owner.player===owner.player&&now.owner.online===true
        &&now.generation===generation;
    }};
  }
  close(){this.#connector.off?.('notification',this.#listener);this.#seen.clear();}
}
