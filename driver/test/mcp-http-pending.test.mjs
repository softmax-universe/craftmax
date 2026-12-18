import test from 'node:test';
import assert from 'node:assert/strict';
import {McpHttpFence} from '../src/mcp-http-fence.mjs';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
for(const mode of ['cancel','abort','body replacement','generation replacement']) {
  test(`HTTP barrier preserves pending ${mode} fencing`,async()=>{
    const stop=deferred(),running=deferred(),calls=[];let physical=1;
    const session={mcpFence(){const captured=physical;return {
      current:()=>captured===physical,
      async act(op,args,deadline,admit){assert.ok(admit());calls.push('act');return running.promise;},
      async stop(){calls.push('stop');return stop.promise;}
    };}};
    const fence=new McpHttpFence(session);
    const action=(holder,id,controller=new AbortController())=>fence.action(holder,{op:'mc.dig',body:'h_unit',args:{},input:{},request:{params:{}},extra:{requestId:id,signal:controller.signal}});
    const old=action(fence.select(1),1);await new Promise(r=>setImmediate(r));
    const holder=fence.select(2),controller=new AbortController();
    const next=action(holder,2,controller);
    // Attach rejection handlers while the Stop barrier remains unresolved.
    const oldRejected=assert.rejects(old,/operation_outcome_unknown/);
    const nextRejected=assert.rejects(next,/operation_outcome_unknown/);
    await new Promise(r=>setImmediate(r));
    assert.equal(holder.active.size,1);
    if(mode==='cancel')await fence.cancelRequest(holder,2);
    if(mode==='abort')controller.abort();
    if(mode==='body replacement')physical++;
    if(mode==='generation replacement')fence.select(3);
    stop.resolve({body:'h_unit'});running.resolve({status:'done'});
    await Promise.all([oldRejected,nextRejected]);
    assert.deepEqual(calls,['act','stop']);
    await fence.close();
  });
}
