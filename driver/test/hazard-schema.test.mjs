import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateMessage} from '../src/schema.mjs';
const args={seal_liquid:{liquid:'minecraft:lava',radius:4,block:'minecraft:cobblestone'},escape_liquid:{},dig_down:{dist:3},to_surface:{strategy:'stair'},flee:{dist:8,from:{x:0,y:78,z:0}}};
for(const [name,a] of Object.entries(args)) test(`hazard schema ${name}: bounded arguments and no extra authority`,()=>{
 const message={jsonrpc:'2.0',id:name,method:`mc.${name}`,params:{body:'h_1',deadline_s:10,args:a}};
 assert.equal(validateMessage('to_adapter',message).ok,true);
 assert.equal(validateMessage('to_adapter',{...message,params:{...message.params,args:{...a,force:true}}}).ok,false);
});

test('hazard schemas reject unsafe bounds and unknown strategies/liquids',()=>{
 for(const [name,args] of [['seal_liquid',{liquid:'acid',radius:2,block:'minecraft:dirt'}],['seal_liquid',{liquid:'minecraft:lava',radius:5,block:'minecraft:dirt'}],['dig_down',{dist:0}],['dig_down',{dist:17}],['flee',{dist:33}],['to_surface',{strategy:'pillar'}]]) {
  const message={jsonrpc:'2.0',id:'bad',method:`mc.${name}`,params:{body:'h_1',deadline_s:10,args}};
  assert.equal(validateMessage('to_adapter',message).ok,false,`${name} ${JSON.stringify(args)}`);
 }
});
