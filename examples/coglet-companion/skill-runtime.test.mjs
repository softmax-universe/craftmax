import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execute, validate} from './skill-runtime.mjs';
const make = (id, code, ops=['mc.place'])=>({code,skill:{recipe:{id,digest:'sha256:'+createHash('sha256').update(code).digest('hex'),params_schema:{type:'object',additionalProperties:false,properties:{}}},required_ops:ops}});
const root='async function run(ctx, params) { await ctx.act("mc.place",{}); return ctx.act("skill.call",{id:"child"}); }';
const leaf='async function run(ctx, params) { return ctx.act("mc.place",{}); }';
const input=()=>({id:'root',params:{},skills:{root:make('root',root),child:make('child',leaf)},advertised_ops:['mc.place'],maxActs:3,timeoutMs:5000});
const adapter=async()=>({result:{status:'done',completed_cells:1,evidence:{changed:[{x:1,y:2,z:3}],skipped:[{x:4,y:5,z:6}]}}});
test('nested calls aggregate confirmed effects and count shared acts',async()=>{
 const result=await execute(input(),adapter);
 assert.equal(result.result.status,'done');
 assert.equal(result.result.evidence.changed.length,2);
 assert.equal(result.result.evidence.skipped.length,2);
 assert.equal(result.result.evidence.completed_cells,2);
});
test('budget exhaustion checked before starting an empty nested child',async()=>{
 const i=input(); i.maxActs=1; i.skills.child=make('child','async function run(ctx, params) { return 42; }',[]);
 const result=await execute(i,adapter);
 assert.equal(result.result.status,'failed'); assert.match(result.result.reason,/budget/);
 assert.equal(result.result.evidence.changed.length,1);
});
test('cycle rejection, digest and required_ops are fail-closed per hop',async()=>{
 const i=input();i.skills.child=make('child','async function run(ctx, params) {return ctx.act("skill.call",{id:"root"});}');
 assert.match((await execute(i,adapter)).result.reason,/cycle/);
 i.skills.child=make('child',leaf);i.skills.child.code+=' ';
 assert.match((await execute(i,adapter)).result.reason,/digest/);
 i.skills.child=make('child',leaf,['mc.dig']);
 assert.match((await execute(i,adapter)).result.reason,/unavailable/);
});
test('parameter schema and unsupported constraints fail closed',()=>{
 assert.throws(()=>validate({type:'object',required:['n'],properties:{n:{type:'integer',minimum:1}}},{n:0}));
 assert.throws(()=>validate({type:'string',pattern:'x'},'x'));
});
test('cancellation interrupts a sleeping runtime',async()=>{
 const i=input();i.skills.root=make('root','async function run(ctx, params) { for(;;) await ctx.sleep(10); }',[]);
 const abort=new AbortController();setTimeout(()=>abort.abort(),60);
 const result=await execute(i,adapter,abort.signal);
 assert.equal(result.result.status,'cancelled');
});
test('nested Fabric results normalize status and aggregate evidence',async()=>{
 const i=input(); i.skills.root=make('root',leaf);
 const result=await execute(i,async()=>({result:await adapter()}));
 assert.equal(result.result.status,'done');
 assert.equal(result.result.evidence.changed.length,1);
 assert.equal(result.result.evidence.completed_cells,1);
});
test('explicit guest failure is not counted as successful completion',async()=>{
 const i=input(); i.skills.root=make('root','async function run(ctx, params) { const r=await ctx.act("mc.place",{}); if(r.status!=="done") return {ok:false,reason:"place_failed"}; return {ok:true}; }');
 const result=await execute(i,async()=>({result:{result:{status:'rejected'}}}));
 assert.equal(result.result.status,'failed'); assert.equal(result.result.reason,'place_failed');
});
test('cancellation preserves effects confirmed before the interrupted act',async()=>{
 const i=input(); i.skills.root=make('root','async function run(ctx, params) { await ctx.act("mc.place",{}); return ctx.act("mc.place",{}); }');
 const abort=new AbortController(); let calls=0;
 const result=await execute(i,async(op,args,signal)=>{
   if(++calls===1) return adapter();
   setTimeout(()=>abort.abort(),10);
   return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('cancelled')),{once:true}));
 },abort.signal);
 assert.equal(result.result.status,'cancelled');
 assert.equal(result.result.evidence.changed.length,1);
 assert.equal(result.result.evidence.completed_cells,1);
});
test('state is refreshed from adapter receipts before the next guest step',async()=>{
 const i=input(); i.skills.root=make('root','async function run(ctx, params) { await ctx.act("mc.place",{}); return ctx.state().pos; }');
 const result=await execute(i,async()=>({...await adapter(),state:{pos:{x:7,y:8,z:9}}}));
 assert.deepEqual(result.result.value,{x:7,y:8,z:9});
});
