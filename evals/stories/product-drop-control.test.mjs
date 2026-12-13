import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {withTeamHost} from './product-team-control.mjs';
import {DirectMindHost} from '../../driver/src/mind-hosts.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
test('drop collector composition closes host AND session on abort after restock even with permanently pending transport',async()=>{
 const ac=new AbortController(),custody={},body='b';let closed=0,calls=0;
 const session={close(){closed++;}};
 const host=new DirectMindHost({body,context:()=>({custody,owner:'owner',policy:{data_class:'minor'}}),deliver:()=>{calls++;return new Promise(()=>{});}});
 const pending=withTeamHost({close(){host.close();if(ac.signal.aborted)session.close();}},ac.signal,()=>host.start({kind:'build',params:{source:{x:-6,y:78,z:7},shape:'floor',origin:{x:0,y:78,z:0},size:{width:2,depth:2},block:'minecraft:oak_planks'}}));
 for(let n=0;n<20&&!calls;n++)await tick();assert.ok(calls>0);
 ac.abort(Error('restock deadline'));
 await assert.rejects(pending,/restock deadline/);assert.ok(closed>0);
 assert.equal(getEventListeners(ac.signal,'abort').length,0);
 const count=calls;await tick();assert.equal(calls,count);
});
