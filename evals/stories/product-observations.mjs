// Disposable Paper only. Operator setup is separate from mandatory product actions.
// Run serially: trace configuration is process-global. No model or recording changes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {readFileSync} from 'node:fs';
import {productFixture} from './product-fixture.mjs';
import {AgentSession} from '../../driver/src/agent-session.mjs';
import {joinOwner} from '../../driver/src/owner.mjs';
import {until,sleep} from '../../driver/conformance/fixture.mjs';
import {checkObservation} from '../replay/observation-checks.mjs';
import {captureScriptSession} from '../replay/script.mjs';
import {productObservationIds,productObservationLimitations} from './product-observations-contract.mjs';

const config=JSON.parse(readFileSync(process.env.CRAFTMAX_CONFIG??new URL('../../driver/conformance/config.demo.json',import.meta.url),'utf8'));
const rows=file=>{try{return fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(JSON.parse);}catch(e){if(e.code==='ENOENT')return [];throw e;}};
const helperLines=(lines,name)=>lines.filter(line=>line.startsWith(`${name}: `));
const bodyEvents=(events,body)=>events.filter(e=>e.params?.body===body&&['mc.clicked','mc.heard'].includes(e.method));

export function productObservationsSession(story,{dataClass='minor',replayPath,observeCheckpoint}={}){
 const checkpoint=(label,value)=>{observeCheckpoint?.(label,value);checkObservation(story.id,label,value);};
 // Fail unsupported capture before acquiring resources.
 assert.ok(['minor','adult'].includes(dataClass),'invalid authenticated data class');
 if(!productObservationIds.includes(story.id))throw Error(productObservationLimitations[story.id]??'unsupported product observation');
 if(replayPath!==undefined)return captureScriptSession(story,observe=>productObservationsSession(story,{dataClass,observeCheckpoint:observe}),replayPath);
 const cleanup=[];let preparation,closed=false;
 const run=async signal=>{
  const check=()=>{signal.throwIfAborted();if(closed)throw Error('product observation closed');};
  const dir=fs.mkdtempSync(path.join(tmpdir(),'product-observation-'));
  const trace=path.join(dir,'wire.jsonl'),previous=process.env.CRAFTMAX_KIT_TRACE;
  cleanup.push(()=>{if(previous===undefined)delete process.env.CRAFTMAX_KIT_TRACE;else process.env.CRAFTMAX_KIT_TRACE=previous;fs.rmSync(dir,{recursive:true,force:true});});
  process.env.CRAFTMAX_KIT_TRACE=trace;
  const f=await productFixture({after:fn=>cleanup.push(fn)},{dataClass});check();
  const witness=await joinOwner({host:process.env.MC_HOST??config.host??'127.0.0.1',port:Number(process.env.MC_PORT??config.minecraft?.port??25665),username:'StoryWitness',signal});
  cleanup.push(()=>witness.quit());
  await f.r.run('gamemode creative StoryWitness');await f.r.run('tp StoryWitness 1 78 0');
  await until(()=>witness.entityByUuid(f.e.uuid));
  const ownerLines=[],witnessLines=[];
  const listen=(o,out)=>{const fn=line=>out.push(line);o.bot.on('messagestr',fn);cleanup.push(()=>o.bot.off('messagestr',fn));};
  listen(f.o,ownerLines);listen(witness,witnessLines);
  const auditFile=(process.env.CRAFTMAX_ACTION_LOG??(process.env.CRAFTMAX_STATE?path.join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/actions.jsonl'):config.action_log??'~/.cache/craftmax/server/paper/plugins/CraftmaxAdapter/actions.jsonl')).replace(/^~(?=\/)/,homedir());
  const auditBaseline=rows(auditFile).length;
  checkpoint('initial',{body:f.body,data:f.data,initialState:f.initialState});
  let views;
  if(story.id==='US-OWN-19'){
   const resting=`${f.data.name}: resting while disconnected.`;
   await f.r.run('clone -4 77 -4 4 81 4 32 77 32 replace force');
   f.c.close();await f.c.whenClosed();
   // Consume the disconnect announcement before measuring interaction responses.
   await until(()=>ownerLines.includes(resting));await sleep(250);
   checkpoint('disconnected',{resting,ownerLines,name:f.data.name});
   ownerLines.length=0;witnessLines.length=0;
   await witness.bot.activateEntity(witness.entityByUuid(f.e.uuid));
   witness.bot.chat('Pip, offline foreign marker');
   await until(()=>ownerLines.some(l=>l.includes('offline foreign marker')));
   await sleep(300);checkpoint('offline-foreign',{ownerLines,resting});assert.equal(ownerLines.filter(l=>l===resting).length,0);
   const counts=[];
   for(const interaction of [
    ()=>f.o.bot.activateEntity(f.o.entityByUuid(f.e.uuid)),
    ()=>f.o.bot.chat('Pip, move the offline marker'),
    ()=>f.o.bot.chat('/msg Pip move the private offline marker')
   ]){
    const before=ownerLines.filter(l=>l===resting).length;
    await interaction();await until(()=>ownerLines.filter(l=>l===resting).length===before+1);
    await sleep(200);counts.push(ownerLines.filter(l=>l===resting).length-before);
    checkpoint(['offline-click','offline-address','offline-whisper'][counts.length-1],{before,ownerLines,resting,count:counts.at(-1)});
   }
   const fresh=await new AgentSession().connect();cleanup.push(()=>fresh.close());
   const announced=await fresh.events({op:'body.appeared',wait_s:10});
   checkpoint('reconnected',{announced,same:announced.events.find(e=>e.params.body===f.body)??null,body:f.body,data:f.data});
   await sleep(1500);check();
   const before=await fresh.events({cursor:0});checkpoint('offline-inputs',{before,replayed:bodyEvents(before.events,f.body)});assert.equal(before.truncated,false);
   const replayed=bodyEvents(before.events,f.body);assert.deepEqual(replayed,[]);
   f.o.bot.chat('Pip, fresh positive marker');
   await until(async()=>{
    const events=await fresh.events({cursor:0});
    return events.events.some(e=>e.method==='mc.heard'&&e.params.body===f.body&&e.params.data.text==='Pip, fresh positive marker');
   });
   const positive=await fresh.events({cursor:0});
   checkpoint('fresh-heard',{out:positive,heard:bodyEvents(positive.events,f.body),owner:f.data.owner});
   checkpoint('acknowledge-request',{method:'acknowledgeOwner',body:f.body});
   const receipt=await fresh.acknowledgeOwner(f.body);
   checkpoint('acknowledged',receipt);
   assert.equal(receipt.status,'done');assert.equal(receipt.code,'shown');assert.equal(receipt.evidence.shown,'I heard you.');
   await until(()=>ownerLines.includes(`${f.data.name}: I heard you.`));
   await sleep(500);check();
   const after=await fresh.events({cursor:0});checkpoint('fresh-inputs',{out:after,heard:bodyEvents(after.events,f.body),owner:f.data.owner});assert.equal(after.truncated,false);
   const heard=bodyEvents(after.events,f.body);assert.equal(heard.length,1);
   assert.equal(heard[0].params.data.player,f.data.owner.player);assert.equal(heard[0].params.data.data_class,dataClass);
   const sent=rows(trace).filter(r=>r.direction==='out'&&r.message.method==='mc.reply'&&r.message.params?.body===f.body);
   const matched=rows(trace).filter(r=>r.direction==='in'&&r.message.id===sent[0]?.message.id&&r.message.result);
   checkpoint('offline-delivery',{sent,matched,receipt});
   assert.equal(sent.length,1);assert.equal(sent[0].message.params.args.text,'I heard you.');
   assert.equal(matched.length,1);assert.deepEqual(matched[0].message.result,receipt);
   const audited=await until(()=>rows(auditFile).slice(auditBaseline).find(r=>(r.id??r.action?.id)===sent[0].message.id));
   checkpoint('offline-audit',{audited,receipt});
   assert.deepEqual(audited.result,receipt);
   const same=await f.r.run('execute if blocks -4 77 -4 4 81 4 32 77 32 all');
   checkpoint('unchanged-world',same);assert.match(same,/Test passed/);
   const present=await f.r.run(`data get entity ${f.e.uuid} CustomName`);checkpoint('present',present);assert.match(present,/\[AI\] Pip/);
   checkpoint('offline-privacy',{ownerLines,witnessLines,name:f.data.name,receipt,violations:fresh.connector.violations});
   assert.deepEqual(helperLines(witnessLines,f.data.name),[]);assert.deepEqual(fresh.connector.violations,[]);
   views={wire:{product:true,offlineInputsReplayed:replayed.length,freshHeard:heard.length,textActions:sent.length,shown:matched.length,violations:fresh.connector.violations.length},
    owner:{clickResting:counts[0],addressResting:counts[1],whisperResting:counts[2],privateReply:ownerLines.includes(`${f.data.name}: I heard you.`),bystanderHelperLines:helperLines(witnessLines,f.data.name).length},
    server:{bodyPresent:/\[AI\] Pip/.test(present),unchangedWorld:/Test passed/.test(same),auditMatches:true}};
  }else if(story.id==='US-NBR-02'){
   const cursor=f.session.cursor;
   await witness.bot.activateEntity(witness.entityByUuid(f.e.uuid));
   witness.bot.chat('Pip, foreign story probe');
   // Seeing the chat on the independent owner proves the chat packet reached Paper.
   await until(()=>ownerLines.some(l=>l.includes('Pip, foreign story probe')));
   await sleep(1000);check();
   const foreign=await f.session.events({cursor});
   const denied=bodyEvents(foreign.events,f.body);checkpoint('foreign',{out:foreign,denied});assert.deepEqual(denied,[],'bystander input leaked onto product wire');
   await f.o.bot.activateEntity(f.o.entityByUuid(f.e.uuid));
   const clicked=await f.c.next(e=>e.method==='mc.clicked'&&e.params.body===f.body);
   checkpoint('clicked',{event:clicked,owner:f.data.owner});
   assert.equal(clicked.params.data.player,f.data.owner.player);assert.equal(clicked.params.data.data_class,dataClass);
   f.o.bot.chat('Pip, owner story positive control');
   const heard=await f.c.next(e=>e.method==='mc.heard'&&e.params.body===f.body);
   checkpoint('heard',{event:heard,owner:f.data.owner});
   assert.equal(heard.params.data.player,f.data.owner.player);assert.equal(heard.params.data.data_class,dataClass);
   assert.equal(heard.params.data.text,'Pip, owner story positive control');
   // Only the shipped semantic acknowledgement API can grant this fixed text.
   checkpoint('acknowledge-request',{method:'acknowledgeOwner',body:f.body});
   const receipt=await f.session.acknowledgeOwner(f.body);
   checkpoint('acknowledged',receipt);
   assert.equal(receipt.status,'done');assert.equal(receipt.code,'shown');assert.equal(receipt.evidence.shown,'I heard you.');
   await until(()=>ownerLines.includes(`${f.data.name}: ${receipt.evidence.shown}`));
   await sleep(1000);check();
   checkpoint('privacy',{ownerLines,witnessLines,name:f.data.name,receipt});
   assert.deepEqual(helperLines(witnessLines,f.data.name),[],'helper speech reached a bystander');
   const all=await f.session.events({cursor});
   const clicks=bodyEvents(all.events,f.body).filter(e=>e.method==='mc.clicked'),heardEvents=bodyEvents(all.events,f.body).filter(e=>e.method==='mc.heard');
   const sent=rows(trace).filter(r=>r.direction==='out'&&r.message.method==='mc.reply'&&r.message.params?.body===f.body);
   const received=rows(trace).filter(r=>r.direction==='in'&&r.message.id===sent[0]?.message.id&&r.message.result);
   checkpoint('delivery',{all,clicks,heard:heardEvents,sent,received,receipt});
   const audited=await until(()=>rows(auditFile).slice(auditBaseline).find(r=>(r.id??r.action?.id)===sent[0].message.id));
   checkpoint('audit',{audited,receipt,matching:rows(auditFile).slice(auditBaseline).filter(r=>(r.id??r.action?.id)===sent[0].message.id)});
   assert.deepEqual(audited.result,receipt);
   assert.equal(rows(auditFile).slice(auditBaseline).filter(r=>(r.id??r.action?.id)===sent[0].message.id).length,1);
   const present=await f.r.run(`data get entity ${f.e.uuid} CustomName`);checkpoint('present',present);assert.match(present,/\[AI\] Pip/);
   views={wire:{product:true,foreignClicks:denied.filter(e=>e.method==='mc.clicked').length,foreignHeard:denied.filter(e=>e.method==='mc.heard').length,ownerClicks:clicks.length,ownerHeard:heardEvents.length,textActions:sent.length,shown:received.length,violations:f.c.violations.length},owner:{privateReply:ownerLines.includes(`${f.data.name}: ${receipt.evidence.shown}`),bystanderHelperLines:helperLines(witnessLines,f.data.name).length},server:{auditMatches:true,bodyPresent:/\[AI\] Pip/.test(present)}};
  }else{
   assert.equal(f.data.name,'[AI] Pip');
   const failures=[],metadata=[];
   const nameSnapshot=o=>{const e=o.entityByUuid(f.e.uuid);return e?{entityId:e.id,name:o.customName(e),nameVisible:e.metadata[3]??null}:null;};
   const visible=o=>{const e=o.entityByUuid(f.e.uuid);return e&&o.customName(e)==='[AI] Pip'&&e.metadata[3]===true;};
   await until(()=>visible(f.o)&&visible(witness));
   // Metadata slot 3 is CustomNameVisible in pinned vanilla Minecraft 1.21.8.
   // Watch every received update after acquisition, not merely an initial snapshot.
   for(const o of [f.o,witness]){
    const onMetadata=packet=>{if(packet.entityId===o.entityByUuid(f.e.uuid)?.id){metadata.push({observer:o===f.o?'owner':'witness',packet:structuredClone(packet)});if(!visible(o))failures.push('name/visibility changed');}};
    o.bot._client.on('entity_metadata',onMetadata);cleanup.push(()=>o.bot._client.off('entity_metadata',onMetadata));
   }
   const before=await f.r.run(`data get entity ${f.e.uuid} CustomName`),beforeVisible=await f.r.run(`data get entity ${f.e.uuid} CustomNameVisible`);
   checkpoint('name-before',{name:f.data.name,ownerSnapshot:nameSnapshot(f.o),witnessSnapshot:nameSnapshot(witness),ownerVisible:!!visible(f.o),witnessVisible:!!visible(witness),serverName:before,serverVisible:beforeVisible});
   assert.match(before,/\[AI\] Pip/);assert.match(beforeVisible,/: 1b$/);
   await sleep(1000);check();
   f.c.close();await f.c.whenClosed();
   const fresh=await new AgentSession().connect();cleanup.push(()=>fresh.close());
   const announced=await fresh.events({op:'body.appeared',wait_s:10});
   const same=announced.events.find(e=>e.params.body===f.body);checkpoint('reconnected',{announced,same:same??null,body:f.body,data:f.data});assert.ok(same);assert.equal(same.params.data.name,f.data.name);assert.deepEqual(same.params.data.owner,f.data.owner);
   await sleep(1000);check();
   const after=await f.r.run(`data get entity ${f.e.uuid} CustomName`),afterVisible=await f.r.run(`data get entity ${f.e.uuid} CustomNameVisible`);
   checkpoint('name-after',{ownerSnapshot:nameSnapshot(f.o),witnessSnapshot:nameSnapshot(witness),ownerVisible:!!visible(f.o),witnessVisible:!!visible(witness),failures,metadata,serverName:after,serverVisible:afterVisible});
   assert.match(after,/\[AI\] Pip/);assert.match(afterVisible,/: 1b$/);
   const text=rows(trace).filter(r=>r.direction==='out'&&['mc.reply','villager.say','menu.open'].includes(r.message.method));checkpoint('silent',{text,violations:fresh.connector.violations,fault:fresh.fault});assert.deepEqual(text,[]);
   assert.deepEqual(fresh.connector.violations,[]);assert.equal(fresh.fault,null);
   views={wire:{product:true,sameBody:same.params.body===f.body,name:same.params.data.name,textActions:text.length,violations:f.c.violations.length+fresh.connector.violations.length},owner:{name:f.o.customName(f.o.entityByUuid(f.e.uuid)),alwaysVisible:visible(f.o),bystanderVisible:visible(witness),reconnectVisible:visible(f.o)&&visible(witness)},server:{name:'[AI] Pip',alwaysVisible:/: 1b$/.test(beforeVisible)&&/: 1b$/.test(afterVisible),sameEntity:/\[AI\] Pip/.test(before)&&/\[AI\] Pip/.test(after)}};
  }
  checkpoint('health',{violations:f.c.violations,ownerError:f.o.lastError,witnessError:witness.lastError});
  assert.deepEqual(f.c.violations,[]);assert.equal(f.o.lastError,null);assert.equal(witness.lastError,null);check();
  return views;
 };
 return {async collect(step,{signal}){if(closed)throw Error('product observation closed');assert.ok(['wire','owner','server'].includes(step.view));preparation??=run(signal);const views=await preparation;signal.throwIfAborted();return views[step.view];},
  async close(){closed=true;try{await preparation;}catch{}const errors=[];for(const fn of cleanup.reverse()){try{await fn();}catch(e){errors.push(e);}}if(errors.length)throw new AggregateError(errors,'product observation cleanup failed');}};
}
