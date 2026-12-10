// Adapter observations only; never model-supplied owner/capability context.
import {playProfile} from './play-profile.mjs';
import {buildPosition,cell} from '../minds/core/build-shapes.js';
const fail=code=>Object.assign(Error(code),{code});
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
    if(method==='body.appeared')this.#seen.set(params.body,{route,...structuredClone(params.data)});
    if(method==='mc.state') {
      const old=this.#seen.get(params.body);
      if(old?.route!==route)return;
      // State omits data_class: retain the class from this route's appearance.
      // A different owner in state is revocation, never class inheritance.
      const owner=params.data.owner;
      this.#seen.set(params.body,{...old,pos:structuredClone(params.data.pos),
        owner:{...old.owner,...structuredClone(owner),
          ...(owner.player&&owner.player!==old.owner.player?{data_class:null}:{})}});
    }
    if(method==='body.stopped') {
      const old=this.#seen.get(params.body);
      if(old?.route===route)this.#seen.set(params.body,{...old,owner:{...old.owner,stop_epoch:params.data.stop_epoch}});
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
    // Appearance predates the first presence snapshot. Adopt that first epoch,
    // then fence all later offline/return cycles (including coalesced ones).
    let presence=owner.presence_epoch;
    const sameOwner=()=>{
      const now=this.get(body,route);
      return this.#connector.routes.get(body)===route&&now?.owner.player===owner.player
        &&now.owner.stop_epoch===owner.stop_epoch;
    };
    return {canStop:sameOwner,context:{moves:caps.moves,inventory_stacks:caps.inventory_stacks,reach:4,
      creative:true,pos,claim:{min,max},reserved:request.placements.map(cell)},valid:()=>{
      const now=this.get(body,route);
      if(presence===undefined&&now?.owner.presence_epoch!==undefined)presence=now.owner.presence_epoch;
      return sameOwner()&&this.direct(body,route)
        &&route.capabilities.creative===true&&route.capabilities.moves===caps.moves
        &&route.capabilities.inventory_stacks===caps.inventory_stacks
        &&now.owner.player===owner.player&&now.owner.online===true
        &&now.owner.presence_epoch===presence;
    }};
  }
  close(){this.#connector.off?.('notification',this.#listener);this.#seen.clear();}
}
