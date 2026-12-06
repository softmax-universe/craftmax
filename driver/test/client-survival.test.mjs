import test from 'node:test';
import assert from 'node:assert/strict';
import {createWireSession} from '../../client-adapter/session.mjs';
import {validateResult} from '../src/schema.mjs';

// Minimal player bridges do not acquire extra authority merely because schemas exist.
test('all nine survival methods refuse unsupported without observation, policy or executor access when absent',async()=>{
 const forbidden=()=>assert.fail('unadvertised method must not read or execute');
 const bridge={observe:forbidden,port:{quarantined:false,run:forbidden,stop:forbidden},close:async()=>{}};
 const session=createWireSession({bridge,bodyId:'h_test',name:'[AI] Test',owner:{player:'p_test',data_class:'adult'},authorize:forbidden});
 const args={craft:{item:'minecraft:stick',count:1},smelt:{item:'minecraft:raw_iron',count:1},torch:{},
  harvest:{crop:'wheat',count:1},till_sow:{x:1,y:64,z:0,seed:'minecraft:wheat_seeds'},
  explore:{seconds:1},attack:{mob:'minecraft:zombie'},eat:{},sleep:{}};
 for(const [kind,value] of Object.entries(args)) {
  const op=`mc.${kind}`;
  const r=await session.act({jsonrpc:'2.0',id:op,method:op,params:{body:'h_test',deadline_s:1,args:value}});
  assert.equal(r.status,'rejected');assert.equal(r.code,'unsupported');assert.deepEqual(r.evidence,{});
  assert.equal(validateResult(op,r).ok,true);
 }
 await session.close();
});
