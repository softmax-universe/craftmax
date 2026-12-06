import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MeshRoutes } from '../src/mesh.mjs';
const event=(method,body='h_one')=>({method,params:{body,data:{server:'unused'}}});
test('mesh routes late departure only removes its own server; no implicit replay',async()=>{
  const r=new MeshRoutes(),calls=[];
  assert.throws(()=>r.server('h_one'),/no current route/);
  r.observe('a',event('body.appeared'));assert.equal(r.server('h_one'),'a');
  r.observe('b',event('body.arrived'));r.observe('a',event('body.departed'));
  assert.equal(r.server('h_one'),'b');
  const connections=new Map([['b',{act:async(...args)=>{calls.push(args);return {code:'crossing'};}}]]);
  assert.deepEqual(await r.act(connections,'mc.goto','h_one',{x:1}),{code:'crossing'});
  assert.equal(calls.length,1,'a terminal crossing is never automatically replayed');
  r.observe('b',event('body.gone'));assert.throws(()=>r.server('h_one'));
  assert.equal(calls.length,1);
});
test('mesh routing keeps other helpers and never routes from state data',()=>{
  const r=new MeshRoutes();r.observe('a',event('body.appeared'));r.observe('b',event('body.appeared','h_two'));
  r.observe('b',event('mc.state'));r.observe('a',event('body.departed'));
  assert.throws(()=>r.server('h_one'));assert.equal(r.server('h_two'),'b');
  r.observe('c',event('body.arrived'));assert.throws(()=>r.act(new Map(),'mc.stop','h_one'),/no live connection/);
});
