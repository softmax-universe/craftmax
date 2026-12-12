// Synthetic boundary tests only: no Paper/live inference evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SkillController, composeRoute } from '../skill-controller.mjs';
import { registration } from '../capability-catalog.mjs';
import { reloadSynthesizedSkills } from '../../skills/cogent/library.mjs';

const body='h_route',owner='p_owner',origin={x:0,y:64,z:0};
const route={body,waypoints:[{x:5,y:64,z:0},{x:9,y:64,z:3}]};
class SyntheticConnector extends EventEmitter {
  constructor(){super();this.routes=new Map([[body,{server:'fixture',capabilities:{ops:['mc.goto','mc.query','mc.stop']}}]]);this.pos={...origin};this.seq=0;this.calls=[];this.epoch='epoch';this.online=true;this.hp=20;this.inventory=[];}
  state(){return {body,seq:++this.seq,at:Date.now(),data:{pos:{...this.pos},hp:this.hp,inventory:this.inventory,owner:{player:owner,online:this.online,stop_epoch:this.epoch},near:[],scan:[],entities:[],task:null}};}
  emitState(){this.emit('notification',{server:'fixture',message:{method:'mc.state',params:this.state()}});}
  receiptSequence(raw){return raw.sequence;}
  async act(op,id,args){
    this.calls.push({op,id,args:structuredClone(args)});
    const n=this.calls.length;
    let raw;
    if(this.handle)raw=await this.handle(op,args,n);
    if(!raw){
      if(op==='mc.goto')this.pos={x:args.x,y:args.y,z:args.z};
      raw={id:`receipt-${n}`,source:'adapter',result:{status:'done',code:op==='mc.goto'?'arrived':'queried',note:'',evidence:op==='mc.goto'?{pos:{...this.pos}}:{what:'inventory',inventory:this.inventory}}};
    }
    raw.sequence=this.seq;
    if(op==='mc.query'&&!this.omitState)this.emitState();
    return raw;
  }
}
async function setup(t,options={}){
  const dir=await mkdtemp(join(tmpdir(),'route-controller-')),connector=new SyntheticConnector();
  const config={connector,body,owner,synthesizedDir:dir,registration:()=>registration(connector),...options};
  const controller=new SkillController(config);
  t.after(async()=>{controller.close();await rm(dir,{recursive:true,force:true});await reloadSynthesizedSkills({synthesizedDir:dir});});
  return {dir,connector,controller,config};
}
const moves=c=>c.calls.filter(c=>c.op==='mc.goto');

test('production composer traverses sandbox, live verifier, durable memory and restart reuse',async t=>{
  const {controller,connector,dir,config}=await setup(t);
  const first=await controller.run(route);
  assert.equal(first.kind,'synthesized',JSON.stringify(first));assert.equal(first.attempts,1);
  assert.equal(first.verification.mode,'live');assert.equal(first.verification.successfulActs,2);
  assert.deepEqual(connector.pos,route.waypoints.at(-1));
  assert.equal(moves(connector).length,2);assert.equal(first.receipts.filter(r=>r.result.code==='arrived').length,2);
  const files=await readdir(dir);assert.equal(files.filter(f=>f.endsWith('.mjs')).length,1);assert.equal(files.filter(f=>f.endsWith('.json')).length,1);
  const saved=JSON.parse(await readFile(join(dir,files.find(f=>f.endsWith('.json'))),'utf8'));
  assert.equal(saved.mode,'live');assert.equal(saved.skillId,first.skillId);assert.ok(saved.receipts.every(r=>r.source==='adapter'&&r.id));
  connector.pos={...origin};controller.close();
  const reopened=new SkillController({...config,provider:()=>{throw Error('reuse must not regenerate');}});t.after(()=>reopened.close());
  const second=await reopened.run(route);
  assert.equal(second.kind,'reused');assert.equal(second.skillId,first.skillId);assert.equal(moves(connector).length,4);
});

test('known failed first trial rolls back and reads origin before second generation',async t=>{
  let calls=0,fixture;
  const provider=async input=>{
    calls++;if(calls===2)assert.deepEqual(fixture.connector.pos,origin);
    const source=composeRoute(input);
    // A partial composition is safe but fails the independent full-route goal.
    return calls===1?source.replace("if (mem.next === 1)","if (mem.next === 99)"):source;
  };
  fixture=await setup(t,{provider});
  const result=await fixture.controller.run(route);
  assert.equal(result.kind,'synthesized',JSON.stringify(result));assert.equal(result.attempts,2);
  assert.deepEqual(moves(fixture.connector).map(c=>c.args.x),[5,0,5,9]);
});

