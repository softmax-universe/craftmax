import test from 'node:test';
import assert from 'node:assert/strict';
import {registration} from '../capability-catalog.mjs';

test('main grounding and PR live learning/Factory coexist without weakening grounding admission',()=>{
  const connector={routes:new Map(),canGround:(body,owner)=>body==='h_1'&&owner==='p_1'};
  const options={liveSkills:true,factoryTickets:true,grounding:{body:'h_1',owner:'p_1'}};
  const names=opts=>registration(connector,undefined,opts).actuators.map(a=>a.name);
  const admitted=names(options);
  for(const name of ['mc_grounding','mc_learn_route','mc_learn_composition','factory_ticket'])assert(admitted.includes(name),name);
  assert.equal(new Set(admitted).size,admitted.length);
  const refused=names({...options,grounding:{body:'h_1',owner:'p_2'}});
  assert(!refused.includes('mc_grounding'));
  for(const name of ['mc_learn_route','mc_learn_composition','factory_ticket'])assert(refused.includes(name),name);
});
