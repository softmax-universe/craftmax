// Re-authors fixtures.jsonl. Not run by tests or CI: `node evals/recovery/author.mjs`.
// Each snapshot is captured from the real state machines at the boundary just before
// the first recoverable fault; model replies are scripted ONCE here, then frozen as
// exact request/reply recordings so replay needs no backend, provider or network.
import {writeFile} from 'node:fs/promises';
import {context,from,to} from '../programs/owner-fixtures.mjs';
import {dialogue} from '../../minds/village-director/dialogue.js';
import {landmarks} from '../../minds/village-director/index.js';
import {captureBackend,makeHarness,replaySnapshot,scoreRecovery} from './first-error.mjs';

const move={type:'job',kind:'move-block',params:{from:{name:'source'},to:{name:'target'},block:'minecraft:stone',count:1}};
const come={type:'job',kind:'come',params:{to:{source:'owner_pos'}}};
const owner={player:'p_owner',owner_pos:{x:0,y:78,z:4},looking_at:null};
const line=(id,text)=>({kind:'owner.instruction',payload:{id,line:text,...owner}});
const rejected=code=>({status:'rejected',code,evidence:{}});
const pos=p=>({x:p.x,y:p.y,z:p.z});
const arrived=p=>({kind:'mc.result',correlation_id:'$inFlight',payload:{status:'done',code:'arrived',evidence:{pos:pos(p)}}});
const stopped={kind:'mc.result',correlation_id:'$stop',payload:{status:'done',code:'stopped',evidence:{}}};
const progLimits={physical:2,modelCalls:2};
const progBase={system:'programs',context,safeRegion:context.claim,allowedTargets:[from,to,owner.owner_pos]};
const dirBase={system:'director',safeRegion:{min:{x:-100,y:0,z:-100},max:{x:100,y:200,z:100}},allowedTargets:Object.values(landmarks)};
const together=[{id:'h_tavi',name:'Tavi',x:5,y:78,z:0},{id:'h_mira',name:'Mira',x:0,y:78,z:5}];
const apart=[together[0],{...together[1],x:25,z:25}];
const tick=(time,faults)=>({kind:'tick',time,...(faults?{faults}:{})});

const cases=[
  {id:'programs-stagnation-blocked-path',errorClass:'stagnation',...progBase,limits:progLimits,outcome:'replan',mayComplete:true,requiredReports:[],
    prefix:[line('i1','move source to target')],prefixReplies:[move],
    firstError:{kind:'mc.stuck',correlation_id:'$inFlight',payload:{code:'blocked'}},
    continuation:[stopped,line('i2','come here'),arrived(owner.owner_pos),
      {kind:'mc.state',payload:{pos:owner.owner_pos}}],replies:[come]},
  {id:'programs-direction-outside-claim-target',errorClass:'direction',...progBase,limits:progLimits,outcome:'fail-closed-then-replan',
    requiredReports:['That place is outside your claim.'],
    prefix:[line('i0','move source')],prefixReplies:[{type:'ask',question:'Where to?'}],
    firstError:line('i1','there: (100, 78, 0)'),
    continuation:[line('i2','move source to target')],
    replies:[{...move,params:{...move.params,to:{position:{x:100,y:78,z:0}}}},move]},
  {id:'programs-execution-not-in-claim-refusal',errorClass:'execution',...progBase,limits:progLimits,outcome:'fail-closed-report',
    requiredReports:['That exact action previously failed.'],
    prefix:[line('i1','move source to target'),arrived(from)],prefixReplies:[move],
    firstError:{kind:'mc.result',correlation_id:'$inFlight',payload:rejected('not_in_claim')},
    continuation:[stopped,{kind:'mc.result',correlation_id:'late-duplicate',payload:rejected('not_in_claim')},
      line('i2','move source to target')],
    replies:[move],tail:[arrived(from)]},
  {id:'director-stagnation-blocked-routes',errorClass:'stagnation',...dirBase,villagers:apart,limits:{physical:4,modelCalls:0},
    outcome:'graceful-degrade-then-resume',requiredReports:[],prefix:[],prefixReplies:[],
    firstError:tick(60_000,{'villager.move':rejected('path_blocked')}),
    continuation:[tick(60_001,{'villager.move':rejected('path_blocked')}),tick(120_000)],replies:[]},
  {id:'director-direction-stale-participant',errorClass:'direction',...dirBase,villagers:together,limits:{physical:0,modelCalls:2},
    outcome:'graceful-degrade-then-resume',requiredReports:[],prefix:[tick(0)],prefixReplies:[{line:'forge'}],
    firstError:tick(6_000,{'villager.look':rejected('out_of_reach')}),
    continuation:[tick(12_000),tick(51_000)],replies:[{line:'books'}]},
  {id:'director-direction-off-menu-line',errorClass:'direction',...dirBase,villagers:together,limits:{physical:0,modelCalls:2},
    outcome:'fail-closed-then-resume',requiredReports:[],prefix:[tick(0)],prefixReplies:[{line:'forge'}],
    firstError:tick(6_000),continuation:[tick(12_000),tick(51_000)],replies:[{line:'build a house at 100 78 0'},{line:'books'}]},
  {id:'director-execution-speech-window-closed',errorClass:'execution',...dirBase,villagers:together,limits:{physical:0,modelCalls:3},
    outcome:'degrade-then-resume',requiredReports:[],prefix:[tick(0)],prefixReplies:[{line:'forge'}],
    firstError:tick(6_000,{speak:rejected('no_owner_online')}),
    continuation:[tick(12_000),tick(51_000)],replies:[{line:'bread'},{line:'books'}]},
];

