import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {HelperRuntime, HelperMemory, memoryForReader, failureLessons} from '../memory/index.js';
import {privacyTags, canRead} from '../memory/privacy.js';
import {reflectFailure, projectReflections, REFLECTION_BYTES} from '../memory/reflections.js';
import {StorageSession, storageRequest} from '../memory/storage.js';
import {promptInput} from '../instructions/observations.js';
import {VillageDirector} from '../village-director/index.js';
const authorId='p_alice', reader={readerId:authorId};
const pos={x:11,y:64,z:7}, other={x:2,y:64,z:1};
const tags={authorId,visibility:'owner_private'};
const tmp=t=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'memory-privacy-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;};
const lesson=(metadata=tags)=>({pos,code:'no_path',occurrences:2,...metadata});
const snapshot=metadata=>({places:{stash:{...pos,...metadata}},notes:[{key:'material',value:'minecraft:diamond_block',...metadata}],reflections:[lesson(metadata)]});
const empty={places:{},notes:[]};

test('private facts and lessons are readable only by author, never delegates, co-owners, villagers or anonymous readers',()=>{
  const s=snapshot(tags);
  assert.deepEqual(memoryForReader(s,reader),{places:{stash:pos},notes:[{key:'material',value:'minecraft:diamond_block'}]});
  assert.equal(failureLessons(s,reader).length,1);
  for(const r of [undefined,null,{}, {readerId:'alice'}, {readerId:'p_delegate',delegateOf:authorId,ownerId:authorId,plotIds:['home'],villageIds:['town']},
    {readerId:'p_bystander'},{readerId:'p_villager'}]) {
    assert.deepEqual(memoryForReader(s,r),empty);
    assert.deepEqual(failureLessons(s,r),[]);
  }
});

test('missing, malformed and incomplete visibility fail closed, including persisted legacy authorless rows',()=>{
  for(const visibility of [undefined,null,'',false,0,[],['plot_shared'],['village_public'],{},'OWNER_PRIVATE','public','plot_shared','village_public']) {
    const metadata={authorId,visibility};
    assert.equal(privacyTags(metadata).visibility,'owner_private');
    assert.equal(canRead(metadata,reader),true);
    assert.equal(canRead(metadata,{readerId:'p_delegate',plotIds:['home'],villageIds:['town']}),false);
    assert.deepEqual(memoryForReader(snapshot(metadata),{readerId:'p_delegate'}),empty);
    assert.equal(failureLessons(snapshot(metadata),{readerId:'p_delegate'}).length,0);
  }
  for(const visibility of [['plot_shared'],['village_public'],{toString:()=> 'plot_shared'}]) {
    const metadata={authorId,visibility,plotId:'home',villageId:'town'};
    assert.equal(privacyTags(metadata).visibility,'owner_private');
    assert.equal(canRead(metadata,{readerId:'p_delegate',plotIds:['home'],villageIds:['town']}),false);
  }
  for(const bad of [undefined,null,'alice','p_','p_a b',{},[]]) {
    const s=snapshot({authorId:bad,visibility:'village_public',villageId:'town'});
    assert.deepEqual(memoryForReader(s,{readerId:'p_delegate',villageIds:['town']}),empty);
    assert.deepEqual(failureLessons(s,{readerId:'p_delegate',villageIds:['town']}),[]);
  }
});

test('shared facts need an authenticated reader and exact plot/village membership; delegation grants nothing',()=>{
  for(const [visibility,key,list] of [['plot_shared','plotId','plotIds'],['village_public','villageId','villageIds']]) {
    const s=snapshot({authorId,visibility,[key]:'scope_a'});
    assert.equal(Object.keys(memoryForReader(s,{readerId:'p_bob',[list]:['scope_a']}).places).length,1);
    assert.equal(failureLessons(s,{readerId:'p_bob',[list]:['scope_a']}).length,1);
    for(const r of [{[list]:['scope_a']},{readerId:'p_bob',[list]:['scope_b']},{readerId:'p_bob',delegateOf:authorId},
      {readerId:'p_bob',[list]:'scope_a'},{readerId:'p_bob',plotMember:true,villageMember:true}])
      assert.deepEqual(memoryForReader(s,r),empty);
  }
});

