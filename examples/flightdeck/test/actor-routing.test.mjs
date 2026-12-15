// Offline Concierge + schema contract; not live-model routing evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import {conciergeReflex,reflexPlanner} from '../concierge-handoff.mjs';
import {decisionSchema} from '../actor/schema.mjs';
for (const text of ['follow me','Follow me.']) test(text+' reflex assigns continuous Actor',async()=>{
  const reflex=conciergeReflex(text,{route_slow:{mode:'start'}});
  let calls=0;
  const decide=reflexPlanner(reflex,()=>{calls++;});
  const decision=await decide({correlation_id:'turn',payload:{purpose:'native-minecraft-plan'}});
  assert.equal(decision.payload.reply.action.skill,'follow_owner');
  assert.deepEqual(JSON.parse(decision.payload.reply.action.args_json),{dist:3});
  assert.equal(calls,0);
  assert.ok(decisionSchema(['mc.follow']).properties.action.anyOf[1].properties.skill.enum.includes('follow_owner'));
});
for (const text of ['pip clear 50 x 50 area, make a flat spot','clear a 20x20 area']) test(text+' keeps grounded planning in Slow',()=>{
  assert.equal(conciergeReflex(text,{route_slow:{mode:'start'}}),undefined);
});
