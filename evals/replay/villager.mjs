// Fixed reference-story binding. No tape-selected policy, limits, module or model.
import {createVillagerMind} from '../../minds/villager/mind.js';
import {policy} from '../villager/mind-fixture.mjs';
import {reviewedPackPolicy} from '../../minds/reply-filter/reviewed-pack.js';
const mind = createVillagerMind(policy);
const productMind = createVillagerMind(reviewedPackPolicy());
export function villagerStep(event, memory) {
  return advance(mind,event,memory);
}
export function productVillagerStep(event, memory) {
  return advance(productMind,event,memory);
}
function advance(reducer,event,memory) {
  const input = event.payload;
  if (event.kind !== 'villager.input' || !input ||
      (input.kind === 'villager.clicked' && input.payload?.body !== memory.body) ||
      memory.state.pending.some(p => p.body !== memory.body)) throw Error('foreign villager input');
  const out = reducer.step(input, memory.state);
  return {actions:out.actions,memory:{body:memory.body,state:out.memory}};
}