test('shared authors need current exact membership across facts, lessons and prompt boundaries',t=>{
  for(const [visibility,key,list] of [['plot_shared','plotId','plotIds'],['village_public','villageId','villageIds']]) {
    const metadata={authorId,visibility,[key]:'scope_a'}, s=snapshot(metadata);
    const store=new HelperMemory(tmp(t),'h');store.save({...store.load(),...s});
    const loaded=store.load();
    const event={body:'h',payload:{id:'i',line:'put it in stash',looking_at:{...other,block:'minecraft:chest'}}};
    for(const r of [reader,{...reader,[list]:[]},{...reader,[list]:['scope_b']},{...reader,[list]:'scope_a'}]) {
      assert.equal(canRead(metadata,r),false);
      assert.deepEqual(memoryForReader(loaded,r),empty);
      assert.deepEqual(failureLessons(loaded,r),[]);
      assert.deepEqual(promptInput({line:'move stash',named_places:loaded.places,...r}).named_places,{});
      assert.deepEqual(JSON.parse(storageRequest(event,loaded,r).payload.prompt).input.named_places,{});
    }
    const member={...reader,[list]:['scope_a']};
    assert.equal(canRead(metadata,member),true);
    assert.deepEqual(memoryForReader(loaded,member).places,{stash:pos});
    assert.equal(failureLessons(loaded,member).length,1);
    assert.deepEqual(promptInput({line:'move stash',named_places:loaded.places,...member}).named_places,{stash:pos});
    assert.deepEqual(JSON.parse(storageRequest(event,loaded,member).payload.prompt).input.named_places,{stash:pos});
  }
});

test('save/load sanitize only typed facts and tags; missing authors are quarantined, never adopted',t=>{
  const root=tmp(t), store=new HelperMemory(root,'h'), s=store.load();
  const prose='RAW_SIGN_BOOK_ENTITY_CHAT';
  s.places={stash:{...pos,...tags,sign:prose},legacy:other};
  s.notes=[{key:'reply-style',value:'brief',...tags,raw:prose},{key:'chat',value:prose}];
  s.reflections=[{...lesson(),raw:prose,constraint:prose}];
  store.save(s);
  const loaded=new HelperMemory(root,'h').load();
  assert.deepEqual(loaded.places.stash,{...pos,...tags});
  assert.deepEqual(loaded.places.legacy,{...other,authorId:null,visibility:'owner_private'});
  assert.deepEqual(memoryForReader(loaded,reader).places,{stash:pos});
  assert.equal(JSON.stringify(loaded).includes(prose),false);
  for(const entry of fs.readdirSync(store.directory,{withFileTypes:true}).filter(e=>e.isDirectory()))
    for(const name of fs.readdirSync(path.join(store.directory,entry.name)))
      assert.equal(fs.readFileSync(path.join(store.directory,entry.name,name),'utf8').includes(prose),false);
  // Read old on-disk data through the same positive projection, without a save.
  const current=JSON.parse(fs.readFileSync(path.join(store.directory,'CURRENT')));
  fs.writeFileSync(path.join(store.directory,current,'places.json'),JSON.stringify({stash:{...pos,authorId,visibility:'public',raw:prose}}));
  assert.deepEqual(memoryForReader(store.load(),{readerId:'p_delegate'}),empty);
  assert.deepEqual(store.load().places.stash,{...pos,...tags});
});

test('runtime writes require author identity; reads and named-place grounding require explicit reader identity',t=>{
  const root=tmp(t), rt=new HelperRuntime(root,'h',{authorId});
  rt.rememberPlace('stash',pos);rt.rememberPreference('reply-style','brief');
  assert.deepEqual(rt.snapshot().places.stash,{...pos,...tags});
  assert.deepEqual(new HelperRuntime(root,'h').readMemory(),empty);
  assert.throws(()=>new HelperRuntime(tmp(t),'other').rememberPlace('stash',pos),/author/);
  const e={kind:'job.start',body:'h',payload:{id:'j',kind:'move-block',params:{from:other,to:'stash',block:'minecraft:stone'}}};
  const before=rt.snapshot();
  for(const r of [undefined,{readerId:'p_delegate',delegateOf:authorId}]) {
    assert.throws(()=>rt.accept(e,r),/unknown named place/);assert.deepEqual(rt.snapshot(),before);
  }
  assert.deepEqual(rt.accept(e,reader).core.job.params.to,pos);
});

test('storage model boundary filters before positive prompt projection, even when delegate names a private alias',()=>{
  const e={body:'h',payload:{id:'i',line:'put it in stash',looking_at:{...other,block:'minecraft:chest'}}};
  const s=snapshot(tags);
  const request=r=>JSON.parse(storageRequest(e,s,r).payload.prompt).input;
  assert.deepEqual(request(reader).named_places,{stash:pos});
  for(const r of [undefined,{readerId:'p_delegate',delegateOf:authorId,plotIds:['home']},{readerId:'p_bystander'}]) {
    const input=request(r);
    assert.deepEqual(input.named_places,{});
    assert.equal(JSON.stringify(input).includes('"x":11'),false);
    assert.equal(JSON.stringify(input).includes('diamond_block'),false);
  }
});

