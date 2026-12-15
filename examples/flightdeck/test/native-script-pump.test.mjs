// Run actual sandbox through NativeProduct pump; connector and committed guest are test doubles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { NativeProduct } from '../native-product.mjs';
const corr = '1'.repeat(32), aid = '2'.repeat(32);
function fixture(t,code) {
  const skill = {kind:'script',id:'learned_hop',description:'hop',target:'js-sandbox-v1',
    digest:'sha256:'+createHash('sha256').update(code).digest('hex'),code,params_schema:{type:'object'},status:'ready'};
  const connector = new EventEmitter(), calls = [], events = [];
  connector.routes = new Map([['h_pip',{server:'paper',generation:1}]]);
  connector.act = async (op,body,args,options) => {
    assert.equal(options.admit()(),true); calls.push(op);
    return {source:'adapter',result:{status:'done',code:op==='mc.stop'?'stopped':'arrived'}};
  };
  let emit;
  const product = new NativeProduct({connector,server:'paper',body:'h_pip',owner:'p_owner',
    modelPort:{dispatch:async()=>{throw Error('unexpected model');}},onOutput:()=>{},
    requestMemory:{snapshot:()=>({skills:[skill],requests:[]}),start(){},update(){}},
    createHost:options=>{emit=options.onOutput;return {boot:async()=>({state:'ready'}),close(){},trace:()=>[],
      event:async(guest,event)=>{events.push(event);if(event.kind==='user.request')emit({type:'minecraft.act',guest:'product',record_hash:'a'.repeat(64),
        action:{id:aid,correlation_id:corr,args:{op:'learned.script',args_json:JSON.stringify({id:skill.id,target:skill.target,digest:skill.digest,params:{}})}}});}};}});
  connector.emit('notification',{server:'paper',message:{method:'body.appeared',params:{body:'h_pip',data:{owner:{player:'p_owner',online:true}}}}});
  t.after(()=>product.close());
  return {product,calls,events};
}
test('installed executable skill drains through product pump instead of being rejected as an unknown Minecraft op',async t=>{
  const f = fixture(t,'async function run(ctx,params) { await ctx.act("mc.goto",{x:3,y:80,z:2,r:1}); }');
  await f.product.boot();
  await f.product.chat('hop',{correlation_id:corr});
  assert.deepEqual(f.calls,['mc.goto']);
  assert.ok(f.events.some(e=>e.kind==='body.receipt' && e.payload.action_id===aid));
});
test('steering before the first script action retires startup without pausing a missing lease',async t=>{
  const f=fixture(t,'async function run(ctx,params){await ctx.sleep(500);await ctx.act("mc.follow",{dist:3,seconds:5});}');
  await f.product.boot();
  const turning=f.product.chat('follow',{correlation_id:corr});
  const deadline=Date.now()+2000;
  while(!f.product.scriptAbort) {assert.ok(Date.now()<deadline);await new Promise(r=>setTimeout(r,5));}
  assert.equal(f.product.lease,undefined);
  await assert.doesNotReject(f.product.steer('do something else',{supersede:true}));
  await turning.catch(()=>{});
  assert.deepEqual(f.calls,[]);
});
for (const mode of ['steer','pause','custody']) test(`real script pump fences persistent follow on ${mode}`,async t=>{
  const f=fixture(t,'async function run(ctx,params){while(!ctx.signal.aborted){await ctx.act("mc.follow",{dist:3,seconds:5});await ctx.sleep(20);}}');
  await f.product.boot();
  const turning=f.product.chat('follow',{correlation_id:corr});
  const deadline=Date.now()+2000;
  while(!f.calls.includes('mc.follow')) {assert.ok(Date.now()<deadline);await new Promise(r=>setTimeout(r,5));}
  if(mode==='steer') await f.product.steer('do something else',{supersede:true});
  else if(mode==='pause') await f.product.pause();
  else f.product.revoke();
  await turning.catch(()=>{});
  const count=f.calls.filter(op=>op==='mc.follow').length;
  await new Promise(r=>setTimeout(r,150));
  assert.equal(f.calls.filter(op=>op==='mc.follow').length,count);
  assert.equal(count,1);
  if(mode!=='custody') assert.ok(f.calls.includes('mc.stop'));
});
