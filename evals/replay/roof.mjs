// Fixed paired roof binding: two actual private hosts, never arbitrary resets.
import {isDeepStrictEqual} from 'node:util';
import {roofInitialMemory,roofPlan,roofTransition} from '../../driver/src/roof-transition.mjs';
export const roofPairMemory=()=>({body:'roof-pair',run:0,state:null});
export function roofPairStep(event,before){
 if(event.body!==before.body)throw Error('roof pair body mismatch');
 const memory=structuredClone(before);
 if(event.kind==='roof.open'){
  const mode=['required','optional'][memory.run];
  if(!mode||event.payload.mode!==mode||typeof event.payload.body!=='string'||!event.payload.body)throw Error('roof pair order changed');
  if(memory.state&&(!memory.state.closed||memory.state.pending||memory.state.index!==roofPlan(memory.state.mode).length))throw Error('roof pair previous host incomplete');
  memory.state=roofInitialMemory(event.payload.body,mode);memory.run++;
  return {memory,actions:[]};
 }
 if(event.kind!=='roof.input'||!memory.state)throw Error('roof pair input without host');
 const out=roofTransition(event.payload,memory.state);memory.state=out.memory;
 return {memory,actions:out.actions};
}
export function assertRoofOutput(recorded,actual){
 if(!isDeepStrictEqual(recorded.actions,actual.actions)||!isDeepStrictEqual(recorded.memory.state,actual.memory))throw Error('roof capture binding mismatch');
}