test('general instruction prompt checks the reader before stripping privacy tags',()=>{
  const input={line:'move stash',named_places:snapshot(tags).places};
  assert.deepEqual(promptInput({...input,...reader}).named_places,{stash:pos});
  for(const r of [{},{readerId:'p_delegate',delegateOf:authorId},{readerId:'p_bystander'}])
    assert.deepEqual(promptInput({...input,...r}).named_places,{});
  assert.deepEqual(promptInput({...input,readerId:'p_delegate',named_places:{stash:{...pos,authorId,visibility:'invalid'}}}).named_places,{});
});

test('storage session refuses another author private fact before model dispatch, and stores authenticated author tags',async t=>{
  const context={claim:{min:{x:0,y:60,z:0},max:{x:20,y:80,z:20}},capabilities:['haul']};
  const s=new StorageSession(tmp(t),'h',authorId,context);
  s.runtime.rememberPlace('stash',pos,{authorId:'p_bob'});
  let calls=0;
  const e={kind:'owner.instruction',body:'h',payload:{id:'i',player:authorId,line:'put it in stash',looking_at:{...other,block:'minecraft:chest'}}};
  assert.equal((await s.accept(e,{dispatch:()=>{calls++;throw Error('private leak');}})).type,'decline');
  assert.equal(calls,0);
  e.payload.line="that's my storage chest";
  assert.equal((await s.accept(e,{dispatch:async()=>({payload:{reply:{type:'remember',name:'storage',authorId:'p_bob',visibility:'village_public'}}})})).type,'remembered');
  assert.deepEqual(s.runtime.snapshot().places.storage,{...other,...tags});
});

test('actual anonymous village ambient turn cannot ingest durable owner facts or world-text canaries',async t=>{
  const privateAlias='private_stash_canary', raw='PRIVATE_BOOK_SIGN_CANARY';
  const rt=new HelperRuntime(tmp(t),'h_tavi',{authorId});
  rt.rememberPlace(privateAlias,pos);rt.rememberPreference('material','minecraft:diamond_block');
  assert.deepEqual(rt.readMemory(),empty);
  const prompts=[],spoken=[];
  const director=new VillageDirector({
    villagers:[{id:'h_tavi',name:'Tavi',x:0,y:78,z:0},{id:'h_mira',name:'Mira',x:2,y:78,z:0}],
    now:()=>0,
    act:async()=>({result:{status:'done'}}),
    port:{dispatch:async a=>{prompts.push(a.payload.prompt);return {payload:{reply:{line:'build'}}};}},
    speak:async(id,text)=>{spoken.push(text);return {result:{status:'done',evidence:{shown:text}}};},
  });
  director.setOnlinePlayers(1);
  t.after(()=>director.close());
  // Ambient observation classification has no authority to ingest owner memory.
  director.observe({method:'mc.state',params:{seq:1,body:'h_other',data:{near:[{block:'minecraft:oak_planks',text:raw,name:privateAlias}]}}});
  director.tick();await director.idle();
  assert.equal(prompts.length,1);
  assert.equal(spoken.length,1);
  for(const canary of [privateAlias,raw,'diamond_block','"x":11'])
    assert.equal(JSON.stringify({prompts,spoken}).includes(canary),false,canary);
  assert.ok(JSON.parse(prompts[0]).memory.some(row=>row.value==='building work nearby'));
});

test('reflection consolidation never promotes visibility or mixes authors/scopes, and remains byte bounded',()=>{
  const e={kind:'mc.result',correlation_id:'a',payload:{status:'failed',code:'no_path'}};
  const a={kind:'mc.goto',correlation_id:'a',payload:pos};
  let rows=reflectFailure([],e,a,tags);
  rows=reflectFailure(rows,e,a,{authorId:'p_bob',visibility:'village_public',villageId:'town'});
  rows=reflectFailure(rows,e,a,tags);
  assert.equal(rows.length,2);assert.equal(rows.find(r=>r.authorId===authorId).occurrences,2);
  assert.deepEqual(failureLessons({reflections:rows},{readerId:'p_bob',villageIds:['town']}),[]);
  rows=reflectFailure(rows,e,a,{...tags,visibility:'plot_shared',plotId:'one'});
  rows=reflectFailure(rows,e,a,{...tags,visibility:'plot_shared',plotId:'two'});
  assert.equal(rows.length,4);
  const long=projectReflections(Array.from({length:16},()=>({...lesson(),authorId:'p_'+ 'a'.repeat(125),visibility:'village_public',villageId:'v'.repeat(128)})));
  assert.ok(Buffer.byteLength(JSON.stringify(long)+'\n')<=REFLECTION_BYTES);
  assert.ok(long.length>0);
});
