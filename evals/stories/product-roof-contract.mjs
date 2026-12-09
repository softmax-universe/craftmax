import assert from 'node:assert/strict';
export const ROOF_LAUNCH_GATE=Object.freeze({blocks:200,addedRttMs:150,required:120,optional:150});
export function assertRoofLaunchGate({mode,placed,wallMs,addedRttMs}) {
 assert(['required','optional'].includes(mode),'roof mode');
 assert.equal(placed,ROOF_LAUNCH_GATE.blocks,'roof cells');
 assert.equal(addedRttMs,150,'roof added RTT');
 assert(Number.isFinite(wallMs)&&wallMs>0,'roof wall time');
 const rate=placed*60000/wallMs;
 assert(rate>=ROOF_LAUNCH_GATE[mode],`${mode} roof ${rate} blocks/min below ${ROOF_LAUNCH_GATE[mode]}`);
 return rate;
}
export function productRoofExpectations(id){
 assert.equal(id,'US-OWN-05');
 return {wire:{product:true,modes:2,placed:400,addedRttMs:150,requiredGate:true,optionalGate:true,shown:2,violations:0},
  owner:{exactCells:400,sourceEmpty:true,inventoryEmpty:true,displays:2},
  server:{exactCells:400,sourceEmpty:true,inventoryEmpty:true,noDrops:true,identicalWorld:true}};
}
export function validateProductRoofStory(s){
 const expected=productRoofExpectations(s.id);
 assert.equal(s.needs,'paper');assert(Number.isInteger(s.timeoutMs)&&s.timeoutMs>0&&s.timeoutMs<=360000);
 assert.equal(s.steps?.length,3,'roof requires three views');
 for(const [i,view] of ['wire','owner','server'].entries())assert.deepEqual(s.steps[i],{view,expect:expected[view]},'exact ordered roof expectations');
 return s;
}
