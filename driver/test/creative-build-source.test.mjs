import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRequest,CreativeBuildJob} from '../src/creative-build-job.mjs';
const body='h_12345678';
const placements=[{x:0,y:78,z:0,block:'minecraft:stone'}];
const args={placements,approval:'owner-approved'};
const context={creative:true,moves:'fly',inventory_stacks:1,reach:4,claim:{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}},pos:{x:2,y:78,z:2},reserved:[{x:0,y:78,z:0}]};
test('creative source-less request completes with verified receipts and no chest actions',async()=>{
  const request=buildRequest(args,{creative:true}),calls=[];
  assert.equal(request.source,null);
  const job=new CreativeBuildJob({body,request,context,valid:()=>true,deliver:async a=>{
    calls.push(a.kind);
    let code,evidence;
    if(a.kind==='mc.goto'){code='arrived';evidence={pos:{x:a.payload.x,y:a.payload.y,z:a.payload.z}};}
    else if(a.kind==='mc.query'){
      code='queried';evidence=a.payload.what==='inventory'?{what:'inventory',inventory:[]}:{what:'nearest_blocks',blocks:[{pos:{x:0,y:77,z:0},block:'minecraft:stone'}]};
    } else if(a.kind==='mc.place'){code='placed';evidence={held:null,changed:[{pos:{x:0,y:78,z:0},from:'minecraft:air',to:'minecraft:stone'}]};}
    else if(a.kind==='mc.reply'){code='shown';evidence={shown:a.payload.text};}
    else throw Error(`unexpected ${a.kind}`);
    return {source:'adapter',id:`receipt-${calls.length}`,result:{status:'done',code,evidence}};
  }});
  const out=await job.run();assert.equal(out.done,true);assert.equal(out.placed,1);
  assert.equal(out.cells[0].receipt.op,'mc.place');
  assert.ok(!calls.some(k=>['mc.view_container','mc.take','mc.store'].includes(k)));
});
test('source-less preview identity keeps native squared-nearest order, separate from snake travel',()=>{
  const block='minecraft:stone',placements=[{x:0,y:1,z:0,block},{x:2,y:0,z:0,block},
    {x:0,y:0,z:0,block},{x:0,y:0,z:1,block},{x:-1,y:0,z:0,block}];
  const expected=['0,0,0','-1,0,0','0,0,1','2,0,0','0,1,0'];
  const key=p=>`${p.x},${p.y},${p.z}`;
  const a=buildRequest({placements,approval:'approved'},{creative:true});
  const b=buildRequest({source:null,placements:[...placements].reverse(),approval:'approved'},{creative:true});
  assert.deepEqual(a.placements.map(key),expected);
  assert.deepEqual(b.placements.map(key),expected);
  assert.equal(a.digest,b.digest);
});
test('survival missing source rejects; only strict true capability permits omission',()=>{
  for(const caps of [{},{creative:false},{creative:1},{creative:'true'}])assert.throws(()=>buildRequest(args,caps),/invalid/);
  assert.throws(()=>buildRequest({...args,creative:true},{creative:true}),/invalid/);
  assert.throws(()=>buildRequest({...args,source:{}},{creative:true}),/invalid/);
});
