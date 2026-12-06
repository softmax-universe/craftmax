import test from 'node:test';
import assert from 'node:assert/strict';
import Ajv from 'ajv/dist/2020.js';
import defs from '../../spec/v0.1/defs.json' with {type:'json'};
import {policy} from '../../evals/villager/mind-fixture.mjs';
import {createVillagerRuntime} from '../villager/runtime.js';
import {createModelPort,scriptedBackend} from '../model-port/index.js';
const ajv=new Ajv(),bodyValid=ajv.compile(defs.$defs.body_id),playerValid=ajv.compile(defs.$defs.player_id);
const ids=[['h_villager','p_clicker'],['h_Npc_1','p_PlayerHash_Z'],['h_'+ 'A_-'.repeat(23)+'Z','p_'+ 'Z_-'.repeat(23)+'A']];
for(const [body,player] of ids)test(`villager runtime preserves valid wire IDs ${body.length}/${player.length} (${body.slice(0,12)})`,async()=>{
  assert.ok(bodyValid(body));assert.ok(playerValid(player));let calls=0;const sent=[];
  const runtime=createVillagerRuntime({policy,session:'ids',bindings:{[body]:'villager.mira'},questState:q=>q.state,
    port:createModelPort({backend:scriptedBackend(async()=>{calls++;return {villager_id:'villager.mira',lines:[policy.villagers['villager.mira'].states['state.basket.offered']]};})}),send:async a=>sent.push(a)});
  try {
    await runtime.receive({method:'villager.clicked',params:{body,seq:1,data:{villager:body,player,click:'c1',data_class:'minor',quest_state:{state:'state.basket.offered'}}}});
    assert.equal(calls,1);assert.equal(sent.length,1);assert.equal(sent[0].body,body);assert.equal(sent[0].payload.player,player);
  }finally{runtime.close();}
});
test('villager rejects the same invalid ID suffix/length cases as wire defs',async()=>{
  for(const suffix of ['', 'x'.repeat(71),'bad.dot','space name']) {
    const body='h_'+suffix,player='p_'+suffix;assert.equal(bodyValid(body),false);assert.equal(playerValid(player),false);
    let calls=0;const runtime=createVillagerRuntime({policy,session:'invalid-ids',bindings:{[body]:'villager.mira'},questState:()=>null,
      port:{dispatch:async()=>{calls++;throw new Error('must not call');}},send:async()=>assert.fail('must not send')});
    try {await runtime.receive({method:'villager.clicked',params:{body,seq:1,data:{villager:body,player,click:'c1',data_class:'minor',quest_state:{}}}});assert.equal(calls,0);}finally{runtime.close();}
  }
});
