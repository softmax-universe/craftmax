// @ts-check
// Pure checkpoint of the private bounded roof controller; no transport or clock.

import {roofPatches,cells,dirt} from './job-paths.mjs';
import {validateCompositeReceipt} from './optional-acts.mjs';
import {validateResult} from './schema.mjs';
const key=p=>`${p.x},${p.y},${p.z}`;
export function roofPlan(mode) {
 if(!['required','optional'].includes(mode))throw Error('invalid roof mode');
 const actions=[];let held=0,trips=0;
 const add=(kind,payload)=>actions.push({kind,payload,deadline_s:60});
 for(const patch of roofPatches()){
  const ps=cells(patch);
  if(held<ps.length){add('mc.goto',{x:-6,y:84,z:1,r:1});const count=Math.min(64,200-trips*64);add('mc.take',{x:-6,y:83,z:0,item:dirt,count});held+=count;trips++;}
  // Integer ceil without JS negative zero: the wire normalizes -0 to 0 too.
  add('mc.goto',{x:Math.floor((patch.x+patch.x2+1)/2),y:84,z:Math.floor((patch.z+patch.z2+1)/2),r:1});
  if(mode==='optional')add('mc.fill_area',{...patch,block:dirt});
  else for(const pos of ps)add('mc.place',{...pos,block:dirt});
  held-=ps.length;
 }
 add('mc.reply',{text:'Build complete: 200 / 200 cells verified.'});return actions;
}
export function roofInitialMemory(body,mode){roofPlan(mode);return {body,mode,index:0,pending:null,changed:[],closed:false};}
export function roofTransition(event,before){
 if(event.body!==before.body||before.closed)throw Error('roof checkpoint unavailable');
 const memory=structuredClone(before),actions=[];
 if(event.kind==='roof.close'){memory.closed=true;memory.pending=null;return {memory,actions};}
 const plan=roofPlan(memory.mode),expected=plan[memory.index];
 if(event.kind==='roof.request'){
  if(memory.pending||!expected)throw Error('roof request out of order');
  const {correlation_id}=event.payload;
  if(typeof correlation_id!=='string'||!correlation_id.length)throw Error('invalid roof correlation');
  if(expected.kind==='mc.reply'){
   const planned=new Set(roofPatches().flatMap(cells).map(key));
   if(memory.changed.length!==200||new Set(memory.changed.map(c=>key(c.pos))).size!==200||memory.changed.some(c=>!planned.has(key(c.pos))))throw Error('roof incomplete/duplicate cells');
  }
  memory.pending={...expected,body:memory.body,correlation_id};actions.push(structuredClone(memory.pending));
 }else if(event.kind==='roof.receipt'){
  const a=memory.pending;
  if(!a||event.payload.kind!=='mc.result'||event.payload.body!==memory.body||event.payload.correlation_id!==a.correlation_id)throw Error('roof receipt without matching pending action');
  const r=event.payload.payload;
  // Retain failed receipts as real inputs. The host stops, never retries/falls back.

  memory.pending=null;memory.index++;
  if(r.status!=='done'){memory.closed=true;return {memory,actions};}
  if(a.kind==='mc.take'&&r.evidence.count!==a.payload.count)throw Error('partial roof stock transfer');
  if(a.kind==='mc.place'){
   const cs=r.evidence.changed;
   if(cs?.length!==1||key(cs[0].pos)!==key(a.payload)||cs[0].from!=='minecraft:air'||cs[0].to!==a.payload.block)throw Error('roof placement lacks committed cell');
   memory.changed.push(...cs);
  }
  if(a.kind==='mc.fill_area'){
   if(!validateResult(a.kind,r).ok)throw Error('invalid optional receipt');
   validateCompositeReceipt(a.kind,a.payload,cells(a.payload),r);
   if(r.evidence.completed!==cells(a.payload).length||r.evidence.skipped.length)throw Error('incomplete composite');
   memory.changed.push(...r.evidence.changed);
  }
 }else throw Error('unsupported roof input');
 return {memory,actions};
}
