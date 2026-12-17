// Genuine native signed routing + WASM guest + actual MinecraftSurface.
// The client below is an explicit synthetic test adapter, NOT live Paper proof.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {OwnerHelper} from './helper.mjs';
import {MinecraftSurface} from '../../../connector/runtime/minecraft-surface.mjs';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const id=()=>randomBytes(16).toString('hex');
async function setup(t, heartbeat=true, budget=30_000_000) {
  const dir=await mkdtemp(join(tmpdir(),'helper-ipc-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const roster=join(dir,'roster');
  await writeFile(roster,JSON.stringify({player:'p_owner',bodies:[
    {body:'h_allay',target:'paper',class:'allay'},
    {body:'h_golem',target:'paper',class:'golem'}]}));
  const source=join(dir,'source.tar');
  assert.equal(spawnSync('tar',['-cf',source,'-C',root,'Cargo.toml','Cargo.lock','coglets/minecraft-helper/src','coglets/minecraft-helper/Cargo.toml','coglets/minecraft-helper/manifest.json']).status,0);
  const policy=join(root,'coglets/minecraft-helper/manifest.json');
  const events=[];
  const h=await OwnerHelper.start({binary:resolve(process.env.CRAFTMAX_NATIVE_HELPER??join(root,'coglets/minecraft-villager/host/target/debug/serve-helper')),
    args:[join(root,'coglets/minecraft-helper/target/wasm32-wasip1/release/minecraft_helper.wasm'),roster,source,policy,policy,join(dir,'state')],onLoss:()=>events.push('fence')});
  t.after(()=>h.close());
  const pin=(await readFile(join(root,'coglets/minecraft-helper/helper.catalog.v1.sha256'),'utf8')).trim();
  async function command(command,body='h_allay',extra={}) {
    const clock=await h.exchange({op:'clock'});
    const intent={request:id(),owner:h.config.owner,executor:h.config.executor,turn:id(),call:id(),epoch:1,deadline:clock.logical_time_us+budget,
      catalog:pin,kind:'minecraft.helper.command',body:'h_helper',target:'owner-seat',payload:{command,body,...extra}};
    const correlation=id();
    return {intent,correlation,result:await h.exchange({op:'command',intent,correlation_id:correlation})};
  }
  if(heartbeat)h.run();
  return {h,events,command};
}
test('native helper releases physical assignments and actual Surface reports advance real guest', {timeout:90000},async t=>{
  const {h,events,command}=await setup(t);
  const c=h.config;
  assert.notEqual(c.bodies[0].actuator,c.bodies[1].actuator);
  for(const b of c.bodies)assert.notEqual(b.actuator,c.executor);
  const menu=await command('menu');
  assert.equal(menu.result.report.status,'succeeded');assert.equal(menu.result.correlation_id,menu.correlation);
  assert.equal(menu.result.physical_actuation,false);assert.deepEqual(menu.result.assigned,[]);
  const calls=[];let holdFollow=false,releaseFollow;
  const client={act:async(op,body,args)=>{calls.push({op,body,args});if(holdFollow&&op==='mc.follow')return new Promise(resolve=>{releaseFollow=resolve;});return {source:'adapter',result:{status:'done',code:'test-confirmed',evidence:{test_adapter:true}}};}};
  const clock=await h.exchange({op:'clock'});const start=performance.now();
  const surfaces=new Map(c.bodies.map(b=>[b.body,new MinecraftSurface({binding:{type:'helper',owner:c.executor,executor:b.actuator,body:b.body,target:b.target},client,
    now:()=>clock.logical_time_us+Math.floor((performance.now()-start)*1000),current:()=>events.length===0,locate:()=>null,helperCommands:true})]));
  for(const [name,body,extra,op] of [
    ['follow','h_allay',{},'mc.follow'],['status','h_golem',{},'mc.query'],
    ['come here','h_golem',{at:{x:1,y:64,z:2}},'mc.goto'],['stop','h_allay',{},'mc.stop']]) {
    const {intent,correlation,result}=await command(name,body,extra);
    t.diagnostic(`assigned ${name} ${body}`);
    assert.equal(result.assigned.length,1);assert.deepEqual(result.completions,[]);
    assert.equal(result.report,undefined);assert.equal(result.actions,undefined);
    const assigned=result.assigned[0];assert.equal(assigned.owner,c.executor);
    assert.equal(assigned.executor,c.bodies.find(b=>b.body===body).actuator);
    const {report}=await surfaces.get(body).executeAssigned(assigned);
    assert.equal(calls.at(-1).op,op);assert.equal(calls.at(-1).body,body);
    const done=await h.exchange({op:'complete',report});
    assert.equal(done.completions.length,1);assert.equal(done.report.status,'succeeded');
    assert.equal(done.correlation_id,correlation);
    for(const key of ['request','owner','executor','turn','call','epoch','deadline'])assert.equal(done.report[key],intent[key]);
    const summary=JSON.parse(done.report.summary);assert.equal(summary.confirmed_steps,1);
    assert.equal(JSON.parse(summary.last_receipt).evidence.test_adapter,true);
  }
  // Barge-in Stop cancels only selected-body pending work. No child report
  // means no optimistic parent success; stop itself still requires its receipt.
  const old=await command('follow','h_allay');
  holdFollow=true;
  const inFlight=surfaces.get('h_allay').executeAssigned(old.result.assigned[0]);
  const sibling=await command('status','h_golem');
  const stop=await command('stop','h_allay');
  assert.equal(stop.result.cancelled.length,1);
  assert.equal(stop.result.cancelled[0].request,old.result.assigned[0].request);
  assert.equal(stop.result.completions.length,1);
  assert.equal(stop.result.report.request,old.intent.request);assert.equal(stop.result.report.status,'failed');
  const siblingReceipt=await surfaces.get('h_golem').executeAssigned(sibling.result.assigned[0]);
  assert.equal((await h.exchange({op:'complete',report:siblingReceipt.report})).report.status,'succeeded');
  const stopReceipt=await surfaces.get('h_allay').executeAssigned(stop.result.assigned[0]);
  assert.equal((await h.exchange({op:'complete',report:stopReceipt.report})).report.request,stop.intent.request);
  // The trusted parent invalidates the cancelled actuator. Its actual Surface
  // resolves the interrupted synthetic operation as failure, never success.
  releaseFollow({source:'local',result:{status:'failed'}});
  const late=await inFlight;
  assert.equal(late.report.status,'failed');
  const ignored=await h.exchange({op:'complete',report:late.report});
  assert.deepEqual(ignored.completions,[]);assert.deepEqual(ignored.assigned,[]);
  const afterCancel=await h.exchange({op:'clock'});
  await new Promise(resolve=>setTimeout(resolve,Math.max(0,Math.ceil((old.intent.deadline-afterCancel.logical_time_us)/1000))+100));
  // Retired cancellation cannot expire the shared installation on a later tick.
  assert.equal((await h.exchange({op:'tick'})).idle,true);
  const reused=await command('status','h_allay');
  const reusedReceipt=await surfaces.get('h_allay').executeAssigned(reused.result.assigned[0]);
  assert.equal((await h.exchange({op:'complete',report:reusedReceipt.report})).report.status,'succeeded');
  assert.deepEqual(await h.close(),{code:0,signal:null});assert.deepEqual(events,[]);
});
test('foreign native receipt loses authority before pending exchange rejects', {timeout:60000},async t=>{
  const {h,events,command}=await setup(t);
  const {result}=await command('status');
  const assigned=result.assigned[0];
  const report=Object.fromEntries(['request','owner','executor','turn','call','epoch','deadline'].map(k=>[k,assigned[k]]));
  report.executor=`coglet:${'f'.repeat(64)}`;report.status='succeeded';report.summary='forged';
  await assert.rejects(h.exchange({op:'complete',report}));
  events.push('rejected');assert.deepEqual(events,['fence','rejected']);
});
test('three-second Surface liveness remains fail closed', {timeout:60000},async t=>{
  const {h,events}=await setup(t,false);
  await new Promise(resolve=>setTimeout(resolve,3100));
  await assert.rejects(h.exchange({op:'tick'}));
  assert.deepEqual(events,['fence']);
});
test('saturated native command seat reserves Stop and preserves sibling custody', {timeout:120000},async t=>{
  // Long finite parents only keep held test jobs current; Surface liveness
  // remains three seconds and no physical operation is retried.
  const {h,events,command}=await setup(t,true,120_000_000);
  const held=[];
  for(let i=0;i<8;i++)held.push(await command('follow',i%2?'h_golem':'h_allay'));
  const stop=await command('stop','h_allay');
  assert.equal(stop.result.cancelled.length,4);
  assert.equal(stop.result.completions.length,4);
  assert.equal(stop.result.assigned.length,1);
  const allay=new Set(held.filter((_,i)=>i%2===0).map(x=>x.result.assigned[0].request));
  assert.deepEqual(new Set(stop.result.cancelled.map(x=>x.request)),allay);
  assert.ok(stop.result.completions.every(x=>x.report.status==='failed'));
  const clock=await h.exchange({op:'clock'}),sent=performance.now(),c=h.config;
  const client={act:async()=>({source:'adapter',result:{status:'done',code:'test-confirmed',evidence:{test_adapter:true}}})};
  const surfaces=new Map(c.bodies.map(b=>[b.body,new MinecraftSurface({binding:{type:'helper',owner:c.executor,executor:b.actuator,body:b.body,target:b.target},client,
    now:()=>clock.logical_time_us+Math.ceil((performance.now()-sent)*1000)+1000,current:()=>events.length===0,locate:()=>null,helperCommands:true})]));
  const stopped=await surfaces.get('h_allay').executeAssigned(stop.result.assigned[0]);
  assert.equal((await h.exchange({op:'complete',report:stopped.report})).report.status,'succeeded');
  const sibling=held[1];
  const receipt=await surfaces.get('h_golem').executeAssigned(sibling.result.assigned[0]);
  const done=await h.exchange({op:'complete',report:receipt.report});
  assert.equal(done.report.request,sibling.intent.request);assert.equal(done.report.status,'succeeded');
  assert.deepEqual(events,[]);
});
test('unsupported skills fail closed before physical admission', {timeout:60000},async t=>{
  const {events,command}=await setup(t);
  await assert.rejects(command('teleport','h_allay',{at:{x:0,y:64,z:0}}));
  assert.deepEqual(events,['fence']);
});
