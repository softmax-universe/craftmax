// Synthetic reducer receipts, NOT Paper/moderator evidence. Real Paper story
// US-OWN-13 independently checks the product socket, owner and world views.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DirectMindHost} from '../src/mind-hosts.mjs';
import {filterLine} from '../../minds/reply-filter/index.js';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const params={source:{x:1,y:64,z:1},shape:'pillar',origin:{x:2,y:64,z:1},size:{height:1},block:'minecraft:stone'};
for(const dataClass of ['minor','adult'])for(const control of ['restock','close','custody'])
test(`product restock ${dataClass}/${control}: one exact shortage, serialized polls, no new instruction`,async()=>{
 const c={owner:'p_owner',custody:'one',policy:{data_class:dataClass}},sent=[];
 let stock=false,held=null,views=0,active=0,maximum=0;
 const h=new DirectMindHost({body:'h_body',context:()=>c,deliver:async(a,custody,admit)=>{
  assert.equal(admit(),true);sent.push(a);active++;maximum=Math.max(maximum,active);
  await sleep(1);active--;let code,evidence={};
  if(a.kind==='mc.reply'){code='shown';evidence={shown:a.payload.text,moderation:'passed'};}
  else if(a.kind==='mc.query'){code='queried';evidence=a.payload.what==='inventory'?{what:'inventory',inventory:[]}:{what:'nearest_blocks',blocks:[{pos:{x:2,y:63,z:1},block:'minecraft:stone'},{pos:{x:2,y:64,z:1},block:'minecraft:air'}]};}
  else if(a.kind==='mc.goto'){code='arrived';evidence={pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}};}
  else if(a.kind==='mc.view_container'){views++;code='container_viewed';evidence={items:stock?[{slot:0,item:'minecraft:stone',count:1}]:[]};}
  else if(a.kind==='mc.take'){code='taken';held={item:'minecraft:stone',count:1};evidence={item:held.item,count:1,held};}
  else if(a.kind==='mc.place'){code='placed';held=null;evidence={changed:[{pos:params.origin,from:'minecraft:air',to:params.block}],held:null};}
  else throw Error(a.kind);
  return {kind:'mc.result',body:a.body,correlation_id:a.correlation_id,payload:{status:'done',code,evidence}};
 }});
 try{
  const running=h.start({kind:'build',params});
  while(!sent.some(a=>a.kind==='mc.reply'))await sleep(5);
  await assert.rejects(h.start({kind:'build',params}),/unavailable/);
  const shortage='Build needs 1 minecraft:stone. Restock the source chest; I will continue.';
  assert.equal(sent.find(a=>a.kind==='mc.reply').payload.text,shortage);
  if(control==='restock'){
   while(views<2)await sleep(10); // one real autonomous empty poll, not fixture tick
   assert.equal(sent.filter(a=>a.kind==='mc.reply').length,1);stock=true;
   assert.equal((await running).status,'done');assert.equal(maximum,1);
   assert.equal(sent.filter(a=>a.kind==='mc.take').length,1);
   assert.equal(sent.filter(a=>a.kind==='mc.place').length,1);
   assert.deepEqual(sent.filter(a=>a.kind==='mc.reply').map(a=>a.payload.text),[shortage,'Build complete: 1 / 1 cells verified.']);
  }else{
   if(control==='close')h.close();else c.custody='two';
   await running;const n=sent.length;stock=true;await sleep(1050);assert.equal(sent.length,n);
   assert.equal(sent.filter(a=>a.kind==='mc.place').length,0);
  }
  for(const a of sent.filter(a=>a.kind==='mc.reply')){
   const policy={data_class:dataClass,reply_chars:{minor:512,adult:512}};
   assert.equal(filterLine(a.payload.text,policy,[],'template').decision,'allow');
   assert.equal(filterLine(a.payload.text,policy,[],'answer').decision,'replace');
  }
 }finally{h.close();}
});
