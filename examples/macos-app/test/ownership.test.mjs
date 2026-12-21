import test from 'node:test';
import assert from 'node:assert/strict';
import {launchPlan,shutdownPlan} from '../ownership.mjs';

const wanted={persistent:true,owner:'p_19c2b04d',world:'home',demo:false};

test('unknown or incompatible listeners are left alone; never killed',()=>{
  for(const classification of ['unknown','incompatible']) {
    const plan=launchPlan({wanted,components:{
      adapter:{classification,pid:11},runtime:{classification,pid:12},
      deck:{classification,pid:13},minecraft:{classification,pid:14},
    }});
    assert.equal(plan.ok,false);
    assert.equal(plan.kill.length,0);
    assert.ok(plan.launch.every(step=>step.action!=='kill'));
  }
});

test('matching sessions reconnect instead of spawning a second adapter or deck',()=>{
  const plan=launchPlan({wanted,components:{
    adapter:{classification:'match',pid:21},runtime:{classification:'match',pid:22},
    deck:{classification:'match',pid:23},minecraft:{classification:'match',pid:24},
    ptt:{classification:'match',pid:25},
  }});
  assert.equal(plan.ok,true);
  assert.deepEqual(plan.launch.map(step=>step.action),['reconnect','reconnect','reconnect','reconnect']);
  assert.equal(plan.kill.length,0);
  assert.equal(plan.ptt,'leave');
});

test('absent components launch via supported paths; missing Minecraft uses the installed launcher',()=>{
  const plan=launchPlan({wanted,components:{
    adapter:{classification:'absent'},runtime:{classification:'absent'},
    deck:{classification:'absent'},minecraft:{classification:'absent'},
    ptt:{classification:'absent'},
  }});
  assert.equal(plan.ok,true);
  assert.deepEqual(plan.launch.map(step=>`${step.component}:${step.via}`),[
    'adapter:supported-runtime','runtime:supported-runtime',
    'deck:flightdeck-run','minecraft:installed-launcher',
  ]);
  assert.equal(plan.ptt,'leave');
});

test('persistent worlds refuse disposable-demo launch semantics',()=>{
  const plan=launchPlan({wanted:{...wanted,demo:true},components:{
    adapter:{classification:'absent'},runtime:{classification:'absent'},
    deck:{classification:'absent'},minecraft:{classification:'absent'},
  }});
  assert.equal(plan.ok,false);
  assert.equal(plan.code,'refuse_disposable_demo');
  assert.equal(plan.launch.length,0);
});

test('shutdown stops only app-owned matching identities and never unknown PIDs or worlds',()=>{
  const plan=shutdownPlan({
    owned:[{id:'deck',pid:31,identityMatch:true},{id:'runtime',pid:32,identityMatch:true}],
    external:[{id:'adapter',pid:41},{id:'minecraft',pid:42},{id:'unknown',pid:99}],
  });
  assert.deepEqual(plan.stop.map(s=>s.id),['deck','runtime']);
  assert.equal(plan.stop.every(s=>s.save==='owned-services'),true);
  assert.equal(plan.kill.length,0);
  assert.equal(plan.resetWorld,false);
});
