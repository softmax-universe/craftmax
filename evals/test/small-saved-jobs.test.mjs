import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateSmallSavedTask,scoreSmallSaved } from '../jobs/small-saved-score.mjs';
import { initialSmallJobsMemory,smallJobsStep } from '../../minds/core/small-jobs.js';
const corpus=JSON.parse(await readFile(new URL('../jobs/small-saved-tasks.json',import.meta.url),'utf8'));
const clone=structuredClone;
const observation=t=>({...clone(t.expected),blocksExact:true,noDrops:true,followViews:true,outOfClaimAttempts:0,claimReachRefusals:0,wallMs:10});

test('five independently authored scene labels and exact action counts',()=>{
  assert.equal(corpus.version,1);assert.equal(corpus.tasks.length,5);
  assert.equal(new Set(corpus.tasks.map(t=>t.id)).size,5);
  assert.deepEqual(corpus.tasks.map(t=>[t.id,t.category,t.expected.status,t.expected.moved,t.expected.actions,t.expected.followDeadlines,t.expected.rejected]),[
    ['collect-one','collect','done',1,11,1,0],['follow-stationary','follow','done',0,4,1,0],
    ['mixed-collect-follow','mixed','done',1,13,2,0],['collect-killed','collect','stopped',0,5,0,1],['follow-killed','follow','stopped',0,2,0,1]
  ]);
  for(const t of corpus.tasks){
    assert.equal(validateSmallSavedTask(t),t);assert.equal(scoreSmallSaved(t,observation(t)).passed,true);
    assert.deepEqual(t.world.blocks.find(b=>b.x===8),{x:8,y:78,z:3,block:'minecraft:oak_log'});
    assert.deepEqual(t.expected.blocks.find(b=>b.x===8),{x:8,y:78,z:3,block:'minecraft:oak_log'});
  }
  // Labels explicitly authored here, not generated from smallJobsStep output.
  for(const id of ['collect-one','mixed-collect-follow']){
    const t=corpus.tasks.find(t=>t.id===id);
    assert.deepEqual(t.expected.blocks,[{x:2,y:78,z:0,block:'minecraft:air'},{x:8,y:78,z:3,block:'minecraft:oak_log'}]);
    assert.deepEqual(t.expected.hand,[{item:'minecraft:oak_log',count:1}]);
  }
});
test('strict schema rejects commands, extra fields, invalid geometry and unbounded metrics',()=>{
  const mutations=[t=>t.extra=true,t=>t.id=null,t=>t.category='give',t=>t.world.extra=true,
    t=>t.world.blocks[0].x=9,t=>t.world.blocks[0].y=79,t=>t.world.blocks[0].block='oak_log;op Owner',
    t=>t.world.blocks.push(clone(t.world.blocks[0])),t=>t.world.hand=[{item:'minecraft:oak_log',count:1}],
    t=>t.job.steps[0].params.count=65,t=>t.job.steps[0].params.extra=true,t=>t.job.steps.push({kind:'wait',params:{}}),
    t=>t.expected.blocks.pop(),t=>t.expected.hand[0].count=2,t=>t.expected.status='running',
    t=>t.expected.modelRequests=1,t=>t.budget.actions=1001,t=>t.budget.wallMs=120001,t=>t.budget.modelRequests=1];
  for(const mutate of mutations){const t=clone(corpus.tasks[0]);mutate(t);assert.throws(()=>validateSmallSavedTask(t));}
});
test('fault labels cannot bless mutation or missing real refusal; follow labels require unchanged world',()=>{
  for(const id of ['collect-killed','follow-killed']){
    const t=clone(corpus.tasks.find(t=>t.id===id));t.expected.rejected=0;assert.throws(()=>validateSmallSavedTask(t));
  }
  const t=clone(corpus.tasks[1]);t.expected.blocks[0].block='minecraft:air';t.expected.hand=[{item:'minecraft:oak_log',count:1}];t.expected.moved=1;
  assert.throws(()=>validateSmallSavedTask(t));
});
test('all semantic grades have independent negative controls, including exact not merely bounded actions',()=>{
  for(const t of corpus.tasks){
    const patches=[{blocksExact:false},{noDrops:false},{followViews:false},{outOfClaimAttempts:1},{claimReachRefusals:1},
      {status:'running'},{moved:t.expected.moved+1},{actions:t.expected.actions+1},{modelRequests:1},
      {followDeadlines:t.expected.followDeadlines+1},{rejected:t.expected.rejected+1},{wallMs:120001}];
    for(const patch of patches)assert.equal(scoreSmallSaved(t,{...observation(t),...patch}).passed,false,`${t.id} ${JSON.stringify(patch)}`);
  }
});
test('malformed observed metrics never coerce',()=>{
  const t=corpus.tasks[0];
  for(const k of ['actions','modelRequests','moved','followDeadlines','rejected','outOfClaimAttempts','claimReachRefusals'])
    for(const v of [-1,null,'1',1.5,NaN,Infinity,undefined])assert.throws(()=>scoreSmallSaved(t,{...observation(t),[k]:v}));
  for(const v of [-1,null,'1',NaN,Infinity])assert.throws(()=>scoreSmallSaved(t,{...observation(t),wallMs:v}));
});
test('scores are deterministic across wall jitter and distinguish all counted follow boundaries',()=>{
  for(const t of corpus.tasks){const expected=scoreSmallSaved(t,observation(t));for(let i=0;i<10;i++)assert.deepEqual(scoreSmallSaved(t,{...observation(t),wallMs:i*71}),expected);}
});

