// Host-side draft tool dispatch. Tool choice comes from the model, not prompt
// matching. Trusted provider/policy/caps are never accepted from tool arguments.
import {compileDesign} from '../design/index.js';
import {textTo3D,DESIGN_TOOLS} from './index.js';
export {DESIGN_TOOLS};
export async function runDesignTool(name,args,context) {
  if(!args||typeof args!=='object'||Array.isArray(args))throw new TypeError('invalid design arguments');
  const allowed=name==='design_dsl'?['program']:name==='text_to_3d'?['prompt','size','hollow']:null;
  if(!allowed||Object.keys(args).some(k=>!allowed.includes(k)))throw new TypeError('unknown design tool/argument');
  if(name==='design_dsl')return {artifact:compileDesign(args.program),draft:true};
  return textTo3D({...context,prompt:args.prompt,size:args.size,hollow:args.hollow});
}
