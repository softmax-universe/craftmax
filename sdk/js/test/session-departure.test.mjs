import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AgentSession} from '../src/index.mjs';

const appeared=body=>({method:'body.appeared',params:{body,data:{kind:'allay'}}});
const state=(body,data)=>({method:'mc.state',params:{body,data}});
const departed=body=>({method:'body.departed',params:{body,data:{server:'peer'}}});
// observe() is local: any connector call beyond close() would throw.
const session=capacity=>new AgentSession(/** @type {any} */ ({close(){}}),capacity);

test('a departed body leaves the roster until it appears again with fresh state',async()=>{
  const s=session();
  s.observe(appeared('h_one'));s.observe(appeared('h_two'));
  s.observe(state('h_one',{task:'one'}));s.observe(state('h_two',{task:'two'}));
  assert.throws(()=>s.body(),/body is required/);

  s.observe(departed('h_one'));
  assert.deepEqual([...s.helpers.values()],[{body:'h_two',kind:'allay',state:{task:'two'}}]);
  assert.equal(s.body(),'h_two');
  assert.equal(s.body('h_one'),'h_one'); // Explicit IDs still go to the adapter.
  s.observe(state('h_one',{task:'late'}));
  assert.equal(s.helpers.has('h_one'),false);

  s.observe(departed('h_two'));
  assert.equal(s.helpers.size,0);
  assert.throws(()=>s.body(),/body is required/);

  s.observe(appeared('h_one'));
  assert.equal(s.helpers.get('h_one').state,null);
  s.observe(state('h_one',{task:'fresh'}));
  assert.deepEqual(s.helpers.get('h_one').state,{task:'fresh'});

  const {events,cursor,truncated}=await s.events();
  assert.deepEqual(events.filter(e=>e.method==='body.departed').map(e=>[e.cursor,e.params.body]),[[5,'h_one'],[7,'h_two']]);
  assert.equal(cursor,9);assert.equal(truncated,false);
});

test('a departure advances the cursor and truncates the bounded history like any event',async()=>{
  const s=session(2);
  s.observe(appeared('h_one'));s.observe(state('h_one',{}));s.observe(departed('h_one'));
  const {events,cursor,truncated}=await s.events();
  assert.deepEqual(events.map(e=>e.method),['mc.state','body.departed']);
  assert.equal(cursor,3);assert.equal(truncated,true);
});