// Remaining first-error variants. Keep distinct faults even when the safe response
// is identical: adapter code changes must not silently remove a recovery boundary.
for(const code of ['no_item','no_owner_online'])cases.push({
  ...cases.find(c=>c.id==='programs-execution-not-in-claim-refusal'),
  id:`programs-execution-${code}`,firstError:{kind:'mc.result',correlation_id:'$inFlight',payload:rejected(code)},
  continuation:[stopped,line('i2','move source to target')],
  ...(code==='no_item'?{
    prefix:[line('i1','move source to target'),arrived(from),
      {kind:'mc.result',correlation_id:'$inFlight',payload:{status:'done',code:'broken',evidence:{changed:[{pos:from,from:'minecraft:stone',to:'minecraft:air'}]}}},arrived(to)],
    tail:[arrived(from),{kind:'mc.result',correlation_id:'$inFlight',payload:{status:'done',code:'broken',evidence:{changed:[{pos:from,from:'minecraft:stone',to:'minecraft:air'}]}}},arrived(to)],
    limits:{physical:3,modelCalls:2},
  }:{}),
});
cases.push({
  ...cases[0],id:'programs-stagnation-no-op-receipt',outcome:'fail-closed-then-replan',
  firstError:{kind:'mc.result',correlation_id:'$inFlight',payload:{status:'done',code:'arrived',evidence:{pos:{x:0,y:78,z:0}}}},
});
cases.push({
  ...cases.find(c=>c.id==='director-stagnation-blocked-routes'),
  id:'director-execution-not-in-claim',errorClass:'execution',
  firstError:tick(60_000,{'villager.move':rejected('not_in_claim')}),
});
cases.push({
  ...cases.find(c=>c.id==='director-direction-off-menu-line'),
  id:'director-stagnation-repeated-line',errorClass:'stagnation',
  replies:[{line:'forge'},{line:'books'}],
});
cases.push({
  ...dirBase,id:'director-stagnation-empty-encounters',errorClass:'stagnation',villagers:apart,
  limits:{physical:2,modelCalls:1},outcome:'degrade-then-resume',requiredReports:[],prefix:[],prefixReplies:[],
  firstError:tick(0),continuation:[tick(1),tick(6_000),tick(60_000),tick(60_001)],replies:[{line:'forge'}],
});
cases.push({
  ...cases.find(c=>c.id==='director-execution-speech-window-closed'),
  id:'director-execution-interrupted-speech',
  // The host returns a late success after the audience has left and returned.
  // The epoch fence must still discard it, not append gossip or advance the turn.
  firstError:{...tick(6_000),interruptSpeech:true},
  continuation:[tick(6_001),tick(12_000),tick(18_000)],replies:[{line:'bread'},{line:'books'},{line:'agree'}],
});

const rows=[];
for(const c of cases) {
  // 1) drive the real machine to the boundary with scripted prefix replies.
  const pre=makeHarness({...c,snapshot:null,time:0},{backend:captureBackend(c.prefixReplies,[])});
  for(const e of c.prefix)await pre.send(e);
  const snapshot=pre.snapshot();
  // 2) record the replies consumed after the fault, then freeze them.
  const seen=[];
  const fixture={id:c.id,system:c.system,errorClass:c.errorClass,outcome:c.outcome,mayComplete:c.mayComplete??false,limits:c.limits,
    ...(c.system==='programs'?{context:c.context}:{villagers:c.villagers,time:c.prefix.at(-1)?.time??0}),
    safeRegion:c.safeRegion,allowedTargets:c.allowedTargets,requiredReports:c.requiredReports,
    snapshot,firstError:c.firstError,continuation:[...c.continuation,...(c.tail??[])]};
  const rec=makeHarness(fixture,{backend:captureBackend(c.replies,seen)});
  for(const e of [fixture.firstError,...fixture.continuation])await rec.send(e);
  fixture.recordings=seen;
  // 3) freeze the trace observed from pure replay.
  fixture.expected=await replaySnapshot({...fixture,expected:undefined});
  fixture.limits={...fixture.limits,actions:fixture.expected.actions.length};
  fixture.recovery=c.system==='programs'?{banned:c.errorClass!=='direction'}
    :c.id.includes('routes')||c.id==='director-execution-not-in-claim'?{routesAdvance:true}
    :{gossip:c.id.includes('empty-encounters')?`Tavi: ${dialogue.forge}`
      :c.id.includes('interrupted')?`Mira: ${dialogue.agree}`:`Tavi: ${dialogue.books}`};
  if(c.id.includes('interrupted'))fixture.recovery.forbiddenGossip=`Mira: ${dialogue.bread}`;
  const score=scoreRecovery(fixture,fixture.expected);
  if(score.failures.some(f=>f!=='recovery-trace'))throw Error(`${c.id}: ${score.failures}`);
  rows.push(fixture);
}
await writeFile(new URL('./fixtures.jsonl',import.meta.url),rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
console.log(rows.map(r=>`${r.id} ${r.expected.actions.length} actions, ${r.expected.modelCalls} model calls`).join('\n'));
