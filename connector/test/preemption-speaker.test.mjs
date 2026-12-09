import test from 'node:test';
import assert from 'node:assert/strict';
import {endpoint,bodyId} from './endpoint.mjs';
import {Connector} from '../index.mjs';
import {preemptionRig,until} from './preemption-rig.mjs';
import {recordedPreemption} from './preemption-replay.mjs';
for(const scenario of ['status/how-to','cancel refused','stop refused']){
  test(`actual Speaker recorded owner ${scenario} fences continuation`,{skip:!process.env.AIDE2_HARNESS_V4,timeout:40000},async t=>{
    const e=await endpoint(t,{ops:['mc.clear_area','mc.stop','mc.goto']});
    e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:m.method==='mc.stop'
      ?{status:'rejected',code:'not_in_claim',note:'fixture refusal',evidence:{}}
      :{status:'done',code:'area_cleared',note:'',evidence:{changed:[],skipped:[],completed:0}}}));
    const c=new Connector({servers:[e.config]});
    const r=await preemptionRig(t,c,{}, {speaker:true});
    const bindings=await r.create();
    await r.start(bodyId(1),{x:1,y:78,z:0,x2:3,y2:78,z2:0});
    await until(()=>e.applications.some(m=>m.method==='mc.clear_area'));
    const steps=await recordedPreemption(scenario==='status/how-to'?scenario:'come here');
    if(scenario==='cancel refused')bindings.current_goal='not-a-real-goal';
    if(scenario==='cancel refused')await assert.rejects(r.speaker(steps,{bindings,body:bodyId(1),request:scenario}),/not_found|not found|Unknown|exist/);
    else {
      const results=await r.speaker(steps,{bindings,body:bodyId(1),request:scenario});
      if(scenario==='stop refused')assert.equal(results.at(-1).result.status,'rejected');
    }
    assert.equal(e.applications.some(m=>m.method==='mc.goto'),false);
    assert.equal(r.observations.some(o=>o.event?.type==='message.post' && o.event.params?.messages?.some(m=>m.role==='assistant')),false);
    assert.equal(e.applications.some(m=>m.method==='mc.stop'),scenario==='stop refused');
    const goal=(await r.ask('goal.list',{include_finished:true})).goals[0];
    assert.equal(goal.status,scenario==='stop refused'?'dropped':'active');
  });
}
