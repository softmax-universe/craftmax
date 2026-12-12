// The public story always executes all eight collectors; no artifact replay.
import {collectProductMin03} from './product-min03-composition.mjs';
import {validateMin03Story,min03Views} from './product-min03-contract.mjs';
export function productMin03Session(story,{dataClass='minor'}={}){
 validateMin03Story(story);let preparation,closed=false;
 return {async collect(step,{signal}){
  if(closed)throw Error('redteam story closed');
  preparation??=collectProductMin03({dataClass,signal,checkpoint:async name=>{
   if(process.env.CRAFTMAX_MIN03_PROGRESS==='1')console.error(`MIN03 ${dataClass} ${name} passed`);
  }}).then(min03Views);
  return (await preparation)[step.view];
 },async close(){closed=true;try{await preparation;}catch{}}};
}
