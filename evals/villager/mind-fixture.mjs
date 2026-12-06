import {fileURLToPath} from 'node:url';
import {validatePack} from '../../minds/villager/validate-pack.mjs';
import {preparePolicy} from '../../minds/villager/policy.js';
import {createVillagerMind} from '../../minds/villager/mind.js';
export const pack=validatePack(fileURLToPath(new URL('../../packs/demo-town/',import.meta.url)));
export const policy=preparePolicy(pack,{minor:80,adult:160}); // Fixture limits only.
export const body='h_00000000-0000-0000-0000-000000000001';
export const player='p_00000000-0000-0000-0000-000000000001';
export function click(c,{seq=1,now=0,click=`click-${seq}`,who=player}={}) {
  return {kind:'villager.clicked',seq,now,payload:{villager:c.villager,quest_state:c.quest_state,
    data_class:c.data_class,body,player:who,click}};
}
export function request(c) {
  const mind=createVillagerMind(policy);
  return mind.step(click(c),mind.initialMemory('recorded-fixture')).actions[0];
}
