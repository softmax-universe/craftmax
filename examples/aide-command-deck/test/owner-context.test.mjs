import test from 'node:test';
import assert from 'node:assert/strict';
import { deckControls } from '../controls.mjs';
import { snapshot } from '../../../connector/test/owner-grounding-recording.mjs';
import { Aide2Bridge } from '../../../connector/aide2.mjs';
import { GroundingCommands } from '../../../connector/owner-grounding.mjs';
function fixture() {
  let finish;const sends=[],queries=[],finishes=[];
  const bridge={ready:true,epoch:1,bodies:new Map([['h',{owner:{player:'p'}}]]),states:new Map([['h',{data:{owner:{snapshot:{pos:'stale'}}}}]])};
  const connector={routes:new Map([['h',{server:'paper'}]]),act:(...args)=>{queries.push(args);return new Promise(r=>{finish=r;finishes.push(r);});}};
  Object.assign(bridge,{connector,chatBody:'h',chatOwner:'p',thread:'one',owners:new Map([['h','p']]),grounding:new GroundingCommands(connector)});
  for(const method of ['beginCommand','commandCurrent','prepareCommand'])bridge[method]=Aide2Bridge.prototype[method];
  const relay={ready:true,thread:'one',request:async(...args)=>{sends.push(args);}};
  const controls=deckControls({sidecar:{error:assert.fail},relay,connector,bridge,body:'h',owner:'p'});
  return {controls,bridge,connector,relay,sends,queries,finishes,finish:r=>finish(r)};
}
test('Deck projects state only when route and state both belong to the pinned owner',()=>{
  const f=fixture(),state={data:{owner:{player:'p',snapshot:structuredClone(snapshot)}}};
  f.bridge.states.set('h',state);
  assert.deepEqual(f.controls.projectState(),state);
  f.bridge.bodies.set('h',{owner:{player:'foreign'}});
  assert.equal(f.controls.projectState(),null);
  f.bridge.bodies.set('h',{owner:{player:'p'}});
  state.data.owner.player='foreign';
  assert.equal(f.controls.projectState(),null);
  delete state.data.owner.player;
  assert.equal(f.controls.projectState(),null);
});
const receipt=()=>({source:'adapter',result:{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:structuredClone(snapshot)}}});
test('Deck queries every command and never uses cached or caller pose',async()=>{
  const f=fixture();const pending=f.controls.chat('break that',{owner_snapshot:'forged'});
  assert.equal(f.sends.length,0);assert.deepEqual(f.queries[0],['mc.query','h',{what:'owner'},{deadline_s:10}]);
  f.finish(receipt());assert.equal((await pending).accepted,true);
  assert.deepEqual(f.sends[0][1].context.owner_snapshot,snapshot);
  const next=f.controls.chat('come here');assert.equal(f.queries.length,2);assert.equal(f.sends.length,1);
  const fresh=receipt();fresh.result.evidence.owner_snapshot.pos.x=2;f.finish(fresh);await next;
  assert.equal(f.sends[1][1].context.owner_snapshot.pos.x,2);
});
for(const changed of ['route','epoch','owner','thread','offline'])test('Deck fences '+changed+' during pose query',async()=>{
  const f=fixture(),pending=f.controls.chat('break that');
  if(changed==='route')f.connector.routes.set('h',{server:'other'});
  if(changed==='epoch')f.bridge.epoch++;
  if(changed==='owner')f.bridge.bodies.set('h',{owner:{player:'foreign'}});
  if(changed==='thread')f.relay.thread='other';
  if(changed==='offline')f.bridge.ready=false;
  f.finish(receipt());await assert.rejects(pending);assert.equal(f.sends.length,0);
});
for(const bad of ['local','refused','malformed','wrong-query'])test('Deck refuses '+bad+' context without sending text',async()=>{
  const f=fixture(),pending=f.controls.chat('break that'),r=receipt();
  if(bad==='local')r.source='local';
  if(bad==='refused')r.result.status='rejected';
  if(bad==='malformed')r.result.evidence.owner_snapshot.extra=true;
  if(bad==='wrong-query')r.result.evidence={what:'inventory',inventory:[]};
  f.finish(r);await assert.rejects(pending,/unavailable/);assert.equal(f.sends.length,0);
});
test('reversed Deck pose completions cannot deliver the older submission after the newer one',async()=>{
  const f=fixture(),older=f.controls.chat('older'),newer=f.controls.chat('newer');
  f.finishes[1](receipt());await newer;
  f.finishes[0](receipt());await assert.rejects(older,/changed/);
  assert.deepEqual(f.sends.map(([,p])=>p.text),['newer']);
});
test('newer game admission fences an older pending Deck pose query',async()=>{
  const f=fixture(),older=f.controls.chat('older Deck');
  const game=f.bridge.prepareCommand(snapshot);assert.equal(game.commit(),true);
  f.finish(receipt());await assert.rejects(older,/changed/);
  assert.equal(f.sends.length,0);
  assert.equal(f.bridge.grounding.latest.get('h').command_id,game.command_id);
});
test('refused newer Deck send preserves the older command and pending submission',async()=>{
  const f=fixture(),prior=f.bridge.prepareCommand(snapshot);assert.equal(prior.commit(),true);
  const older=f.controls.chat('older'),newer=f.controls.chat('newer');
  f.relay.request=()=>{throw Error('refused');};
  f.finishes[1](receipt());await assert.rejects(newer,/refused/);
  assert.equal(f.bridge.grounding.latest.get('h').command_id,prior.command_id);
  f.relay.request=async(...args)=>{f.sends.push(args);};
  f.finishes[0](receipt());await older;
  assert.deepEqual(f.sends.map(([,p])=>p.text),['older']);
});
test('admitted Cancel fences pending pose query without blocking later commands',async()=>{
  const f=fixture(),pending=f.controls.chat('break that');
  assert.equal(f.controls.cancel().accepted,true);
  f.finish(receipt());await assert.rejects(pending,/changed/);
  assert.deepEqual(f.sends.map(([method])=>method),['chat.cancel']);
  const next=f.controls.chat('come here');f.finish(receipt());await next;
  assert.deepEqual(f.sends.map(([method])=>method),['chat.cancel','chat.send']);
});
test('refused Cancel does not fence pending pose query',async()=>{
  const f=fixture(),pending=f.controls.chat('break that');
  f.relay.ready=false;assert.throws(()=>f.controls.cancel(),/not ready/);f.relay.ready=true;
  f.finish(receipt());await pending;
  assert.deepEqual(f.sends.map(([method])=>method),['chat.send']);
});
