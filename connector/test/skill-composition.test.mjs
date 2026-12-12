// Synthetic Adapter world. No Paper or live-model qualification claim.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SkillController} from '../skill-controller.mjs';
import {composeComposition} from '../skill-build-profile.mjs';
import {registration} from '../capability-catalog.mjs';
import {reloadSynthesizedSkills} from '../../skills/cogent/library.mjs';
const body='h_composition',owner='p_owner',origin={x:0,y:64,z:0};
const target={x:2,y:64,z:1};
const input={body,approval:'approval-one',steps:[{kind:'goto',x:1,y:64,z:1},{kind:'place',...target,block:'minecraft:stone'}]};
class World extends EventEmitter {
  constructor(){super();this.routes=new Map([[body,{server:'fixture',capabilities:{creative:true,ops:['mc.goto','mc.place','mc.query','mc.preview']}}]]);this.calls=[];this.pos={...origin};this.block='minecraft:air';this.seq=0;this.approvals=0;this.releases=0;this.valid=true;}
  state(){return {body,seq:++this.seq,at:Date.now(),data:{pos:this.pos,hp:20,inventory:[],owner:{player:owner,online:true,stop_epoch:'one'},near:[],scan:[{pos:{...target,y:63},block:'minecraft:stone'},...(!this.sparse?[{pos:target,block:this.block}]:[])],entities:[],task:null}};}
  receiptSequence(raw){return raw.sequence;}
  async act(op,id,args){
    this.calls.push({op,args});let result;
    if(op==='mc.goto'){this.pos={x:args.x,y:args.y,z:args.z};result={status:'done',code:'arrived',note:'',evidence:{pos:this.pos}};}
    if(op==='mc.place'){
      if(!this.contradict)this.block=args.block;
      result={status:'done',code:'placed',note:'',evidence:{held:null,changed:[{pos:target,from:'minecraft:air',to:args.block}]}};
      if(this.refuse)result={status:'failed',code:'blocked',note:'',evidence:{}};
    }
    if(op==='mc.query')result={status:'done',code:'queried',note:'',evidence:{what:'inventory',inventory:[]}};
    const raw={id:`r-${this.calls.length}`,source:'adapter',sequence:this.seq,result};
    if(op==='mc.query')this.emit('notification',{server:'fixture',message:{method:'mc.state',params:this.state()}});
    return raw;
  }
  approve=async()=>{this.approvals++;return {previewLease:'00000000-0000-0000-0000-000000000001',valid:()=>this.valid,refresh:async()=>this.valid,release:async()=>{this.releases++;}};};
}
async function setup(t,options={}){
  const dir=await mkdtemp(join(tmpdir(),'composition-')),connector=new World();
  const config={connector,body,owner,synthesizedDir:dir,registration:()=>registration(connector),approve:connector.approve,...options};
  const controller=new SkillController(config);
  t.after(async()=>{controller.close();await rm(dir,{recursive:true,force:true});await reloadSynthesizedSkills({synthesizedDir:dir});});
  return {dir,connector,controller,config};
}
test('composition qualifies exact receipts plus world delta, stores and reopens with fresh approval',async t=>{
  const {controller,connector,dir,config}=await setup(t);
  const first=await controller.run(input);
  assert.equal(first.kind,'synthesized',JSON.stringify(first));assert.equal(first.verification.successfulActs,2);
  assert.equal(connector.block,'minecraft:stone');assert.equal(connector.releases,1);
  assert.equal((await readdir(dir)).filter(f=>f.endsWith('.json')).length,1);
  connector.pos={...origin};connector.block='minecraft:air';controller.close();
  const next=new SkillController({...config,provider:()=>{throw Error('must reuse');}});t.after(()=>next.close());
  const second=await next.run({...input,approval:'approval-two'});
  assert.equal(second.kind,'reused',JSON.stringify(second));assert.equal(second.skillId,first.skillId);
  assert.equal(connector.approvals,2);assert.equal(connector.releases,2);
});
test('preview release failure retires before publishing Skill-Memory, without replay',async t=>{
  const {controller,connector,dir}=await setup(t,{approve:async()=>({
    previewLease:'00000000-0000-0000-0000-000000000001',valid:()=>true,refresh:async()=>true,
    release:async()=>{connector.releases++;throw Error('uncertain release');}
  })});
  const r=await controller.run(input);
  assert.equal(r.fatal,true);assert.equal(r.attempts,1);assert.match(r.failures[0].reason,/preview cleanup failed/);
  assert.equal(connector.releases,1);assert.equal(connector.block,'minecraft:stone');
  assert.deepEqual(await readdir(dir),[]);
  await assert.rejects(controller.run(input),/reconciliation/);
});
test('missing scan cell is unknown; no movement, placement, publication or retry',async t=>{
  const {controller,connector,dir}=await setup(t);connector.sparse=true;
  const r=await controller.run(input);assert.equal(r.fatal,true);assert.equal(r.attempts,1);
  assert.equal(connector.calls.filter(c=>c.op!=='mc.query').length,0);assert.deepEqual(await readdir(dir),[]);
});
test('contradictory block state or failed placement retires without destructive cleanup/retry',async t=>{
  for(const mode of ['contradict','refuse']){
    const {controller,connector,dir}=await setup(t);connector[mode]=true;
    const r=await controller.run(input);assert.equal(r.fatal,true,JSON.stringify(r));assert.equal(r.attempts,1);
    assert.equal(connector.calls.filter(c=>c.op==='mc.place').length,1);
    assert.equal(connector.calls.filter(c=>c.op==='mc.goto').length,1);assert.deepEqual(await readdir(dir),[]);
    await assert.rejects(controller.run(input),/reconciliation/);
  }
});
test('revoked approval before generated source dispatch never mutates',async t=>{
  let world;const {controller,connector,dir}=await setup(t,{provider:i=>{world.valid=false;return composeComposition(i);}});world=connector;
  const r=await controller.run(input);assert.equal(r.fatal,true);assert.equal(r.attempts,1);
  assert.equal(connector.calls.filter(c=>c.op!=='mc.query').length,0);assert.deepEqual(await readdir(dir),[]);assert.equal(connector.releases,1);
});
test('three incomplete pre-place compositions restore origin before retry, never publish',async t=>{
  const {controller,connector,dir}=await setup(t,{provider:i=>composeComposition(i).replace('if(mem.next===1)','if(mem.next===99)')});
  const r=await controller.run(input);assert.equal(r.attempts,3);assert.equal(r.kind,'synthesis_failed');assert.equal(r.fatal,undefined,JSON.stringify(r));
  assert.deepEqual(connector.pos,origin);assert.equal(connector.calls.filter(c=>c.op==='mc.goto').length,6);
  assert.equal(connector.calls.filter(c=>c.op==='mc.place').length,0);assert.deepEqual(await readdir(dir),[]);
});
