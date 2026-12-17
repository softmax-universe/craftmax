import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceObservation} from '../observation.mjs';
const world='00000000-0000-0000-0000-000000000001';
test('world and version come only from current authenticated transport and observed helper state',()=>{
  const route={server:'paper',generation:1};
  const transport={ready:true,generation:1,hello:{extensions:['world_identity_v1'],version:'0.1',session:'nonce',server:'Paper'}};
  const connector={servers:new Map([['paper',transport]])};
  const state={data:{world_id:world}};
  assert.deepEqual(workspaceObservation(connector,route,state),{world,version:'0.1',session:'nonce',server:'Paper'});
  assert.equal(workspaceObservation(connector,route,{data:{world:'home'}}),null);
  transport.ready=false;assert.equal(workspaceObservation(connector,route,state),null);
  transport.ready=true;transport.generation=2;assert.equal(workspaceObservation(connector,route,state),null);
  transport.generation=1;transport.hello={version:'0.1'};assert.equal(workspaceObservation(connector,route,state),null);
});
