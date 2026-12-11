import test from 'node:test';
import assert from 'node:assert/strict';
import {createHudSync} from '../../examples/aide-command-deck/hud.mjs';
import {setImmediate} from 'node:timers/promises';
import {checkDeck,checkGaze,checkOwnerReceipt,checkSequence,checkHeard,checkFill,distance} from '../../demo/verify-live-loop-checks.mjs';

const options={body:'pip',owner:'owner',online:false};
const view=()=>({status:{connected:true,play_profile:'creative-sandbox'},errors:[],
  state:{body:'pip',seq:1,data:{owner:{player:'owner',online:false}}}});
const target={x:0,y:79,z:22,block:'minecraft:stone'};
const gazeOptions={target,notBefore:100,now:200};
const snapshot=()=>({version:1,captured_at:150,pos:{x:.5,y:78,z:.5},look:{x:0,y:0,z:1},yaw:0,pitch:0,
  looking_at:{...target,distance:21.5}});
const ownerReceipt=()=>({source:'adapter',result:{status:'done',code:'queried',evidence:{what:'owner',owner_snapshot:snapshot()}}});
const cells=[{x:8,y:78,z:0},{x:9,y:78,z:0}];
const fillOptions={cells,block:'minecraft:dirt'};
const fill=()=>({source:'adapter',result:{status:'done',code:'area_filled',evidence:{completed:2,skipped:[],
  changed:cells.map(pos=>({pos,from:'minecraft:air',to:'minecraft:dirt'}))}}});

test('offline Deck state rejects disconnect, errors, wrong identity/profile and stale ticks',()=>{
  assert.equal(checkDeck(view(),options),1);
  assert.throws(()=>checkDeck(view(),{...options,previous:1}),/stale/);
  for(const mutate of [v=>v.status.connected=false,v=>v.status.play_profile='survival',v=>delete v.errors,
    v=>v.errors.push('HUD sync failed'),v=>v.state.data.owner.online=true,v=>v.state.body='other',
    v=>v.state.data.owner.player='other',v=>v.state.seq=NaN]) {
    const bad=view();mutate(bad);assert.throws(()=>checkDeck(bad,options));
  }
});
test('online reconnect requires fresh state and exact owner',()=>{
  const v=view();v.state.data.owner.online=true;v.state.seq=3;
  assert.equal(checkDeck(v,{...options,online:true,previous:2}),3);
  assert.throws(()=>checkDeck(v,options));
  for(const seq of [undefined,NaN,1.5,0,-1])assert.throws(()=>checkSequence({seq},0));
});
test('long-range gaze rejects original six-block skew, stale/wrong targets and invalid geometry',()=>{
  checkGaze(snapshot(),gazeOptions);
  for(const mutate of [s=>s.looking_at=null,s=>s.looking_at.distance=6,s=>s.looking_at.distance=31,
    s=>s.looking_at.x=1,s=>s.looking_at.block='minecraft:air',s=>s.captured_at=99,
    s=>s.captured_at=1201,s=>s.pos.z=21,s=>s.look.x=NaN,s=>s.yaw=NaN,s=>s.version=2,
    s=>s.look={x:0,y:0,z:0},s=>s.look.z=2,s=>s.look.z=-1,
    s=>s.look={x:1,y:0,z:0},s=>s.looking_at.distance=18]) {
    const bad=snapshot();mutate(bad);assert.throws(()=>checkGaze(bad,gazeOptions));
  }
});
test('query must be a real successful adapter owner receipt',()=>{
  checkOwnerReceipt(ownerReceipt(),gazeOptions);
  for(const mutate of [r=>r.source='cache',r=>r.result.status='failed',r=>r.result.code='out_of_reach',r=>r.result.evidence.what='body']) {
    const bad=ownerReceipt();mutate(bad);assert.throws(()=>checkOwnerReceipt(bad,gazeOptions));
  }
});
test('distant chat binds raw body, owner, exact text, class and measured distance',()=>{
  const heard=()=>({method:'mc.heard',params:{body:'pip',seq:2,data:{player:'owner',text:'Pip test',data_class:'adult',owner_pos:{x:0,y:78,z:0}}}});
  const o={...options,text:'Pip test',helperPos:{x:-24,y:79,z:0},previous:1};
  checkHeard(heard(),o);
  for(const mutate of [m=>m.method='chat',m=>m.params.body='other',m=>m.params.seq=1,
    m=>m.params.data.player='other',m=>m.params.data.text='wrong',m=>m.params.data.data_class='child',
    m=>m.params.data.owner_pos.x=-23]) {
    const bad=heard();mutate(bad);assert.throws(()=>checkHeard(bad,o));
  }
});
test('fill requires exact adapter changes and rejects reach failure, skips, duplicates and wrong blocks',()=>{
  checkFill(fill(),fillOptions);
  for(const mutate of [r=>r.source='synthetic',r=>r.result.status='failed',r=>r.result.code='out_of_reach',
    r=>r.result.evidence.completed=1,r=>r.result.evidence.skipped.push({}),r=>r.result.evidence.changed.pop(),
    r=>r.result.evidence.changed[1].pos=cells[0],r=>r.result.evidence.changed[0].from='minecraft:stone',
    r=>r.result.evidence.changed[0].to='minecraft:air']) {
    const bad=fill();mutate(bad);assert.throws(()=>checkFill(bad,fillOptions));
  }
});
test('verifier unique HUD partials cause three acknowledged syncs rather than deduplicated listening labels',async()=>{
  const sent=[],updates=[];
  const hud=createHudSync({body:'h_pip',send:async command=>sent.push(command),onUpdate:u=>updates.push(u),
    onError:error=>assert.fail(error)});
  try {
    for(let i=0;i<3;i++) {
      const marker=`verify-on-100-${i}`;
      hud.voiceHud({state:'partial',text:marker,turn:marker});
      await setImmediate();
      assert.equal(sent.length,i+1);
      assert(updates[i].text.includes(marker));
      assert(sent[i].includes(marker));
    }
  } finally {await hud.close();}
});

test('distance rejects absent/non-finite geometry',()=>{
  assert.equal(distance({x:0,y:0,z:0},{x:3,y:4,z:0}),5);
  assert.throws(()=>distance(null,cells[0]));assert.throws(()=>distance({x:Infinity,y:0,z:0},cells[0]));
});
