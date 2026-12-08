// Authored format/negative controls only; real Paper qualification is separate.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {ScriptCapture,readScriptTape,replayScript,captureScriptSession} from '../replay/script.mjs';
import {canonical} from '../replay/mind.mjs';
import {loadCatalog} from '../stories/catalog.mjs';
import {observationPlan,checkObservation} from '../replay/observation-checks.mjs';
import {executeStory} from '../stories/execute.mjs';
const story=(await loadCatalog(new URL('../../',import.meta.url))).find(s=>s.id==='US-OWN-19');
function fixtures(dataClass){
 const body='authored-body',owner={player:'authored-owner',data_class:dataClass},data={name:'[AI] Pip',owner};
 const resting='[AI] Pip: resting while disconnected.',receipt={status:'done',code:'shown',evidence:{shown:'I heard you.'}};
 const event={method:'mc.heard',params:{body,data:{...owner,text:'Pip, fresh positive marker'}}};
 const sent=[{message:{id:'authored-action',method:'mc.reply',params:{body,args:{text:'I heard you.'}}}}];
 const matched=[{message:{id:'authored-action',result:receipt}}];
 return [
  ['initial',{body,data,initialState:{sequence:1}}],
  ['disconnected',{resting,ownerLines:[resting],name:data.name}],
  ['offline-foreign',{ownerLines:['Pip, offline foreign marker'],resting}],
  ...['offline-click','offline-address','offline-whisper'].map((label,i)=>[label,{before:i,count:1,ownerLines:Array(i+1).fill(resting),resting}]),
  ['reconnected',{announced:{truncated:false,events:[{method:'body.appeared',params:{body,data}}]},same:{params:{body,data}},body,data}],
  ['offline-inputs',{before:{truncated:false,events:[]},replayed:[]}],
  ['fresh-heard',{out:{truncated:false,events:[event]},heard:[event],owner}],
  ['acknowledge-request',{method:'acknowledgeOwner',body}],['acknowledged',receipt],
  ['fresh-inputs',{out:{truncated:false,events:[event]},heard:[event],owner}],
  ['offline-delivery',{sent,matched,receipt}],['offline-audit',{audited:{id:'authored-action',result:receipt},receipt}],
  ['unchanged-world','Test passed'],['present','CustomName: [AI] Pip'],
  ['offline-privacy',{ownerLines:['[AI] Pip: I heard you.'],witnessLines:[],name:data.name,receipt,violations:[]}],
  ['health',{violations:[],ownerError:null,witnessError:null}]
 ];
}
function file(t){const dir=mkdtempSync(join(tmpdir(),"offline ' capture-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));return join(dir,'private.jsonl');}
function rewrite(file,edit){const rows=readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);edit(rows);const raw=rows.slice(0,-1).map(canonical).join('\n')+'\n';rows.at(-1).sha256=createHash('sha256').update(raw).digest('hex');writeFileSync(file,raw+canonical(rows.at(-1))+'\n');}
for(const dataClass of ['minor','adult'])test(`OWN19 ${dataClass}: complete no-mind capture, every checkpoint divergence and exact offline command`,async t=>{
 const p=file(t),c=new ScriptCapture(p,story),inputs=fixtures(dataClass);
 assert.deepEqual(inputs.map(([label])=>label),observationPlan(story.id));
 for(const [label,value] of inputs)c.checkpoint(label,value);
 for(const step of story.steps)c.observe(step,step.expect);c.finish();
 const expected={status:'passed',scope:'script-observations',mind:null,steps:inputs.length+3,complete:true,assertions:'passed'};
 assert.deepEqual(await replayScript(p),expected);
 const r=spawnSync('/bin/sh',['-c',c.info().command],{cwd:'/',encoding:'utf8',env:{...process.env,NODE_OPTIONS:`--require=${new URL('../../minds/test-support/no-network.cjs',import.meta.url).pathname}`}});
 assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout),expected);
 const raw=readFileSync(p,'utf8');
 for(let i=1;i<=expected.steps;i++){
  writeFileSync(p,raw);rewrite(p,rows=>{rows[i].ok=!rows[i].ok;});
  assert.deepEqual(await replayScript(p),{status:'diverged',step:i,field:'assertion'});
 }
 writeFileSync(p,raw);rewrite(p,rows=>{[rows[2],rows[3]]=[rows[3],rows[2]];});assert.throws(()=>readScriptTape(p,story),/checkpoint order/);
});
test('OWN19 semantic negatives retain failed observations, not successful stories',async t=>{
 const changes={
  'disconnected':v=>v.ownerLines=[], 'offline-foreign':v=>v.ownerLines=[v.resting],
  'offline-click':v=>v.count=0, 'offline-address':v=>v.count=2, 'offline-whisper':v=>v.ownerLines=[],
  'reconnected':v=>v.same=null, 'offline-inputs':v=>v.before.events=[{method:'mc.heard'}],
  'fresh-heard':v=>v.heard[0].params.data.data_class='foreign', 'fresh-inputs':v=>v.out.truncated=true,
  'acknowledged':v=>v.code='not_shown', 'offline-delivery':v=>v.matched[0].message.id='wrong',
  'offline-audit':v=>v.audited.result={status:'rejected'}, 'unchanged-world':()=> 'Test failed',
  'offline-privacy':v=>v.witnessLines=['[AI] Pip: leaked']
 };
 for(const [label,mutate] of Object.entries(changes)){
  const p=file(t),c=new ScriptCapture(p,story);
  for(const [key,original] of fixtures('minor')){
   let value=structuredClone(original);
   if(key===label){value=mutate(value)??value;assert.throws(()=>checkObservation(story.id,key,value));}
   c.checkpoint(key,value);
  }
  for(const step of story.steps)c.observe(step,step.expect);c.finish();
  assert.equal((await replayScript(p)).assertions,'failed',label);
 }
});
test('OWN19 synchronous checkpoint faults fence next probe; failure prefixes remain diagnostic',async t=>{
 for(const poison of [false,true]){
  let probes=0;
  const result=await executeStory(story,s=>captureScriptSession(s,observe=>({
   async collect(){observe('initial',fixtures('minor')[0][1]);if(poison)observe('disconnected',{lossy:undefined});else throw Error('injected transport failure');probes++;},async close(){}
  }),file(t)));
  assert.equal(result.status,'failed');assert.equal(probes,0);
  if(poison){assert.equal(result.replay.status,'invalid');assert.equal(result.replay.command,undefined);}
  else{assert.equal(result.replay.status,'recorded');assert.deepEqual(await replayScript(result.replay.path),{status:'passed',scope:'script-observations',mind:null,steps:1,complete:false,assertions:'passed'});}
 }
});
