import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWireSession} from '../../client-adapter/session.mjs';
import {validateResult} from '../src/schema.mjs';

export const hazardArgs={
  'mc.seal_liquid':{liquid:'minecraft:lava',radius:3,block:'minecraft:cobblestone'},
  'mc.escape_liquid':{},'mc.dig_down':{dist:3},'mc.to_surface':{},'mc.flee':{dist:8},
};
for(const [method,args] of Object.entries(hazardArgs)) test(`disabled ${method}: unsupported without observation, policy or executor acquisition`,async()=>{
 let reads=0,effects=0;
 const bridge={observe(){reads++;throw new Error('must not observe');},port:{get run(){effects++;throw new Error('must not acquire executor');}},async close(){}};
 const session=createWireSession({bridge,bodyId:'h_disabled',name:'[AI] Disabled',owner:{player:'p_owner',data_class:'adult'},authorize(){reads++;throw new Error('must not authorize disabled work');}});
 const result=await session.act({jsonrpc:'2.0',id:method,method,params:{body:'h_disabled',deadline_s:5,args}});
 assert.equal(result.status,'rejected');assert.equal(result.code,'unsupported');assert.equal(validateResult(method,result).ok,true);
 assert.equal(reads,0);assert.equal(effects,0);
});
