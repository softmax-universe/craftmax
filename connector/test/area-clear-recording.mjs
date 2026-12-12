// Authored synthetic reply replay; proves grounding/dispatch, not model accuracy.
import {registration} from '../capability-catalog.mjs';
import {playProfileGuide} from '../play-profile.mjs';
export const clearExample={body:'h_00000001',min:{x:0,y:78,z:0},max:{x:19,y:87,z:19},floor:77,blocks:['minecraft:dirt']};
export function clearRequest(){
  const catalog=registration({routes:new Map([[clearExample.body,{capabilities:{ops:['mc.clear_area','mc.stop','mc.query','mc.goto']}}]])});
  const tool=catalog.actuators.find(a=>a.name==='mc_clear');
  return {purpose:'whole-area-clear-regression',schema:{type:'object',additionalProperties:false,
    required:['actuator','args'],properties:{actuator:{const:'mc_clear'},args:tool.args}},
    // Preserve the historical recording prompt; current profile guidance is
    // exercised separately by play-profile/AIDE2 tests, not recording refresh.
    prompt:JSON.stringify({guide:catalog.guide.replace(`${playProfileGuide}\n\n`, ''),tool,body:clearExample.body,
      owner_chat:'Clear all dirt in the inclusive 20 by 10 by 20 region from (0,78,0) to (19,87,19). Keep floor y=77 and every other block type. Start one job, not hundreds of little boxes.'})};
}
