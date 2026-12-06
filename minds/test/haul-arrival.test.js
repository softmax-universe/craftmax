import test from 'node:test';
import assert from 'node:assert/strict';
import {initialMemory,step} from '../core/index.js';
for(const [name,offset,allowed] of [
 ['diagonal floored arrival intersects sphere',[-1,0,-1],true],
 ['included lower-face tangency',[1,0,0],true],
 ['excluded upper-face tangency',[-2,0,0],false],
 ['far cell',[2,0,0],false]
])test(`haul arrival: ${name}`,()=>{
 const body='h_haul';let out=step({kind:'job.start',body,payload:{id:'arrival',kind:'haul',params:{from:{x:0,y:78,z:0},to:{x:4,y:78,z:0}}}},initialMemory(body));
 out=step({kind:'mc.result',body,correlation_id:out.actions[0].correlation_id,payload:{status:'done',code:'queried',evidence:{what:'inventory',inventory:[]}}},out.memory);
 const a=out.actions[0];assert.equal(a.kind,'mc.goto');
 const pos={x:a.payload.x+offset[0],y:a.payload.y+offset[1],z:a.payload.z+offset[2]};
 out=step({kind:'mc.result',body,correlation_id:a.correlation_id,payload:{status:'done',code:'arrived',evidence:{pos}}},out.memory);
 assert.equal(out.actions.some(a=>a.kind==='mc.view_container'),allowed);
 assert.equal(out.actions.some(a=>a.kind==='mc.stop'),!allowed);
});
