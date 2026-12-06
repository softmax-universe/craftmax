import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {TeamMindHost} from '../src/mind-hosts.mjs';
import {OwnerTextGate} from '../../minds/reply-filter/owner.js';
import {grantHostText} from '../../minds/reply-filter/provenance.js';
const params={source:{x:-6,y:78,z:6},shape:'hut',origin:{x:0,y:78,z:0},size:{width:5,depth:5,height:3},block:'minecraft:oak_planks'};
const claim={min:{x:-8,y:0,z:-8},max:{x:7,y:100,z:7}},key=p=>`${p.x},${p.y},${p.z}`;
// All endpoint results below are synthetic unit receipts, not Paper rates.
for(const dataClass of ['minor','adult'])for(const members of [1,2])test(`aggregate team completion ${dataClass}/${members} helpers retains whole-design meaning`,async t=>{
 const root=fs.mkdtempSync(path.join(tmpdir(),'team-product-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const gate=new OwnerTextGate(root,'p_owner'),contexts=new Map(),helpers=[];
 for(const [body,moves] of (members===1?[['h_fly','fly']]:[['h_walk','walk'],['h_fly','fly']])){
  contexts.set(body,{owner:'p_owner',custody:'session:1',available:true,pos:{x:-4,y:78,z:-4},ops:['mc.goto','mc.query','mc.view_container','mc.take','mc.place','mc.stop','mc.reply'],
    capabilities:{moves,inventory_stacks:moves==='walk'?9:1},policy:{data_class:dataClass,owner_online:true,reply_allowed:true,reply_chars:{minor:512,adult:512}}});helpers.push({body,claim,reach:4});
 }
 const held=new Map(),world=new Map(),lines=[];let stock=66,placements=0;
 const h=new TeamMindHost({helpers,params,context:body=>contexts.get(body),deliver:async(a,custody,admit)=>{
  assert.equal(admit(),true);const c=contexts.get(a.body);assert.equal(custody,c.custody);
  const receipt=(wire,code,evidence)=>({kind:'mc.result',body:wire.body,correlation_id:wire.correlation_id,payload:{status:'done',code,evidence}});
  if(a.kind==='mc.reply'){
   assert.equal(world.size,66,'no member-only success may be called shared completion');
   const grant=grantHostText(root,a,c);try{const out=await gate.send(grant.action,()=>c,async wire=>{lines.push(wire.payload.text);return receipt(wire,'shown',{shown:wire.payload.text,moderation:'passed'});});assert.equal(out.decision,'allow');return {...out.receipt,correlation_id:a.correlation_id};}finally{grant.release();}
  }
  const p=a.payload,current=held.get(a.body)??null;let code,evidence;
  if(a.kind==='mc.query'){code='queried';evidence=p.what==='inventory'?{what:'inventory',inventory:current?[current]:[]}:{what:'nearest_blocks',blocks:[...world].map(([k,block])=>{const[x,y,z]=k.split(',').map(Number);return {pos:{x,y,z},block};}).concat(Array.from({length:49},(_,i)=>({pos:{x:i%7-1,y:77,z:Math.floor(i/7)-1},block:'minecraft:stone'})))};}
  else if(a.kind==='mc.goto'){code='arrived';evidence={pos:{x:p.x,y:p.y,z:p.z}};}
  else if(a.kind==='mc.view_container'){code='container_viewed';evidence={items:stock?[{slot:0,item:params.block,count:Math.min(stock,64)}]:[]};}
  else if(a.kind==='mc.take'){code='taken';stock-=p.count;held.set(a.body,{item:params.block,count:p.count});evidence={item:params.block,count:p.count,held:held.get(a.body)};}
  else if(a.kind==='mc.place'){
   assert.equal(world.has(key(p)),false);placements++;world.set(key(p),p.block);
   const next=current.count>1?{...current,count:current.count-1}:null;held.set(a.body,next);
   code='placed';evidence={changed:[{pos:{x:p.x,y:p.y,z:p.z},from:'minecraft:air',to:p.block}],held:next};
  }else if(a.kind==='mc.stop'){code='stopped';evidence={};}else throw Error(a.kind);
  return receipt(a,code,evidence);
 }});
 assert.deepEqual(await h.start(),{disposition:'settled',status:'done'});
 assert.equal(placements,66);assert.equal(stock,0);assert.deepEqual(lines,['Shared build complete: 66 / 66 cells verified.']);
 assert.equal(h.snapshot().regions.every(r=>r.status==='done'),true);
});
