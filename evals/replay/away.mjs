// Fixed reference-only AwayBuildRuntime reducer binding, not product authority.
import {isDeepStrictEqual} from 'node:util';
import {awayStep} from '../../minds/away/index.js';
import {durableCoreMemory} from '../../minds/memory/index.js';
export function awayOutput(body,out) {
  return {actions:out.actions,memory:{body,state:out.memory,
    control:{discard:out.discard,dropText:out.dropText}}};
}
export function referenceAwayStep(event,memory) {
  const {input,checkpoint}=event.payload??{};
  if(event.kind!=='away.input' || input?.body!==memory.body ||
    checkpoint?.core?.body!==memory.body || memory.state?.core?.body!==memory.body)
    throw Error('foreign away input');
  // connect has intermediate reductions before save; ordinary calls reload the
  // actual privacy-projected durable checkpoint. Accept only these two paths,
  // never an arbitrary per-step state reset that could conceal a missing input.
  const durable={...memory.state,core:durableCoreMemory(memory.state.core)};
  if(!isDeepStrictEqual(checkpoint,memory.state)&&!isDeepStrictEqual(checkpoint,durable))
    throw Error('away checkpoint discontinuity');
  return awayOutput(memory.body,awayStep(input,checkpoint));
}
