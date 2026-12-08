import {performance} from 'node:perf_hooks';
import {distance} from './routing.mjs';
// Installation adapter only; its capabilities never cross the HTTP boundary.
export function villageHost({supervisor,observations,helperSurface,player,helpers,now=()=>performance.now()}) {
  const identities=supervisor.identities;
  function snapshot() {
    if(!supervisor.active)throw Error('village unavailable');
    const samples=identities.map(v=>({v,s:observations.snapshot(v.body)})).filter(({s})=>s&&s.validUntil>now());
    // Newest sample supplies the actual player's gaze, never last-known browser state.
    const sample=samples.filter(({s})=>s.players.some(p=>p.id===player)).sort((a,b)=>b.s.validUntil-a.s.validUntil)[0];
    const p=sample?.s.players.find(p=>p.id===player);
    if(!p||p.data_class!=='adult'||p.online!==true)throw Error('current adult owner required');
    const bodies=samples.map(({v,s})=>({name:v.alias,body:v.body,kind:'villager',location:s.location}));
    for(const binding of helpers) {
      const h=observations.helperSnapshot(binding.body),located=p.helpers?.find(h=>h.body===binding.body);
      if(h&&located&&h.owner===player&&h.online&&helperSurface.current(h.body))
        bodies.push({name:h.name.replace(/^\[AI\] /,'').toLowerCase(),body:h.body,kind:'helper',owner:player,location:located.location});
    }
    return {player:structuredClone(p),bodies};
  }
  return {snapshot,
    dispatch(route) {
      // Recheck target and presence at actual capability use, not just HTTP admission.
      const s=snapshot(),b=s.bodies.find(b=>b.body===route.body);
      if(!b||distance(s.player.location,b.location)>12)throw Error('voice target lost');
      if(route.kind==='helper') {
        if(b.owner!==player)throw Error('foreign helper');
        let at=Object.fromEntries(['x','y','z'].map(k=>[k,Math.floor(s.player.location.pos[k])]));
        if(route.command==='build-shelter')at.x+=3;
        if(route.command==='gather-wood'||route.command==='scout-stash') {
          if(!s.player.looking_block)throw Error('look at the work site');
          at=Object.fromEntries(['x','y','z'].map(k=>[k,s.player.looking_block[k]]));
        }
        return helperSurface.command(route.command,b.body,at);
      }
      return supervisor.addressVoice({...route,player});
    },
    subscribe(receive) {
      return supervisor.subscribeVoice({location:()=>{try{return snapshot().player.location;}catch{return null;}},receive});
    }};
}
