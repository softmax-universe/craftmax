import test from 'node:test';
import assert from 'node:assert/strict';
import { runFactory, validateFactory } from '../factory-runner.mjs';
import { FACTORY_SCENARIOS } from '../factory.mjs';

for (const e of FACTORY_SCENARIOS) test(`Factory choreography executes ${e.id} with real-boundary hooks (offline fake transport)`, async () => {
  let stage = -1, installed = false, repeats = 0, buildProgress = 1;
  const entries = [], chat = [], logged = [], prompts = [];
  const f = {
    op:'mc.orbit', execution:'use learned skill', bodies:{Pip:'pip',Dot:'dot'}, buildRequest:'build cottage',
    verifyTicket:async ({ticket}) => ticket.id === 'ticket',
    install:async () => { stage=2; return {status:'applied',patch_id:'patch',install_id:'install'}; },
    verifyInstalled:async () => { installed=true; return {path:'memory/skills/orbit',skill:'orbit',digest:'d'}; },
    verifyExecution:async ({entry}) => entry.skill === 'orbit',
    observeBuild:async () => ({id:'mission',active:true,progress:buildProgress++}),
    verifyStatus:async () => true,
  };
  const overview = () => {
    const state = ['queued','building',e.reject?'rejected':'installed'][Math.min(stage,2)];
    if(e.reject && stage>=2 && !chat.length) chat.push({id:'rejection',role:'cogent',text:"I can't spawn that creature."});
    const o = {native:{factory:{tasks: stage<0?[]:[{id:'ticket',state}]}},coglets:[{name:'factory',health:'healthy',errors:0}],chat};
    if(stage===0) stage=1;
    else if(e.reject && stage===1) stage=2;
    return structuredClone(o);
  };
  const ctx = {body:'pip',episodeTraceSeq:0,config:{factory:{[e.id]:f}},add:(type,data)=>logged.push({type,data}),
    deck:{get:async()=>({entries:structuredClone(entries)})}, observe:async()=>overview(),
    wait:async fn=>{for(let i=0;i<20;i++){const v=await fn();if(v)return v;}throw Error('timeout');},
    say:async text=>{
      prompts.push(text);
      if(text===f.buildRequest) entries.push({seq:1,id:'build',kind:'action',phase:'result',source:'adapter',op:'mc.place'});
      else if(text.includes('status of my requests')) chat.push({id:'status',role:'cogent',text:'The build is active, waiting for factory.'});
      else if(!installed) stage=0;
      else { const body=text.startsWith('Dot,')?'dot':'pip'; entries.push({seq:entries.length+2,id:`wire-${++repeats}`,kind:'action',phase:'result',source:'adapter',status:'done',body,op:f.op,skill:'orbit'}); }
    },
    settle:async()=>({overview:overview(),replies:chat}),
  };
  validateFactory(ctx.config,[e]);
  await runFactory(e,ctx,new Set());
  assert.ok(logged.some(r=>r.type==='factory_ticket'));
  if(e.reuse) assert.equal(prompts.filter(p=>p===e.text).length,2);
  if(e.shared) assert.ok(logged.some(r=>r.type==='factory_execution' && r.data.bodyName==='Dot'));
  if(e.concurrent) assert.ok(logged.some(r=>r.type==='factory_status'));
});

test('Factory validation rejects absent installation/provenance before effects', () => {
  for(const e of FACTORY_SCENARIOS) assert.throws(()=>validateFactory({},[e]),/verifyTicket/);
});

test('scorecard keeps runner-style flat Factory build rows that share a build id', async () => {
  const { evaluateEpisode } = await import('../scorecard.mjs');
  const { factoryEpisode } = await import('./factory-fixtures.mjs');
  const ep = factoryEpisode('factory-concurrent-build');
  ep.events = ep.events.map(e => e.type === 'factory_build' ? { type:e.type, ...e.data } : e);
  const card = evaluateEpisode(ep);
  assert.ok(!JSON.stringify(card).includes('factory-build-interrupted'));
});

test('rejection reply observed before the rejected state still passes', async () => {
  const { evaluateFactory } = await import('../factory.mjs');
  const { factoryEpisode } = await import('./factory-fixtures.mjs');
  const ep = factoryEpisode('factory-negative-rejection');
  const reply = ep.events.pop(); ep.events.splice(2, 0, reply);
  assert.equal(evaluateFactory(ep).status, 'pass');
});