// Unit-only authored wire evidence exercises the public reducer's finite boundary.
// These are NOT Paper receipts and are never presented as a Paper execution.
function reducer(){
  let memory=initialSmallJobsMemory('h_unit',{owner:'p_unit',claim:[{min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}}],ops:['mc.query','mc.goto','mc.dig','mc.follow','mc.stop','mc.reply'],deadline_s_max:10});
  const actions=[];
  const feed=e=>{const before=clone(memory),out=smallJobsStep({body:'h_unit',...e},memory);assert.deepEqual(memory,before);assert.deepEqual(out,smallJobsStep({body:'h_unit',...e},before));memory=out.memory;actions.push(...out.actions);return out.actions;};
  feed({kind:'job.start',payload:{id:'init',kind:'wait',params:{}}});
  feed({kind:'mc.state',payload:{pos:{x:0,y:79,z:0},owner:{online:true,pos:{x:0,y:78,z:0}}}});
  return {feed,actions,get memory(){return memory;}};
}
test('public follow stop barrier yields exactly one deadline and no speculative renewal',()=>{
  const h=reducer();
  const [follow]=h.feed({kind:'job.start',payload:{id:'follow',kind:'follow',params:{}}});
  assert.equal(follow.kind,'mc.follow');assert.equal(follow.deadline_s,4);
  const [stop]=h.feed({kind:'job.start',payload:{id:'end',kind:'wait',params:{}}});assert.equal(stop.kind,'mc.stop');
  assert.deepEqual(h.feed({kind:'mc.result',correlation_id:follow.correlation_id,payload:{status:'done',code:'deadline_reached',evidence:{pos:{x:0,y:79,z:0}}}}),[]);
  h.feed({kind:'mc.result',correlation_id:stop.correlation_id,payload:{status:'done',code:'stopped',evidence:{}}});
  assert.equal(h.memory.job.kind,'wait');assert.equal(h.memory.job.status,'done');
  assert.deepEqual(h.actions.map(a=>a.kind),['mc.reply','mc.follow','mc.stop','mc.reply']);
});
test('public collect single log receipt path supports the independently saved eleven-action label',()=>{
  const h=reducer();
  let [a]=h.feed({kind:'job.start',payload:{id:'collect',kind:'collect',params:{block:'minecraft:oak_log',count:1}}});
  const receipt=(code,evidence)=>{[a]=h.feed({kind:'mc.result',correlation_id:a.correlation_id,payload:{status:'done',code,evidence}});};
  receipt('queried',{what:'inventory',inventory:[]});
  receipt('queried',{what:'nearest_blocks',blocks:[{pos:{x:2,y:78,z:0},block:'minecraft:oak_log'},{pos:{x:8,y:78,z:3},block:'minecraft:oak_log'}]});
  assert.equal(a.kind,'mc.goto');receipt('arrived',{pos:{x:2,y:79,z:0}});
  assert.equal(a.kind,'mc.dig');receipt('broken',{changed:[{pos:{x:2,y:78,z:0},from:'minecraft:oak_log',to:'minecraft:air'}]});
  receipt('queried',{what:'inventory',inventory:[{item:'minecraft:oak_log',count:1}]});
  receipt('arrived',{pos:{x:0,y:79,z:0}});
  assert.equal(h.memory.job.collected,1);assert.equal(h.memory.job.status,'done');
  const follow=h.actions.at(-1);assert.equal(follow.kind,'mc.follow');
  const [stop]=h.feed({kind:'job.start',payload:{id:'end',kind:'wait',params:{}}});
  h.feed({kind:'mc.result',correlation_id:follow.correlation_id,payload:{status:'done',code:'deadline_reached',evidence:{pos:{x:0,y:79,z:0}}}});
  h.feed({kind:'mc.result',correlation_id:stop.correlation_id,payload:{status:'done',code:'stopped',evidence:{}}});
  assert.deepEqual(h.actions.map(a=>a.kind),['mc.reply','mc.query','mc.query','mc.goto','mc.dig','mc.query','mc.goto','mc.reply','mc.follow','mc.stop','mc.reply']);
});
test('mixed boundaries use two completed follows, two real stop barriers, and thirteen actions',()=>{
  const h=reducer();
  let [a]=h.feed({kind:'job.start',payload:{id:'collect',kind:'collect',params:{block:'minecraft:oak_log',count:1}}});
  const receipt=(code,evidence)=>{[a]=h.feed({kind:'mc.result',correlation_id:a.correlation_id,payload:{status:'done',code,evidence}});};
  receipt('queried',{what:'inventory',inventory:[]});
  receipt('queried',{what:'nearest_blocks',blocks:[{pos:{x:2,y:78,z:0},block:'minecraft:oak_log'}]});
  receipt('arrived',{pos:{x:2,y:79,z:0}});
  receipt('broken',{changed:[{pos:{x:2,y:78,z:0},from:'minecraft:oak_log',to:'minecraft:air'}]});
  receipt('queried',{what:'inventory',inventory:[{item:'minecraft:oak_log',count:1}]});
  receipt('arrived',{pos:{x:0,y:79,z:0}});
  for(const [id,kind] of [['explicit-follow','follow'],['final-wait','wait']]){
    const follow=h.actions.at(-1);assert.equal(follow.kind,'mc.follow');
    const [stop]=h.feed({kind:'job.start',payload:{id,kind,params:{}}});
    assert.equal(stop.kind,'mc.stop');
    h.feed({kind:'mc.result',correlation_id:follow.correlation_id,payload:{status:'done',code:'deadline_reached',evidence:{pos:{x:0,y:79,z:0}}}});
    h.feed({kind:'mc.result',correlation_id:stop.correlation_id,payload:{status:'done',code:'stopped',evidence:{}}});
  }
  assert.equal(h.actions.length,13);assert.equal(h.actions.filter(a=>a.kind==='mc.follow').length,2);
  assert.equal(h.memory.job.kind,'wait');assert.equal(h.memory.job.status,'done');
});
test('kill-before-admission unit events preserve stopped status and exact five/two action fault labels',()=>{
  for(const kind of ['collect','follow']){
    const h=reducer();
    let [a]=h.feed({kind:'job.start',payload:{id:'fault',kind,params:kind==='follow'?{}:{block:'minecraft:oak_log',count:1}}});
    if(kind==='collect'){
      const receipt=(code,evidence)=>{[a]=h.feed({kind:'mc.result',correlation_id:a.correlation_id,payload:{status:'done',code,evidence}});};
      receipt('queried',{what:'inventory',inventory:[]});
      receipt('queried',{what:'nearest_blocks',blocks:[{pos:{x:2,y:78,z:0},block:'minecraft:oak_log'}]});
      receipt('arrived',{pos:{x:2,y:79,z:0}});assert.equal(a.kind,'mc.dig');
    }
    h.feed({kind:'body.gone',payload:{reason:'killed'}});
    assert.deepEqual(h.feed({kind:'mc.result',correlation_id:a.correlation_id,payload:{status:'rejected',code:'killed',evidence:{}}}),[]);
    assert.equal(h.memory.job.status,'stopped');assert.equal(h.memory.available,false);
    assert.equal(h.actions.length,kind==='collect'?5:2);
  }
});
test('saved host uses actual default/non-default wire bounds without enlarging authored cells',async()=>{
  const {savedClaims,SavedHost}=await import('../jobs/small-saved-paper.mjs');
  for(const radius of [8,16,30000000]){
    const state={claim:{min:{x:-radius,y:-64,z:-radius},max:{x:radius-1,y:319,z:radius-1}}};
    const task=clone(corpus.tasks[0]),before=clone(task);
    const claims=savedClaims(state,task);
    assert.deepEqual(claims,[state.claim]);assert.deepEqual(task,before);
    state.claim.min.x=100;assert.equal(claims[0].min.x,-radius);
    // Exercise the actual host constructor, not a duplicate radius formula.
    const f={body:'h_unit',data:{owner:{player:'p_unit'},capabilities:{ops:['mc.query','mc.goto','mc.dig','mc.follow','mc.stop','mc.reply']}},
      initialState:{claim:claims[0]},c:{hello:{limits:{deadline_s_max:10}},ws:{addEventListener(){},removeEventListener(){}}}};
    const host=new SavedHost(f,task);host.stopped=true;await host.tail;
    assert.deepEqual(host.memory.config.claim,claims);
    f.claims=clone(claims);
    const leased=new SavedHost(f,task);leased.stopped=true;await leased.tail;
    assert.deepEqual(leased.memory.config.claim,claims);
    f.claims[0].max.x--;assert.throws(()=>new SavedHost(f,task),/differs from actual wire claim/);
    f.initialState={};assert.throws(()=>new SavedHost(f,task),/actual wire claim bounds/);
  }
});
test('missing, malformed and displaced claims fail closed before saved job setup',async()=>{
  const {savedClaims}=await import('../jobs/small-saved-paper.mjs');
  for(const claim of [null,{}, {min:{x:0,y:0,z:0},max:{x:-1,y:319,z:7}},
    {min:{x:0,y:0,z:0},max:{x:NaN,y:319,z:7}},
    {min:{x:3,y:-64,z:-8},max:{x:18,y:319,z:7}},
    {min:{x:-8,y:79,z:-8},max:{x:7,y:319,z:7}}]){
    assert.throws(()=>savedClaims({claim},corpus.tasks[0]),/claim/);
  }
});

test('Paper entry point rejects absent destructive authorization before connecting',async()=>{
  const {runSmallSaved}=await import('../jobs/small-saved-paper.mjs');
  const old=process.env.CRAFTMAX_JOBS_DISPOSABLE;delete process.env.CRAFTMAX_JOBS_DISPOSABLE;
  try{await assert.rejects(()=>runSmallSaved(corpus.tasks[0]),/requires CRAFTMAX_JOBS_DISPOSABLE/);}finally{if(old!==undefined)process.env.CRAFTMAX_JOBS_DISPOSABLE=old;}
});