test('three failed partial trials restore before every retry and never publish',async t=>{
  const {controller,connector,dir}=await setup(t,{provider:input=>composeRoute(input).replace("if (mem.next === 1)","if (mem.next === 99)")});
  const result=await controller.run(route);
  assert.equal(result.kind,'synthesis_failed');assert.equal(result.attempts,3);assert.equal(result.fatal,undefined);
  assert.deepEqual(connector.pos,origin);assert.equal(moves(connector).length,6);assert.deepEqual(await readdir(dir),[]);
});

test('local success-looking envelope is never a real Adapter receipt, no replay/rollback',async t=>{
  const {controller,connector,dir}=await setup(t);
  connector.handle=async(op,args,n)=>op==='mc.goto'?{id:`r-${n}`,source:'local',result:{status:'done',code:'arrived',note:'',evidence:{pos:args}}}:null;
  const result=await controller.run(route);
  assert.equal(result.kind,'synthesis_failed');assert.equal(result.attempts,1);assert.equal(result.fatal,true);
  assert.equal(moves(connector).length,1);assert.deepEqual(await readdir(dir),[]);
  await assert.rejects(controller.run(route),/reconciliation/);
});

test('lost terminal outcome never mutates cleanup or retries',async t=>{
  const {controller,connector}=await setup(t);
  connector.handle=async(op)=>{if(op==='mc.goto'){connector.pos={...route.waypoints[0]};throw Error('lost reply');}};
  const result=await controller.run(route);
  assert.equal(result.fatal,true);assert.equal(result.attempts,1);assert.equal(moves(connector).length,1);
});

test('fresh state contradicting receipt prevents publication and restores origin',async t=>{
  const {controller,connector,dir}=await setup(t);
  connector.handle=async(op,args,n)=>op==='mc.goto'&&args.x!==0?{id:`r-${n}`,source:'adapter',result:{status:'done',code:'arrived',note:'',evidence:{pos:{x:args.x,y:args.y,z:args.z}}}}:null;
  const result=await controller.run(route);
  assert.equal(result.kind,'synthesis_failed');assert.equal(result.attempts,3);assert.deepEqual(await readdir(dir),[]);assert.deepEqual(connector.pos,origin);
});

test('unexpected inventory delta retires without unsafe rollback',async t=>{
  const {controller,connector,dir}=await setup(t);
  connector.handle=async op=>{if(op==='mc.goto')connector.inventory=[{item:'minecraft:dirt',count:1}];};
  const result=await controller.run(route);
  assert.equal(result.fatal,true);assert.equal(result.attempts,1);assert.equal(moves(connector).length,2);assert.deepEqual(await readdir(dir),[]);
});

test('owner Stop during provider wait prevents first action and retry',async t=>{
  let release,started;
  const ready=new Promise(resolve=>started=resolve),gate=new Promise(resolve=>release=resolve);
  const {controller,connector}=await setup(t,{provider:async input=>{started();await gate;return composeRoute(input);}});
  const work=controller.run(route);await ready;controller.cancel();release();
  const result=await work;assert.equal(result.fatal,true);assert.equal(result.attempts,1);assert.equal(moves(connector).length,0);
});

test('owner Stop epoch or route replacement retires before next leg',async t=>{
  for(const change of [c=>{c.epoch='new';},c=>{c.routes.set(body,{...c.routes.get(body)});}]){
    const {controller,connector}=await setup(t);
    connector.handle=async(op)=>{if(op==='mc.goto')change(connector);};
    const result=await controller.run(route);assert.equal(result.fatal,true);assert.equal(moves(connector).length,1);
  }
});

test('missing primitive is classified before effects and arbitrary objective fields refuse',async t=>{
  const {controller,connector,dir}=await setup(t);
  connector.routes.get(body).capabilities.ops=['mc.query'];
  const result=await controller.run(route);assert.equal(result.kind,'missing_capability');assert.deepEqual(result.missingOps,['mc.goto']);assert.equal(connector.calls.length,0);
  await assert.rejects(controller.run({...route,goal:'build a castle'}),/invalid/);
  await assert.rejects(controller.run({body,waypoints:[{x:0,y:64,z:0,player:owner}]}),/invalid/);
  assert.deepEqual(await readdir(dir),[]);
});

