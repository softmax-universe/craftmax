import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { executeMinecraftScript } from '../native-factory-skills.mjs';
import { bindFsfBody } from '../fsf-body.mjs';
import { nativeBodyConnector } from '../native-body-connector.mjs';
const skill = code => ({kind:'script',id:'learned_hop',description:'Hop',target:'js-sandbox-v1',
  digest:'sha256:'+createHash('sha256').update(code).digest('hex'),code,
  params_schema:{type:'object',additionalProperties:false,properties:{dx:{type:'integer'}},required:['dx']},status:'ready'});
function fixture(code, adapter) {
  const installed = skill(code), calls = [], connector = new EventEmitter();
  connector.routes = new Map([['h_pip',{server:'paper',generation:1}]]);
  const product = {connector,body:'h_pip',epoch:1,activeGoal:'hop',turnCorrelation:'a'.repeat(32),playProfile:'creative-sandbox',
    route:connector.routes.get('h_pip'),dispatchAbort:new AbortController(),advertisedOps:['mc.goto','mc.place','mc.follow','mc.stop'],
    observation:JSON.stringify({params:{data:{pos:{x:4,y:80,z:2}}}}),
    requestMemory:{snapshot:()=>({skills:[installed]})},current:e=>e===1,
    onAction:()=>{},rememberReceipt:async()=>{},observeBuild:()=>{}};
  connector.act = async (op,body,args,options) => {
    const final = options.admit();
    if (!(typeof final === 'function' ? final() : final)) return {source:'local',result:{status:'cancelled'}};
    calls.push({op,args});
    return adapter ? adapter(op,args,product,calls) : {source:'adapter',result:{status:'done',code:'arrived'}};
  };
  product.bodyBinding = bindFsfBody({body:product.body,connector:nativeBodyConnector(product)});
  return {product,installed,calls,call:{id:installed.id,target:installed.target,digest:installed.digest,params:{dx:3}}};
}
test('real sandbox -> native body binding -> approach -> connector, with live state and JSON params',async()=>{
  const f = fixture('async function run(ctx,params) { await ctx.act("mc.place",{x:ctx.state().pos.x+params.dx,y:80,z:2,block:"stone"}); }',
    (op,args,p,calls)=>({source:'adapter',result:op==='mc.place' && calls.length===1 ? {status:'rejected',code:'out_of_reach'} : {status:'done',code:'arrived'}}));
  await executeMinecraftScript.call(f.product,f.call,1);
  assert.deepEqual(f.calls.map(c=>c.op),['mc.place','mc.goto','mc.place']);
  assert.equal(f.calls[0].args.x,7);
});
test('params and retained digest fail before connector dispatch',async()=>{
  const f = fixture('async function run(ctx,params) { await ctx.act("mc.goto",{x:1,y:80,z:2}); }');
  await assert.rejects(executeMinecraftScript.call(f.product,{...f.call,params:{dx:'bad'}},1),/params/);
  f.installed.code += ' ';
  await assert.rejects(executeMinecraftScript.call(f.product,f.call,1),/digest/);
  assert.equal(f.calls.length,0);
});
test('preempting request cancels persistent follow without a zombie redispatch',async()=>{
  let started; const began = new Promise(r=>started=r);
  const f = fixture('async function run(ctx,params) { while (!ctx.signal.aborted) { await ctx.act("mc.follow",{dist:3,seconds:1}); await ctx.sleep(10); } }',async()=>{started();return {source:'adapter',result:{status:'done'}};});
  const running = executeMinecraftScript.call(f.product,f.call,1);
  await began;
  f.product.activeGoal = 'build instead';
  f.product.scriptAbort.abort();
  await assert.rejects(running,/cancelled|retired/i);
  const count = f.calls.length;
  await new Promise(r=>setTimeout(r,100));
  assert.equal(f.calls.length,count);
  assert.equal(count,1);
});
test('uncertain receipt fences a script retry until recovery Stop',async()=>{
  const f = fixture('async function run(ctx,params) { for(let i=0;i<2;i++){ try {await ctx.act("mc.place",{x:1,y:80,z:2,block:"stone"});} catch {} } }',
    ()=>({source:'adapter',result:{status:'timed_out',code:'deadline'}}));
  await executeMinecraftScript.call(f.product,f.call,1).catch(()=>{});
  assert.equal(f.product.needsRecovery,true);
  assert.deepEqual(f.calls.map(c=>c.op),['mc.place']);
});
test('script mc.stop is terminal even if script tries to continue',async()=>{
  const f = fixture('async function run(ctx,params) { await ctx.act("mc.stop",{}); await ctx.act("mc.goto",{x:1,y:80,z:2}); }');
  await assert.rejects(executeMinecraftScript.call(f.product,f.call,1),/cancelled/i);
  assert.deepEqual(f.calls.map(c=>c.op),['mc.stop']);
});