// @ts-check
// The actual host initialization is an explicit transition, not a replay-supplied
// checkpoint. Only its newly generated session ID is nondeterministic input.
import {initialMemory,step} from '../../minds/core/index.js';
export function recoverableBuildStep(event,memory) {
 if(event.body!==memory.body)throw Error('foreign recovery body');
 if(event.kind==='recovery.initialize'){
  const session=event.payload?.session;
  if(typeof session!=='string'||!/^[a-f0-9]{32}$/.test(session)||session===memory.buildSession)
   throw Error('invalid recovery initialization');
  return {actions:[],memory:{...initialMemory(event.body),buildSession:session}};
 }
 return step(event,memory);
}
