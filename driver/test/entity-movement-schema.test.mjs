import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateMessage,validateResult} from '../src/schema.mjs';
const act=(op,args)=>validateMessage('to_adapter',{jsonrpc:'2.0',id:'entity-test',method:op,params:{body:'h_pip',deadline_s:30,args}});
test('entity/player movement selectors are exclusive, optional and not a distance limit',()=>{
  for(const args of [{dist:2,seconds:30},{entity:'e_cow',dist:2,seconds:30},{entity:'h_dot',dist:2,seconds:30},{player:'p_friend',dist:2,seconds:30}]) assert.equal(act('mc.follow',args).ok,true,JSON.stringify(args));
  for(const args of [{entity:'Dot',dist:2,seconds:30},{entity:'h_dot',player:'p_friend',dist:2,seconds:30}]) assert.equal(act('mc.follow',args).ok,false);
  for(const args of [{x:10000,y:88,z:-10000},{entity:'h_dot'},{player:'p_friend'},{}]) assert.equal(act('mc.goto',args).ok,true,JSON.stringify(args));
  for(const args of [{entity:'h_dot',player:'p_friend'},{entity:'h_dot',x:1,y:2,z:3},{y:88}]) assert.equal(act('mc.goto',args).ok,false);
});
test('custom helper names and entity IDs survive strict query and state validation',()=>{
  const entities=[{entity:'e_1234',name:'[AI] Dot',kind:'minecraft:allay',pos:{x:12,y:88,z:-16}}];
  const result=validateResult('mc.query',{status:'done',code:'queried',note:'entities',evidence:{what:'entities',entities}});
  assert.equal(result.ok,true,JSON.stringify(result.errors));
});