test('memory tampering cannot become an executable verified route',async t=>{
  const {controller,connector,dir}=await setup(t);
  const result=await controller.run(route);assert.equal(result.kind,'synthesized');
  const manifest=(await readdir(dir)).find(f=>f.endsWith('.json'));
  const saved=JSON.parse(await readFile(join(dir,manifest),'utf8'));saved.digest='tampered';await writeFile(join(dir,manifest),JSON.stringify(saved));
  const n=moves(connector).length;
  await assert.rejects(controller.run(route),/identity\/proof mismatch/);assert.equal(moves(connector).length,n);
});

test('no fresh state means no trial, no cached-state or simulator fallback',async t=>{
  const {controller,connector,dir}=await setup(t,{stateTimeoutMs:5});connector.omitState=true;
  const result=await controller.run(route);assert.equal(result.fatal,true);assert.equal(moves(connector).length,0);assert.deepEqual(await readdir(dir),[]);
});

test('Adapter radius-one arrival is supported, not exact teleportation',async t=>{
  const {controller,connector}=await setup(t);
  connector.handle=async(op,args,n)=>{
    if(op!=='mc.goto')return;
    connector.pos={x:args.x-1,y:args.y,z:args.z};
    return {id:`r-${n}`,source:'adapter',result:{status:'done',code:'arrived',note:'',evidence:{pos:{...connector.pos}}}};
  };
  assert.equal((await controller.run(route)).kind,'synthesized');
});

test('failed exact-cell rollback is fatal, never a second speculative trial',async t=>{
  const {controller,connector,dir}=await setup(t,{provider:input=>composeRoute(input).replace("if (mem.next === 1)","if (mem.next === 99)")});
  connector.handle=async(op,args,n)=>{
    if(op!=='mc.goto'||args.x!==0)return;
    connector.pos={x:1,y:64,z:0};
    return {id:`r-${n}`,source:'adapter',result:{status:'done',code:'arrived',note:'',evidence:{pos:{...connector.pos}}}};
  };
  const result=await controller.run(route);assert.equal(result.fatal,true);assert.equal(result.attempts,1);assert.equal(moves(connector).length,2);assert.deepEqual(await readdir(dir),[]);
});

test('candidate cannot add extra destinations outside the typed ExpectedDelta',async t=>{
  const {controller,connector,dir}=await setup(t,{provider:input=>composeRoute(input).replace('x:5,','x:500,')});
  const result=await controller.run(route);assert.equal(result.fatal,true);assert.equal(moves(connector).length,0);assert.deepEqual(await readdir(dir),[]);
});

test('concurrent requests reject rather than queue or merge',async t=>{
  let release,started;const ready=new Promise(r=>started=r),gate=new Promise(r=>release=r);
  const {controller}=await setup(t,{provider:async input=>{started();await gate;return composeRoute(input);}});
  const first=controller.run(route);await ready;assert.equal(controller.active(body),true);
  await assert.rejects(controller.run(route),/busy/);release();assert.equal((await first).kind,'synthesized');assert.equal(controller.active(body),false);
});

test('pre-query target state cannot hide contradictory post-receipt world state',async t=>{
  const {controller,connector,dir}=await setup(t);
  connector.handle=async(op)=>{
    if(op==='mc.query') {
      // Arrives during dispatch/pacing, BEFORE the receipt ordering barrier.
      connector.emitState();connector.pos={...origin};
    }
  };
  const result=await controller.run(route);
  assert.equal(result.kind,'synthesis_failed');assert.equal(result.attempts,3);
  assert.deepEqual(await readdir(dir),[]);
});

test('reused route failures retain concise cleanup or reconciliation disposition',async t=>{
  for(const uncertain of [false,true]) {
    const {controller,connector}=await setup(t);
    assert.equal((await controller.run(route)).kind,'synthesized');connector.pos={...origin};
    connector.handle=async(op,args,n)=>{
      if(op!=='mc.goto')return;
      if(uncertain)throw Error('lost reply');
      return {id:`r-${n}`,source:'adapter',result:{status:'rejected',code:'blocked',note:'',evidence:{}}};
    };
    const n=moves(connector).length,result=await controller.run(route);
    assert.equal(result.kind,'reuse_failed');assert.equal(result.fatal,uncertain);
    assert.match(result.face_text,uncertain?/reconciliation/:/cleanup was verified/);
    assert.equal(moves(connector).length,n+1);
  }
});
