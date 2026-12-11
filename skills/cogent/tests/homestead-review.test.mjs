import test from 'node:test';
import assert from 'node:assert/strict';
import { Homestead } from './homestead-fixture.mjs';
import { skillRequest } from '../skill-recall.js';
import { skillAvailability } from '../capabilities.mjs';
import { validateOptionalReceipt } from '../survival-contract.mjs';
import { MinecraftRunner } from '../runner.mjs';
import { SurvivalAide, fullConfig } from './survival-fixture.mjs';
const tree=()=>{const w=new Homestead().block(2,63,0,'grass_block').block(2,64,0,'oak_log').block(2,65,0,'oak_log').block(3,65,0,'oak_leaves');w.items['minecraft:oak_sapling']=2;return w;};
test('state-only grass stump uses exact confirmed dig without inventing an air observation',()=>{
 const w=tree();w.omitAir=true;assert.equal(w.run('fell-and-replant').done,true);assert.equal(w.blocks.get('2,64,0'),'minecraft:oak_sapling');
});
test('replant-only prose cannot authorize cutting a tree',()=>{
 assert.equal(skillRequest('replant a tree',{owner:fullConfig.owner,requester:fullConfig.owner}),null);
});
test('connected trees with multiple rooted trunks refuse before any destructive action',()=>{
 const w=tree().block(3,63,0,'dirt').block(3,64,0,'oak_log');
 assert.match(w.run('fell-and-replant').failed,/none_found|ambiguous/);assert.equal(w.calls.some(a=>a.kind==='dig'),false);
});
test('none_found cannot attribute inventory arriving during survey to harvest surplus',()=>{
 const w=new Homestead().chest(1,64,0,{'minecraft:bread':3});
 w.after=a=>{if(a.kind==='view_container')w.items['minecraft:wheat']=5;};
 assert.equal(w.run('farm-and-replant').done,true);assert.equal(w.calls.some(a=>a.kind==='store'),false);assert.equal(w.items['minecraft:wheat'],5);
});
test('post-harvest survey injection cannot expand the attributable harvest budget',()=>{
 const w=new Homestead().block(1,63,0,'farmland').block(1,64,0,'wheat').chest(1,64,2,{'minecraft:bread':3});w.mature.add('1,64,0');
 w.after=a=>{if(a.kind==='view_container')w.items['minecraft:wheat']+=5;};
 assert.match(w.run('farm-and-replant').failed,/ambiguous_inventory/);assert.equal(w.calls.some(a=>a.kind==='store'),false);
});
test('zero-progress harvest refusal is a normal runner failure, positive rejected progress remains invalid',async()=>{
 const payload={body:fullConfig.body,deadline_s:60,args:{crop:'wheat',count:3,replant:true}};
 for(const code of ['inventory_full','not_in_claim']) assert.doesNotThrow(()=>validateOptionalReceipt({status:'rejected',code,note:'',evidence:{changed:0,replanted:0}},'mc.harvest',payload));
 assert.throws(()=>validateOptionalReceipt({status:'rejected',code:'inventory_full',note:'',evidence:{changed:1,replanted:0}},'mc.harvest',payload));
 const io=new SurvivalAide();io.failures.push({status:'rejected',code:'inventory_full',note:'',evidence:{changed:0,replanted:0}});
 const runner=new MinecraftRunner({io,config:fullConfig,task:{id:'zero',skill:'farm-and-replant'}});
 let r;for(let i=0;i<8;i++){r=await runner.tick();if(r.status!=='running')break;}
 assert.equal(r.status,'failed');assert.notEqual(r.status,'outcome_unknown');assert.equal(io.calls.filter(c=>c.method==='act').length,1);
});
test('reachable farmland is not starved by an earlier far cell',()=>{
 const w=new Homestead().block(6,63,0,'farmland').block(6,64,0,'air').block(1,63,0,'farmland').block(1,64,0,'air');w.items['minecraft:wheat_seeds']=1;
 w.before=a=>{if(a.kind==='till_sow')assert.ok(Math.hypot(a.x+.5-w.pos.x,a.y+.5-w.pos.y,a.z+.5-w.pos.z)<=4);};
 assert.equal(w.run('farm-and-replant',{radius:8}).done,true);assert.equal(w.blocks.get('1,64,0'),'minecraft:wheat');assert.equal(w.blocks.get('6,64,0'),'minecraft:air');
});
test('tree beyond bounded ground reach is rejected before partial felling',()=>{
 const w=tree().block(2,66,0,'oak_log').block(2,67,0,'oak_log').block(2,68,0,'oak_log').block(2,69,0,'oak_log');
 const r=w.run('fell-and-replant');assert.match(r.failed,/none_found|out_of_reach/);assert.equal(w.calls.some(a=>a.kind==='dig'),false);
});
test('farm discovery validates replant=true against narrowed actuator schema',()=>{
 const io=new SurvivalAide(),a=io.reg.apps[0].actuators.find(a=>a.name===fullConfig.operations['mc.harvest']);
 a.args={type:'object',required:['body','deadline_s','args'],properties:{body:{type:'string'},deadline_s:{type:'number'},args:{type:'object',properties:{replant:{const:false}}}}};
 const context={registry:io.reg,config:fullConfig};assert.equal(skillAvailability('farm-and-replant',context).supported,false);
 assert.equal(skillRequest('farm and replant',{...context,owner:fullConfig.owner,requester:fullConfig.owner}),null);
});
test('first post-harvest observation cannot credit implausible unrelated wheat',()=>{
 const w=new Homestead().block(1,63,0,'farmland').block(1,64,0,'wheat').chest(1,64,2,{'minecraft:bread':3});w.mature.add('1,64,0');
 w.after=a=>{if(a.kind==='harvest')w.items['minecraft:wheat']+=23;};
 assert.equal(w.run('farm-and-replant').done,true);assert.equal(w.calls.some(a=>a.kind==='store'),false);
});
test('confirmed zero-effect sow reach refusal skips only that soil and tries a distinct cell',()=>{
 const w=new Homestead().block(2,63,0,'farmland').block(2,64,0,'air').block(1,63,0,'farmland').block(1,64,0,'air');w.items['minecraft:wheat_seeds']=1;
 w.receipt=a=>a.kind==='till_sow' && a.x===2?{status:'rejected',code:'out_of_reach',note:'',evidence:{}}:null;
 assert.equal(w.run('farm-and-replant').done,true);assert.equal(w.blocks.get('1,64,0'),'minecraft:wheat');
 assert.equal(w.calls.filter(a=>a.kind==='till_sow' && a.x===2).length,1);
});
test('single-root diagonal acacia continuation is cleared before replant success',()=>{
 const w=new Homestead().block(2,63,0,'dirt').block(2,64,0,'acacia_log').block(2,65,0,'acacia_log').block(3,66,0,'acacia_log').block(4,66,0,'acacia_leaves');w.items['minecraft:acacia_sapling']=1;
 assert.equal(w.run('fell-and-replant').done,true);assert.equal(w.blocks.get('3,66,0'),'minecraft:air');
});
test('farm container read shape is checked before harvesting',()=>{
 const io=new SurvivalAide(),a=io.reg.apps[0].actuators.find(a=>a.name===fullConfig.operations['mc.view_container']);
 a.args={type:'object',properties:{args:{type:'object',required:['pos'],properties:{pos:{type:'object'}}}}};
 assert.equal(skillAvailability('farm-and-replant',{registry:io.reg,config:fullConfig}).supported,false);
});
