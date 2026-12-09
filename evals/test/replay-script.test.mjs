import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync,readFileSync,writeFileSync,symlinkSync,renameSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {ScriptCapture,readScriptTape,replayScript,captureScriptSession} from '../replay/script.mjs';
import {canonical,readTape} from '../replay/mind.mjs';
import {loadCatalog} from '../stories/catalog.mjs';
import {executeStory} from '../stories/execute.mjs';
import {replayCensus,storyBinding} from '../replay/story-census.mjs';
const catalog=await loadCatalog(new URL('../../',import.meta.url));
const story=catalog.find(s=>s.id==='US-NBR-01');
function path(t){const dir=mkdtempSync(join(tmpdir(),"script ' $(false) -"));t.after(()=>rmSync(dir,{recursive:true,force:true}));return join(dir,'tape.jsonl');}
function rewrite(file,edit){const rows=readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);edit(rows);const raw=rows.slice(0,-1).map(canonical).join('\n')+'\n';rows.at(-1).sha256=createHash('sha256').update(raw).digest('hex');writeFileSync(file,raw+canonical(rows.at(-1))+'\n');}

test('census classifies 75 stories: 28 supported, 7 named unsupported, 40 manual',()=>{
 const rows=replayCensus(catalog);
 assert.equal(rows.length,75);assert.equal(rows.filter(r=>r.mode==='manual').length,40);
 assert.deepEqual(rows.filter(r=>r.mode==='script').map(r=>r.id),['US-NBR-01','US-NBR-02','US-NBR-03','US-OWN-19','US-SRV-07']);
 assert.equal(rows.filter(r=>r.mode==='mind').length,23);
 assert.equal(storyBinding(catalog.find(s=>s.id==='US-OWN-18')).mind,'product-recovery');
 assert.throws(()=>storyBinding({...story,id:'US-NEW-01'}),/not inventoried/);
 assert.deepEqual(rows.filter(r=>r.mode==='unsupported').map(r=>r.id),[
  'US-GOL-02','US-MIN-01','US-MIN-02','US-MIN-04','US-MIN-05','US-OWN-07','US-OWN-20'
 ]);
 assert.equal(rows.filter(r=>r.mode!=='manual').length,35);

 for(const row of rows.filter(r=>r.mode==='unsupported')) {
  assert.match(row.reason,/no lossless normalized pre-effect capture binding/);
  assert.equal(Object.hasOwn(row,'mind'),false);
  const refused=spawnSync(process.execPath,[new URL('../stories/run.mjs',import.meta.url).pathname,'--id',row.id,'--replay-tape','/must-not-create/tape'],{encoding:'utf8'});
  assert.equal(refused.status,1);assert.match(refused.stderr,new RegExp(`unsupported for ${row.id}:`));
 }
 const coverage=spawnSync(process.execPath,[new URL('../stories/run.mjs',import.meta.url).pathname,'--check-coverage'],{encoding:'utf8'});
 assert.equal(coverage.status,0,coverage.stderr);
 assert.throws(()=>storyBinding({...story,fixture:'paper-menu'}),/not inventoried/);
 const r=spawnSync(process.execPath,[new URL('../stories/run.mjs',import.meta.url).pathname,'--replay-census'],{encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);assert.deepEqual(JSON.parse(r.stdout).stories,rows);
});

test('script capture rechecks actual observations only; never a fabricated mind',async t=>{
 const file=path(t),capture=new ScriptCapture(file,story);
 for(const step of story.steps)capture.observe(step,structuredClone(step.expect));
 capture.finish();capture.finish();
 assert.equal(statSync(file).mode&0o777,0o600);
 assert.equal(capture.info().mind,null);
 assert.deepEqual(await replayScript(file),{status:'passed',scope:'script-observations',mind:null,steps:6,complete:true,assertions:'passed'});
 assert.throws(()=>readTape(file),/unsupported/);
 const r=spawnSync('/bin/sh',['-c',capture.info().command],{cwd:tmpdir(),encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout).steps,6);
 assert.throws(()=>new ScriptCapture(file,story),/EEXIST/);
});

test('failed claims story retains failure, all views and safely quoted diagnostic command',async t=>{
 const file=path(t);
 const result=await executeStory(story,()=>captureScriptSession(story,()=>({
  async collect(step){return step.view==='wire'?{status:'done',code:'ok'}:step.expect;},async close(){}
 }),file));
 assert.equal(result.status,'failed');assert.equal(result.transcript.length,6);
 assert.equal(result.replay.status,'recorded');
 const r=spawnSync('/bin/sh',['-c',result.replay.command],{cwd:tmpdir(),encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);
 assert.deepEqual(JSON.parse(r.stdout),{status:'passed',scope:'script-observations',mind:null,steps:6,complete:true,assertions:'failed'});
 rewrite(file,rows=>{rows[1].ok=true;});
 assert.deepEqual(await replayScript(file),{status:'diverged',step:1,field:'assertion'});
});

test('dispatch error and timeout retain observed prefixes, not whole-story passes',async t=>{
 for(const timeout of [false,true]) {
  const file=path(t);let count=0,closed=0;
  const result=await executeStory({...story,timeoutMs:timeout?25:story.timeoutMs},s=>captureScriptSession(s,()=>({
   async collect(step,{signal}){
    if(count++===0)return step.expect;
    if(!timeout)throw Error('injected adapter failure');
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
   },async close(){closed++;}
  }),file));
  assert.equal(result.status,'failed');assert.equal(closed,1);assert.equal(result.replay.steps,1);
  // Timeout is deliberately part of the bound plan, so use the matching plan to validate.
  const tape=readScriptTape(file,{...story,timeoutMs:timeout?25:story.timeoutMs});
  assert.equal(tape.steps.length,1);
 }
});

test('capture poisons on lossy input/order, empty and constructor failure never issue commands',t=>{
 for(const make of [()=>({value:undefined}),()=>new Date(),()=>Object.defineProperty({},'x',{get(){throw Error('getter ran');},enumerable:true})]) {
  const file=path(t),c=new ScriptCapture(file,story);
  assert.throws(()=>c.observe(story.steps[0],make()),/script capture failed/);
  c.finish();assert.equal(c.info().status,'invalid');assert.equal(c.info().command,undefined);
  assert.throws(()=>readScriptTape(file),/incomplete/);
 }
 const file=path(t),empty=new ScriptCapture(file,story);empty.finish();assert.equal(empty.info().command,undefined);
 assert.throws(()=>new ScriptCapture(path(t),catalog.find(s=>s.id==='US-OWN-08')),/no-mind/);
 assert.throws(()=>captureScriptSession(story,()=>{throw Error('factory');},path(t)),/factory/);
});

test('script readback refuses corrupt/truncated/reordered/foreign/extra/duplicate and substituted captures',t=>{
 for(const edit of [rows=>{rows[1].seq=2;},rows=>{rows[0].id='US-OWN-08';},rows=>{rows[1].extra=true;},rows=>{rows[0].story_sha256='0'.repeat(64);}]) {
  const file=path(t),c=new ScriptCapture(file,story);c.observe(story.steps[0],story.steps[0].expect);c.finish();
  rewrite(file,edit);assert.throws(()=>readScriptTape(file,story));
 }
 const file=path(t),c=new ScriptCapture(file,story);c.observe(story.steps[0],story.steps[0].expect);
 const replacement=path(t),other=new ScriptCapture(replacement,story);other.observe(story.steps[0],{status:'done'});other.finish();renameSync(replacement,file);
 assert.throws(()=>c.finish(),/finalization/);assert.equal(c.info().command,undefined);
 const valid=path(t),d=new ScriptCapture(valid,story);d.observe(story.steps[0],story.steps[0].expect);d.finish();
 const link=path(t);symlinkSync(valid,link);assert.throws(()=>readScriptTape(link));
 const raw=readFileSync(valid,'utf8');
 for(const invalid of [raw.slice(0,-1),raw.replace('"seq":1','"seq":1,"seq":1'),raw.replace('rejected','accepted'),'\ufeff'+raw]) {
  writeFileSync(valid,invalid);assert.throws(()=>readScriptTape(valid));
 }
});

test('close fences late collector completion without changing sealed metadata',async t=>{
 const file=path(t);let finish;
 const session=captureScriptSession(story,()=>({collect:()=>new Promise(r=>{finish=r;}),async close(){}}),file);
 const work=session.collect(story.steps[0],{signal:new AbortController().signal});
 await session.close();const before=session.replay();finish(story.steps[0].expect);
 await assert.rejects(work,/closed/);assert.deepEqual(session.replay(),before);
});
// Authored format/lifecycle negatives, not Paper story qualification.
for(const id of ['US-NBR-02','US-NBR-03','US-OWN-19'])test(`${id}: actual checkpoint API preserves prefixes, failed assertions, order and source custody`,async t=>{
 const plan=catalog.find(s=>s.id===id),file=path(t),c=new ScriptCapture(file,plan);
 const observed={body:'test-body',data:{name:'[AI] Pip',owner:{player:'owner',data_class:'adult'}},initialState:{seq:7}};
 c.checkpoint('initial',observed);observed.initialState.seq=999;c.finish();
 const tape=readScriptTape(file,plan);assert.equal(tape.header.version,2);assert.equal(tape.header.mind,null);
 assert.equal(tape.checkpoints[0].observed.initialState.seq,7);
 assert.deepEqual(await replayScript(file),{status:'passed',scope:'script-observations',mind:null,steps:1,complete:false,assertions:'passed'});
 const r=spawnSync('/bin/sh',['-c',c.info().command],{cwd:tmpdir(),encoding:'utf8',env:{...process.env,NODE_OPTIONS:`--require=${new URL('../../minds/test-support/no-network.cjs',import.meta.url).pathname}`}});
 assert.equal(r.status,0,r.stderr);assert.equal(JSON.parse(r.stdout).mind,null);
 rewrite(file,rows=>{rows[1].observed.data.name='changed';});
 assert.deepEqual(await replayScript(file),{status:'diverged',step:1,field:'assertion'});
 rewrite(file,rows=>{rows[1].ok=false;});
 assert.equal((await replayScript(file)).assertions,'failed');
 rewrite(file,rows=>{rows[0].source_sha256='0'.repeat(64);});assert.throws(()=>readScriptTape(file,plan),/source binding/);
 const missing=new ScriptCapture(path(t),plan);assert.throws(()=>missing.observe(plan.steps[0],plan.steps[0].expect),/capture failed/);
 const order=new ScriptCapture(path(t),plan);assert.throws(()=>order.checkpoint('acknowledged',{status:'done'}),/capture failed/);
 const failure=path(t),failed=new ScriptCapture(failure,plan);failed.checkpoint('initial',{data:{name:'wrong',owner:{data_class:'minor'}}});failed.finish();
 assert.equal((await replayScript(failure)).assertions,'failed');
});
test('observation fixtures cannot silently grow reducer hosts or model dispatch',()=>{
 const source=readFileSync(new URL('../stories/product-observations.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(source,/create\w*Host\s*\(|modelPort|llm\.complete/);
 const session=readFileSync(new URL('../../driver/src/agent-session.mjs',import.meta.url),'utf8');
 const acknowledgement=session.slice(session.indexOf('  async acknowledgeOwner('),session.indexOf('  async sayFollowDone('));
 assert.match(acknowledgement,/this\.#fixedReply\(body,'I heard you\.'\)/);
 assert.doesNotMatch(acknowledgement,/create\w*Host|step\(|port\.complete/);
});
for(const id of ['US-NBR-02','US-NBR-03'])test(`${id}: complete authored format fixture rechecks every current assertion and first divergence`,async t=>{
 const story=catalog.find(s=>s.id===id),file=path(t),c=new ScriptCapture(file,story);
 const body='test-body',owner={player:'test-owner',data_class:'minor'},data={name:'[AI] Pip',owner};
 const receipt={status:'done',code:'shown',evidence:{shown:'I heard you.'}};
 const event=method=>({method,params:{body,data:{player:owner.player,data_class:'minor',text:'Pip, owner story positive control'}}});
 const sent=[{message:{id:'test-action',params:{args:{text:receipt.evidence.shown}}}}];
 const received=[{message:{result:receipt}}],audited={id:'test-action',result:receipt};
 const names={ownerSnapshot:{name:'[AI] Pip',nameVisible:true},witnessSnapshot:{name:'[AI] Pip',nameVisible:true},ownerVisible:true,witnessVisible:true,serverName:'CustomName: [AI] Pip',serverVisible:'CustomNameVisible: 1b'};
 const checkpoints=id==='US-NBR-02'?[
  ['initial',{body,data}],['foreign',{out:{truncated:false,events:[]},denied:[]}],
  ['clicked',{event:event('mc.clicked'),owner}],['heard',{event:event('mc.heard'),owner}],
  ['acknowledge-request',{method:'acknowledgeOwner',body}],['acknowledged',receipt],
  ['privacy',{ownerLines:['[AI] Pip: I heard you.'],witnessLines:[],name:data.name,receipt}],
  ['delivery',{all:{truncated:false},clicks:[event('mc.clicked')],heard:[event('mc.heard')],sent,received,receipt}],
  ['audit',{audited,receipt,matching:[audited]}],['present','CustomName: [AI] Pip'],
  ['health',{violations:[],ownerError:null,witnessError:null}]
 ]:[
  ['initial',{body,data}],['name-before',{...names,name:data.name}],
  ['reconnected',{announced:{truncated:false},same:{params:{body,data}},body,data}],
  ['name-after',{...names,failures:[],metadata:[]}],['silent',{text:[],violations:[],fault:null}],
  ['health',{violations:[],ownerError:null,witnessError:null}]
 ];
 for(const [label,value] of checkpoints)c.checkpoint(label,value);
 for(const step of story.steps)c.observe(step,step.expect);c.finish();
 const expected={status:'passed',scope:'script-observations',mind:null,steps:checkpoints.length+3,complete:true,assertions:'passed'};
 assert.deepEqual(await replayScript(file),expected);
 const raw=readFileSync(file,'utf8');
 for(let i=1;i<=expected.steps;i++){
  writeFileSync(file,raw);rewrite(file,rows=>{rows[i].ok=!rows[i].ok;});
  assert.deepEqual(await replayScript(file),{status:'diverged',step:i,field:'assertion'});
 }
 writeFileSync(file,raw);rewrite(file,rows=>{rows[1].seq=2;});assert.throws(()=>readScriptTape(file,story),/checkpoint order/);
 writeFileSync(file,raw);rewrite(file,rows=>{rows[0].mind='helper-core';});assert.throws(()=>readScriptTape(file,story),/source binding/);
});