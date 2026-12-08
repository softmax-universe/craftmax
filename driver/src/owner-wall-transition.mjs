// @ts-check
// Fixed pure binding for the actual owner wall controller plus its DirectMindHost.
import {expandBuild} from '../../minds/core/build-shapes.js';
import {initialMemory,step} from '../../minds/core/index.js';
export const wallQuestion='Where is the source chest and wall origin, and what width, height and material should I use?';
const clone=structuredClone;
const point=p=>p&&['x','y','z'].every(k=>Number.isSafeInteger(p[k]))?{x:p.x,y:p.y,z:p.z}:null;
const inside=(p,c)=>point(p)&&['x','y','z'].every(k=>p[k]>=c.min[k]&&p[k]<=c.max[k]);
export function checkedWall(line,claim,blocks){
 const m=line.match(/^source \((-?\d+),\s*(-?\d+),\s*(-?\d+)\), wall at \((-?\d+),\s*(-?\d+),\s*(-?\d+)\), width (\d+) height (\d+) (minecraft:[a-z_]+)[.!]?$/i);
 if(!m)return null;
 const n=m.slice(1,9).map(Number),block=m[9].toLowerCase();
 if(!blocks.includes(block))return null;
 const params={source:{x:n[0],y:n[1],z:n[2]},shape:'wall',origin:{x:n[3],y:n[4],z:n[5]},size:{width:n[6],height:n[7]},block};
 let cells;try{cells=expandBuild(params);}catch{return null;}
 if(!inside(params.source,claim)||!inside({...params.source,y:params.source.y+1},claim)||cells.some(p=>!inside(p,claim))
   ||cells.some(p=>['x','y','z'].every(k=>p[k]===params.source[k])))return null;
 return params;
}

export function initialOwnerWallMemory(body,claim,blocks){
 return {body,claim:clone(claim),blocks:clone(blocks),state:{status:'idle',questions:0,jobs:0},seen:[],core:initialMemory(body),lastReceipt:null};
}
export function ownerWallTransition(event,before){
 if(event.body!==before.body)throw Error('owner-wall body mismatch');
 const memory=clone(before),s=memory.state,actions=[];
 switch(event.kind){
  case 'owner-wall.admit':
   if(!memory.seen.includes(event.payload.seq))memory.seen.push(event.payload.seq);
   break;
  case 'owner-wall.line': {
   const {line,reply_id,job_id}=event.payload;
   if(s.status==='stopping')break;
   if(s.status==='idle'&&/^build a wall[.!]?$/i.test(line)){
    s.status='clarifying';s.questions++;
    actions.push({kind:'mc.reply',body:memory.body,correlation_id:reply_id,payload:{text:wallQuestion}});break;
   }
   if(s.status!=='clarifying')break;
   const params=checkedWall(line,memory.claim,memory.blocks);
   s.status=params?'running':'invalid-answer';
   if(!params){actions.push({kind:'mc.reply',body:memory.body,correlation_id:reply_id,payload:{text:'That material or count is not supported.'}});break;}
   s.params=params;s.jobs++;
   actions.push({kind:'owner-wall.build',body:memory.body,payload:{id:job_id,kind:'build',params}});break;
  }
  case 'owner-wall.stop':
   s.status='stopping';actions.push({kind:'mc.stop',body:memory.body,correlation_id:event.payload.id,payload:{}});break;
  case 'owner-wall.receipt':memory.lastReceipt=clone(event.payload);break;
  case 'owner-wall.settled':if(s.status!=='stopping')s.status=event.payload.status??event.payload.disposition;break;
  case 'owner-wall.core': {
   const out=step(event.payload,memory.core);memory.core=out.memory;actions.push(...out.actions);break;
  }
  default:throw Error('unsupported owner-wall transition');
 }
 return {memory,actions};
}
