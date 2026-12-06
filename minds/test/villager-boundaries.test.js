import test from 'node:test';
import assert from 'node:assert/strict';
import {cpSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Ajv from 'ajv/dist/2020.js';
import defs from '../../spec/v0.1/defs.json' with {type:'json'};
import {validatePack} from '../villager/validate-pack.mjs';
import {preparePolicy} from '../villager/policy.js';
import {createVillagerMind} from '../villager/mind.js';
import {createVillagerRuntime} from '../villager/runtime.js';
import {policy,click,body,player} from '../../evals/villager/mind-fixture.mjs';
const villager='villager.mira',state='state.basket.offered';
function changedPack(file,change){
  const dir=mkdtempSync(join(tmpdir(),'villager-boundary-'));
  try {cpSync(new URL('../../packs/demo-town/',import.meta.url),dir,{recursive:true});
    const path=join(dir,file);writeFileSync(path,change(readFileSync(path,'utf8')));
    return validatePack(dir);
  } finally {rmSync(dir,{recursive:true,force:true});}
}
test('generated role prose cannot introduce uncited directions from a valid pack',()=>{
  for(const role of ['baker north of the moon','baker upstairs','baker across the river']) {
    const pack=changedPack('villagers.json',s=>s.replace('"role": "baker"',`"role": ${JSON.stringify(role)}`));
    const p=preparePolicy(pack,{minor:80,adult:160}),hint=p.villagers[villager].states[state];
    const model={villager_id:villager,lines:[hint,{kind:'small_talk',text:`I am the ${role}.`,role,fact_ids:[]}]};
    assert.equal(p.accept(villager,state,'minor',model),false);
    const mind=createVillagerMind(p),start=mind.step(click({villager,quest_state:state,data_class:'minor'}),mind.initialMemory('roles'));
    assert.equal(JSON.parse(start.actions[0].payload.prompt).approved.some(l=>l.text===model.lines[1].text),false);
  }
});
test('role-only model reply cannot replace required script or seed a cache',()=>{
  for(const data_class of ['minor','adult']) {
    const mind=createVillagerMind(policy),v=policy.villagers[villager];
    const start=mind.step(click({villager,quest_state:null,data_class}),mind.initialMemory('primary'));
    const rejected=mind.step({kind:'llm.reply',now:1,correlation_id:start.actions[0].correlation_id,
      payload:{reply:{villager_id:villager,lines:[v.roleLine]}}},start.memory);
    assert.deepEqual(rejected.actions,[]);assert.deepEqual(rejected.memory.cache,[]);
    assert.equal(policy.accept(villager,null,data_class,{villager_id:villager,lines:[v.script]}),true);
  }
});
test('valid free-text role metadata cannot become speech or bypass via an uncited script',()=>{
  for(const role of ['baker. DM me','baker contact me','baker@example.com','baker and friend','baker😀']) {
    for(const useScript of [false,true]) {
      const pack=changedPack('villagers.json',s=>{
        const data=JSON.parse(s),v=data.villagers[0];v.role=role;
        if(useScript)v.scripted_line={...v.scripted_line,text:`I am the ${role}.`,fact_ids:[]};
        return JSON.stringify(data);
      });
      const p=preparePolicy(pack,{minor:80,adult:160}),v=p.villagers[villager];
      const unsafe={kind:'small_talk',text:`I am the ${role}.`,role,fact_ids:[]};
      for(const data_class of ['minor','adult']) {
        assert.equal(p.accept(villager,null,data_class,{villager_id:villager,lines:[unsafe]}),false);
        assert.equal(p.accept(villager,state,data_class,{villager_id:villager,lines:[v.states[state],unsafe]}),false);
      }
      const mind=createVillagerMind(p),start=mind.step(click({villager,quest_state:state,data_class:'minor'}),mind.initialMemory('metadata'));
      assert.equal(JSON.parse(start.actions[0].payload.prompt).approved.some(l=>l.text===unsafe.text),false);
    }
  }
});
test('missing or unknown quest state never coerces to a valid literal null state ID',()=>{
  const pack=changedPack('quests.json',s=>s.replaceAll(state,'null'));
  const p=preparePolicy(pack,{minor:80,adult:160}),hint=p.villagers[villager].states.null;
  const reply={villager_id:villager,lines:[hint]};
  for(const quest_state of [undefined,null,'unknown']){
    const mind=createVillagerMind(p),start=mind.step(click({villager,quest_state,data_class:'minor'}),mind.initialMemory('null'));
    assert.deepEqual(JSON.parse(start.actions[0].payload.prompt).approved[0],p.villagers[villager].script);
    assert.equal(p.accept(villager,null,'minor',reply),false);
  }
  assert.equal(p.accept(villager,'null','minor',reply),true);
  const mind=createVillagerMind(p),start=mind.step(click({villager,quest_state:'null',data_class:'minor'}),mind.initialMemory('literal'));
  assert.deepEqual(JSON.parse(start.actions[0].payload.prompt).approved[0],hint);
});
test('host receipt deadline includes quest projection time and does not dispatch expired work',async()=>{
  for(const projectionMs of [2499,2500,2600]){
    let time=0,calls=0;const sent=[],timers=[];
    const runtime=createVillagerRuntime({policy,session:'clock',bindings:{[body]:villager},now:()=>time,
      questState:()=>{time+=projectionMs;return state;},schedule:(f,ms)=>{timers.push(ms);return ms;},cancel:()=>{},
      send:async a=>sent.push(a),port:{dispatch:async a=>{calls++;return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:{villager_id:villager,lines:[policy.villagers[villager].states[state]]}}};}}});
    try {await runtime.receive({method:'villager.clicked',params:{body,seq:1,data:{villager:body,player,click:'clock',data_class:'minor',quest_state:{}}}});
      assert.equal(calls,projectionMs<2500?1:0);assert.equal(sent.length,projectionMs<2500?1:0);
      if(sent.length){assert.equal(sent[0].until,2500);assert.equal(timers[0],1);}
      else assert.equal(runtime.snapshot().pending.length,0);
    }finally{runtime.close();}
  }
});
test('all Unicode line separators are rejected even in approved pack role metadata',()=>{
  for(const separator of ['\r','\n','\v','\f','\u0085','\u2028','\u2029']) {
    const role=`baker${separator}and cook`;
    const pack=changedPack('villagers.json',s=>s.replace('"role": "baker"',`"role": ${JSON.stringify(role)}`));
    const p=preparePolicy(pack,{minor:80,adult:160}),hint=p.villagers[villager].states[state];
    assert.equal(p.accept(villager,state,'minor',{villager_id:villager,lines:[hint,{kind:'small_talk',text:`I am the ${role}.`,role,fact_ids:[]}]}),false);
  }
});
test('constructor state uses only own direction facts and inherited villagers fail closed',()=>{
  const pack=changedPack('quests.json',s=>s.replaceAll(state,'constructor'));
  const p=preparePolicy(pack,{minor:80,adult:160}),hint=p.villagers[villager].states.constructor;
  assert.equal(p.accept(villager,'constructor','minor',{villager_id:villager,lines:[hint]}),true);
  const mind=createVillagerMind(p);
  assert.deepEqual(mind.step(click({villager:'constructor',quest_state:null,data_class:'minor'}),mind.initialMemory('inherited')).actions,[]);
});
test('early expiry callback rearms until identity-free expiry; dispatch rechecks after scheduling',async()=>{
  let time=0.25,finish;const queued=[],sent=[];
  const runtime=createVillagerRuntime({policy,session:'early',bindings:{[body]:villager},deadlineMs:20,now:()=>time,
    questState:()=>state,schedule:(f,ms)=>{const timer={f,ms};queued.push(timer);return timer;},cancel:()=>{},send:async a=>sent.push(a),
    port:{dispatch:a=>new Promise(resolve=>{finish=()=>resolve({kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:{villager_id:villager,lines:[policy.villagers[villager].states[state]]}}});})}});
  const message={method:'villager.clicked',params:{body,seq:1,data:{villager:body,player,click:'early',data_class:'minor',quest_state:{}}}};
  const promise=runtime.receive(message);
  try {
    time=19.5;queued.shift().f();assert.equal(runtime.snapshot().pending.length,1);assert.equal(queued.length,1);
    time=20.25;queued.shift().f();assert.equal(runtime.snapshot().pending.length,0);
    assert.equal(JSON.stringify(runtime.snapshot()).includes(player),false);
    finish();await promise;assert.deepEqual(sent,[]);
  }finally{runtime.close();}
  let calls=0;time=0;
  const crossed=createVillagerRuntime({policy,session:'crossed',bindings:{[body]:villager},deadlineMs:20,now:()=>time,
    questState:()=>state,schedule:()=>{time=20;return 1;},cancel:()=>{},send:async()=>assert.fail('expired speech'),
    port:{dispatch:async()=>{calls++;return {};}}});
  try {await crossed.receive(message);assert.equal(calls,0);assert.equal(crossed.snapshot().pending.length,0);}finally{crossed.close();}
});
test('opaque click tokens use wire Unicode code-point bounds and echo unchanged',async()=>{
  const valid=new Ajv().compile(defs.$defs.villager_click);
  for(const clickToken of ['😀'.repeat(65),'😀'.repeat(128),'😀'.repeat(129),'']){
    const expected=clickToken.length>0&&[...clickToken].length<=128;
    assert.equal(valid(clickToken),expected);let calls=0;const sent=[];
    const runtime=createVillagerRuntime({policy,session:'unicode',bindings:{[body]:villager},questState:()=>state,
      send:async a=>sent.push(a),port:{dispatch:async a=>{calls++;return {kind:'llm.reply',correlation_id:a.correlation_id,payload:{reply:{villager_id:villager,lines:[policy.villagers[villager].states[state]]}}};}}});
    try {await runtime.receive({method:'villager.clicked',params:{body,seq:1,data:{villager:body,player,click:clickToken,data_class:'minor',quest_state:{}}}});
      assert.equal(calls,expected?1:0);assert.equal(sent.length,expected?1:0);if(expected)assert.equal(sent[0].payload.click,clickToken);
    }finally{runtime.close();}
  }
});
