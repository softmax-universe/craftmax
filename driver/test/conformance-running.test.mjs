import test from 'node:test';
import assert from 'node:assert/strict';
import {Connector} from '../test-support/fixture-client.mjs';
import {query,running} from '../conformance/blocks-fixture.mjs';

const frame=(body,task)=>({method:'mc.state',params:{body,data:{task,inventory:[]}}});
function fixture(frames) {
  const c=new Connector({url:'ws://unused',token:'unused'});
  c.act=async(op,body,args)=>{
    assert.equal(op,'mc.query');
    c.inbox.push(...frames);
    return {result:{status:'done',code:'queried',evidence:{what:args.what}}};
  };
  return {c,body:'h_test'};
}

test('running waits past an idle state arriving while the query is pending',async()=>{
  const f=fixture([frame('h_test',null),frame('h_test','area-stop')]);
  await running(f,'area-stop');
});

test('running ignores another body and a different task',async()=>{
  const f=fixture([frame('h_other','area-stop'),frame('h_test','previous'),frame('h_test','area-stop')]);
  await running(f,'area-stop');
});

test('running still refuses a connection that never witnesses the requested task',async()=>{
  const f=fixture([frame('h_test',null)]);
  f.c.closed={code:1000};
  await assert.rejects(running(f,'area-stop'),/closed/);
});

test('query without a predicate retains its first-state behavior',async()=>{
  const f=fixture([frame('h_test',null),frame('h_test','later')]);
  const observation=await query(f,'inventory');
  assert.equal(observation.state.task,null);
});
