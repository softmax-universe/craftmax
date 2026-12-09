// Authored offline protocol fixture, not world/physical evidence.
import {buildRequest,CreativeBuildJob} from '../src/creative-build-job.mjs';
export const source={x:-6,y:78,z:7},body='h_00000001';
export const placements=Array.from({length:24},(_,i)=>({x:i%6,y:78,z:Math.floor(i/6),block:i%2?'minecraft:stone':'minecraft:oak_planks'}));
export const contextFor=ps=>({moves:'fly',inventory_stacks:1,reach:4,pos:{x:0,y:79,z:0},claim:{min:{x:-8,y:77,z:-8},max:{x:7,y:100,z:7}},reserved:ps.map(({x,y,z})=>({x,y,z}))});
export function world(ps=placements) {
  const state={held:null,stock:{'minecraft:stone':12,'minecraft:oak_planks':12},cells:new Map(),calls:[],n:0};
  state.deliver=async(a,admit=()=>true)=>{
    if(!admit())return {source:'local'};
    state.calls.push(structuredClone(a));
    const p=a.payload,key=`${p.x},${p.y},${p.z}`;
    let code,evidence;
    switch(a.kind) {
      case 'mc.query':code='queried';evidence=p.what==='inventory'?{what:p.what,inventory:state.held?[state.held]:[]}
        :{what:p.what,blocks:[...ps.map(c=>({pos:{x:c.x,y:c.y-1,z:c.z},block:'minecraft:stone'})),...ps.filter(c=>state.cells.has(`${c.x},${c.y},${c.z}`)).map(c=>({pos:{x:c.x,y:c.y,z:c.z},block:state.cells.get(`${c.x},${c.y},${c.z}`)}))]};break;
      case 'mc.goto':code='arrived';evidence={pos:{x:p.x,y:p.y,z:p.z}};break;
      case 'mc.view_container':code='container_viewed';evidence={items:Object.entries(state.stock).filter(([,n])=>n>0).map(([item,count],slot)=>({slot,item,count}))};break;
      case 'mc.take':code='taken';state.stock[p.item]-=p.count;state.held={item:p.item,count:p.count};evidence={item:p.item,count:p.count,held:structuredClone(state.held)};break;
      case 'mc.place':code='placed';state.cells.set(key,p.block);if(--state.held.count===0)state.held=null;evidence={changed:[{pos:{x:p.x,y:p.y,z:p.z},from:'minecraft:air',to:p.block}],held:structuredClone(state.held)};break;
      case 'mc.store':code='stored';state.stock[p.item]+=p.count;state.held=null;evidence={item:p.item,count:p.count,held:null};break;
      case 'mc.stop':code='stopped';evidence={cancelled:null};break;
      case 'mc.reply':code='shown';evidence={shown:p.text,moderation:'passed'};break;
      default:throw Error('unexpected action');
    }
    return {source:'adapter',id:`fixture-${++state.n}`,result:{status:'done',code,note:'',evidence}};
  };
  state.request=buildRequest({source,placements:ps,approval:'owner-approved'});
  state.job=options=>new CreativeBuildJob({body,request:state.request,context:contextFor(ps),valid:()=>true,deliver:state.deliver,...options});
  return state;
}
