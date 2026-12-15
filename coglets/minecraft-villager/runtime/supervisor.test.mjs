// All game receipts/presence below are explicit OFFLINE adapter fixtures, NOT
// Paper evidence. Every body, guest, assignment and native report is real.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {setImmediate as turn,setTimeout as sleep} from 'node:timers/promises';
import {performance} from 'node:perf_hooks';
import {VillageSupervisor,VILLAGERS} from './supervisor.mjs';
import {NativeBody} from './body.mjs';
import {endpoint,until} from '../../../connector/test/endpoint.mjs';
import {dialogue} from '../../../minds/village-director/dialogue.js';
const root=fileURLToPath(new URL('../',import.meta.url));

async function setup(t,model,change={}) {
  const temp=await mkdtemp(join(tmpdir(),'craftmax-supervisor-'));
  const cleanup={supervisor:null};
  let publication;const paused=new Set();
  t.after(async()=>{
    clearInterval(publication);
    if(cleanup.supervisor?.fault) {
      console.error('supervisor fault:',cleanup.supervisor.fault);
      console.error('native stderr:',await readFile(join(temp,'native-stderr'),'utf8').catch(()=>''));
    }
    await cleanup.supervisor?.close();await rm(temp,{recursive:true,force:true});
  });
  const e=await endpoint(t,{bodies:[],limits:{actions_per_s_connection:10000,actions_per_s_body:10000}});
  e.respond=(ws,m)=>{
    const result=m.method==='villager.move'?{status:'done',code:'arrived',note:'',evidence:{pos:m.params.args}}:
      m.method==='villager.look'?{status:'done',code:'looked',note:'',evidence:{}}:
        {status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}};
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
  };
  const now=change.observationNow??(()=>performance.now());
  const snapshots=new Map(VILLAGERS.map((alias,i)=>[`h_${alias}`,{
    generation:`authenticated-fixture-generation-${i}`,validUntil:now()+4900,
    location:{world:'offline-world',pos:{x:i,y:78,z:0}},
    players:[{id:'p_offline_owner',data_class:'minor',online:true,location:{world:'offline-world',pos:{x:0,y:78,z:0}}}],click:null}]));
  const events=[];let lose,wire;
  const observations={
    attach(connector,onLoss){
      wire=connector;lose=onLoss;
      const close=connector.close.bind(connector);
      connector.close=()=>{events.push('connection-fence');close();};
      return ()=>events.push('source-detached');
    },
    snapshot(body){return snapshots.get(body)??null;}
  };
  await writeFile(join(temp,'source'),await readFile(join(root,'src/lib.rs')));
  await writeFile(join(temp,'recipe'),'cargo build --offline --locked --release --target wasm32-wasip1');
  await writeFile(join(temp,'policy'),'offline supervisor qualification; real ABI guest; explicit fixture adapter only');
  const nativeBinary=resolve(process.env.CRAFTMAX_NATIVE_BODY??join(root,'local-runtime/target/debug/serve-body'));
  const wrapper=join(temp,'native-wrapper');
  const quote=s=>`'${s.replaceAll("'", "'\\''")}'`;
  await writeFile(wrapper,`#!/bin/sh\nprintf '%s\\n' "$$" >> ${quote(join(temp,'native-pids'))}\nexec ${quote(nativeBinary)} "$@" 2>> ${quote(join(temp,'native-stderr'))}\n`,{mode:0o700});
  const options={binary:wrapper,
    wasm:join(root,'target/wasm32-wasip1/release/craftmax_minecraft_villager.wasm'),
    sourceArchive:join(temp,'source'),recipe:join(temp,'recipe'),policy:join(temp,'policy'),stateDirectory:join(temp,'state'),
    textRoot:join(temp,'text'),endpoint:{url:e.config.url,token:e.config.token},route:'recorded-offline',
    villagers:VILLAGERS.map(alias=>({alias,body:`h_${alias}`,target:'offline-village',persona:join(root,`personas/${alias}.json`)})),
    observations,model,timeoutMs:90_000,...change};
  return {e,temp,options,snapshots,events,cleanup,now,lose:(error=Error('fixture authority lost'))=>lose(error),wire:()=>wire,
    // Synthetic adapter sampling, explicitly NOT a production freshness source.
    // Publishing is independent of native ticks, like a real authenticated feed.
    publish(){publication=setInterval(()=>{
      for(const [body,snap] of snapshots)if(!paused.has(body))snap.validUntil=now()+4900;
    },50);},pauseEvidence(...bodies){for(const body of bodies)paused.add(body);}};
}
async function launch(t,h) {
  let s;
  try { s=await VillageSupervisor.start(h.options); }
  catch(error) {
    console.error('native startup stderr:',await readFile(join(h.temp,'native-stderr'),'utf8').catch(()=>''));
    throw error;
  }
  h.cleanup.supervisor=s;
  // Native provisioning takes real time; this is an explicit new authenticated
  // fixture snapshot, not a production source refreshing stale observations.
  for(const snap of h.snapshots.values())snap.validUntil=h.now()+4900;
  h.publish();
  return s;
}
async function round(s,h) {
  if(h)for(const snap of h.snapshots.values())snap.validUntil=h.now()+4900;
  await s.tick();await turn();
}
function separate(h) {
  const original=structuredClone(h.snapshots);
  for(const [i,s] of [...h.snapshots.values()].entries()) {
    s.location.pos.x=i*40;s.players[0].location.pos.x=i*40;
  }
  return ()=>{for(const [body,s] of original)h.snapshots.set(body,s);};
}

test('provisioning fails closed without an authenticated observation capability or five unique bodies',async t=>{
  const h=await setup(t,()=>({landmark:1,line:null}));
  await assert.rejects(VillageSupervisor.start({...h.options,observations:undefined}),/trusted observation/);
  const villagers=structuredClone(h.options.villagers);villagers[1].body=villagers[0].body;
  await assert.rejects(VillageSupervisor.start({...h.options,villagers}),/isolated/);
  assert.equal(h.e.connections,0);
  await assert.rejects(VillageSupervisor.start({...h.options,
    observations:{snapshot:()=>null,attach:(_client,onLoss)=>{onLoss(Error('revoked before connect'));return ()=>{};}}}),/attachment/);
  assert.equal(h.e.connections,0);
});

test('five actual WASM children share one Surface connection, complete native work and hear only finite confirmed ambient speech',async t=>{
  const requests=[],counts=new Map();
  const h=await setup(t,({alias,request})=>{
    requests.push({alias,request});const count=counts.get(alias)??0;counts.set(alias,count+1);
    return count===0?{landmark:count%2,line:['forge','bread','books','herbs','square'][VILLAGERS.indexOf(alias)]}:new Promise(()=>{});
  });
  const s=await launch(t,h);
  assert.equal(h.e.connections,1);assert.equal(s.identities.length,5);
  assert.equal(new Set(s.identities.flatMap(e=>[e.config.coglet,e.config.executor])).size,10);
  const identities=s.identities;identities[0].config.body='h_foreign';assert.equal(s.identities[0].config.body,'h_tavi');
  const restore=separate(h);await round(s,h);restore();
  for(let i=0;i<8;i++)await round(s,h);
  assert.equal(s.fault,null);
  assert.equal(h.e.applications.filter(m=>m.method==='villager.say_local').length,5);
  assert.equal(h.e.applications.some(m=>m.method==='villager.say'),false);
  for(const alias of VILLAGERS) {
    const body=`h_${alias}`;
    assert.ok(h.e.applications.some(m=>m.method==='villager.look'&&m.params.body===body),`${alias} independently faces authenticated siblings`);
    const prompts=requests.filter(r=>r.alias===alias).map(r=>JSON.stringify(r.request));
    assert.ok(prompts.some(p=>p.includes('h_')&&p.includes('heard')),`${alias} sees authenticated siblings`);
    assert.ok(prompts.some(p=>/h_(tavi|mira|ada|cora|oren) (forge|bread|books|herbs|square)/.test(p)),`${alias} hears finite confirmed dialogue`);
    assert.ok(prompts.every(p=>!p.includes('p_offline_owner')&&!p.includes('authenticated-fixture-generation')), 'no player or custody in model memory');
    for(const path of ['guest/runtime.wal','work/origin.db','work/executor.db'])
      assert.ok((await stat(join(h.temp,'state',alias,path))).size>0,`${alias}/${path}`);
  }
  await s.close();assert.equal(s.active,false);assert.equal(s.fault,null);
  await assert.rejects(s.tick(),/closed/);
});

for(const expire of [false,true])test(`private ${expire?'expired':'current'} click at dispatch; private receipt never enters sibling memory`,async t=>{
  let release;
  const held=new Promise(resolve=>{release=resolve;});const requests=[];
  let taviRequests=0;
  // Freeze ONLY the trusted observation clock. Native IPC/work deadlines and
  // real WAMR/WorkRouter execution remain on their original monotonic clock.
  let authorityTime=performance.now();
  const h=await setup(t,async ({alias,request})=>{
    requests.push({alias,request});
    if(alias==='tavi' && taviRequests++===0)return held;
    return new Promise(()=>{});
  },{observationNow:()=>authorityTime});
  const s=await launch(t,h);
  const restore=separate(h);await round(s,h);restore();
  const snap=h.snapshots.get('h_tavi');snap.click={player:'p_offline_owner',token:'authenticated-click-fixture',validUntil:h.now()+100};
  let selectedPrivate=0;
  const exchange=NativeBody.prototype.exchange;
  NativeBody.prototype.exchange=async function(message){
    const output=await exchange.call(this,message);
    if(this.config?.alias==='coglet:tavi'&&output.assigned?.some(a=>a.kind==='minecraft.villager.say')) {
      selectedPrivate++;
      if(expire) {
        // Expire AFTER the real guest selects private speech, BEFORE last-hop
        // admission. Renew only body evidence; never renew the issued click.
        authorityTime=snap.click.validUntil+1;
        for(const sample of h.snapshots.values())sample.validUntil=h.now()+4900;
      }
    }
    return output;
  };
  t.after(()=>{NativeBody.prototype.exchange=exchange;});
  release({landmark:0,line:'welcome'});await turn();
  for(let i=0;i<3;i++)await round(s,h);
  assert.equal(selectedPrivate,1,'real guest selected one private request');
  assert.equal(s.fault,null);
  const privateSays=h.e.applications.filter(m=>m.method==='villager.say');assert.equal(privateSays.length,expire?0:1);
  assert.equal(h.e.applications.filter(m=>m.method==='villager.say_local').length,0,'no ambient replacement');
  if(!expire) {
    assert.equal(privateSays[0].params.args.click,'authenticated-click-fixture');
    assert.equal(privateSays[0].params.args.player,'p_offline_owner');
  }
  assert.ok(requests.filter(r=>r.alias!=='tavi').every(r=>!JSON.stringify(r.request).includes('h_tavi welcome')));
  assert.ok(requests.every(r=>!JSON.stringify(r.request).includes('authenticated-click-fixture')));
});

test('observation loss synchronously fences shared socket before every child stop; late model output has no authority',async t=>{
  let release;const held=new Promise(resolve=>{release=resolve;});
  const h=await setup(t,()=>held);const s=await launch(t,h);
  const original=NativeBody.prototype.close;
  NativeBody.prototype.close=function(){h.events.push('native-stop');return original.call(this);};
  t.after(()=>{NativeBody.prototype.close=original;});
  await round(s,h);const before=h.e.applications.length;
  h.lose();
  assert.equal(h.wire().closing,true);assert.equal(s.active,false);assert.equal(h.events[0],'connection-fence');
  release({landmark:1,line:'welcome'});await s.close();await turn();
  assert.equal(h.events.filter(e=>e==='native-stop').length,5);
  assert.ok(h.events.indexOf('connection-fence')<h.events.indexOf('native-stop'));
  assert.equal(h.e.applications.length,before);
  await assert.rejects(s.tick(),/authority lost/);
});

test('missing/changed/stale authenticated observation cannot be replaced with configured spawn coordinates',async t=>{
  const h=await setup(t,()=>({landmark:1,line:null}));const s=await launch(t,h);
  await round(s,h);const before=h.e.applications.length;
  h.snapshots.get('h_mira').generation='replacement';
  await s.tick().catch(()=>{});await s.close();
  assert.equal(s.active,false);assert.match(s.fault.message,/observation/);
  // Other bodies can have real earlier look receipts, but no movement plan can
  // cross the synchronously latched connection fence on this round.
  assert.equal(h.e.applications.filter(m=>m.method==='villager.move').length,0);
  assert.ok(h.e.applications.length>=before);
});

test('adapter disconnect fences idle native children without waiting for a model',async t=>{
  const h=await setup(t,()=>new Promise(()=>{}));const s=await launch(t,h);await round(s,h);
  h.e.latest.terminate();await until(()=>!s.active);await s.close();
  assert.match(s.fault.message,/adapter connection lost/);assert.equal(h.wire().closing,true);
});

test('independent WASM-selected landmark moves traverse Surface and native reports',async t=>{
  const counts=new Map();
  const h=await setup(t,({alias})=>{
    const n=counts.get(alias)??0;counts.set(alias,n+1);
    return n===0?{landmark:1,line:null}:new Promise(()=>{});
  });
  const s=await launch(t,h);separate(h);
  await round(s,h);await round(s,h);
  const moves=h.e.applications.filter(m=>m.method==='villager.move');assert.equal(moves.length,5);
  for(const identity of s.identities) {
    const move=moves.find(m=>m.params.body===identity.body);assert.ok(move);
    assert.deepEqual(move.params.args,identity.config.landmarks[1]);
  }
  assert.equal(s.fault,null);await s.close();assert.equal(s.fault,null);
});

test('reply segments keep lifetime effect IDs unique across recurring nearby looks and model plans',async t=>{
  // RED with the former fixed seed=17: second round aborts on a duplicate
  // native look effect ID. No guest/assignment IDs are rewritten by the parent.
  const counts=new Map();
  const h=await setup(t,({alias})=>{
    const n=counts.get(alias)??0;counts.set(alias,n+1);
    return {landmark:n%2,line:null};
  });const s=await launch(t,h);
  for(let i=0;i<8;i++)await round(s,h);
  assert.equal(s.fault,null);assert.equal(s.active,true);
  for(const alias of VILLAGERS) {
    assert.ok(counts.get(alias)>=3,`${alias} continued after multiple reply segments`);
    assert.ok(h.e.applications.filter(m=>m.method==='villager.look'&&m.params.body===`h_${alias}`).length>=3);
    assert.ok(h.e.applications.some(m=>m.method==='villager.move'&&m.params.body===`h_${alias}`));
  }
  assert.equal(new Set(h.e.applications.map(m=>m.id)).size,h.e.applications.length);
  await s.close();assert.equal(s.active,false);assert.equal(s.fault,null);
});

test('observation watchdog fences a held native tick before release and cannot be renewed by another body',async t=>{
  const h=await setup(t,()=>new Promise(()=>{}));const s=await launch(t,h);
  const original=NativeBody.prototype.exchange;
  let release,entered=false;
  const held=new Promise(resolve=>{release=resolve;});
  NativeBody.prototype.exchange=async function(value){
    if(value.op==='tick'&&this.config.body==='h_tavi') {
      entered=true;await held;
    }
    return original.call(this,value);
  };
  t.after(()=>{NativeBody.prototype.exchange=original;release();});
  // New evidence may renew the SAME body even while the Tavi future is held.
  h.snapshots.get('h_mira').validUntil=performance.now()+400;
  const tick=s.tick();const settled=tick.catch(()=>{});
  await until(()=>entered);
  await sleep(700);assert.equal(s.active,true);
  // Now only Mira stops publishing. Continued evidence for every other body
  // must not postpone Mira's independent authority fence.
  h.pauseEvidence('h_mira');
  h.snapshots.get('h_mira').validUntil=performance.now()+300;
  await until(()=>!s.active);
  assert.equal(h.wire().closing,true);
  assert.match(s.fault.message,/observation expired/);
  assert.equal(h.events[0],'connection-fence');
  assert.equal(h.e.applications.some(m=>m.method==='villager.move'),false);
  h.snapshots.get('h_mira').validUntil=performance.now()+4900;
  await assert.rejects(s.tick(),/observation expired/); // late evidence cannot revive
  release();await settled;await s.close();
});

test('observation watchdog fences while a physical move receipt is held',async t=>{
  const h=await setup(t,()=>({landmark:1,line:null}));const s=await launch(t,h);separate(h);
  await round(s,h);
  const respond=h.e.respond;let held=false;
  h.e.respond=(ws,m)=>{
    if(m.method==='villager.move'){held=true;return;}
    respond(ws,m);
  };
  // Admit the work first, then stop fresh evidence while its physical receipt
  // is pending; do not race the native packaging/assignment CPU time.
  const tick=s.tick().catch(()=>{});
  await until(()=>held,10000);
  h.pauseEvidence(...[...h.snapshots.keys()]);
  for(const snap of h.snapshots.values())snap.validUntil=performance.now()+400;
  await until(()=>!s.active);
  assert.equal(h.wire().closing,true);assert.match(s.fault.message,/observation expired/);
  await tick;await s.close();
});

test('actual SIGKILL of one owned native body fences the connection and reaps all other owned children',async t=>{
  const h=await setup(t,()=>new Promise(()=>{}));const s=await launch(t,h);
  const pids=(await readFile(join(h.temp,'native-pids'),'utf8')).trim().split('\n').map(Number);
  assert.equal(pids.length,5);assert.ok(pids.every(Number.isSafeInteger));
  process.kill(pids[0],'SIGKILL');await until(()=>!s.active);await s.close();
  assert.equal(h.wire().closing,true);assert.match(s.fault.message,/native body/);
  for(const pid of pids)assert.throws(()=>process.kill(pid,0),{code:'ESRCH'});
});
// Closing fences physical admission immediately but can drain a native reply.
test('shutdown drains a held native reply after physical fence without dispatch or false clean exit',async t=>{
  const h=await setup(t,()=>new Promise(()=>{}));const s=await launch(t,h);
  const original=NativeBody.prototype.exchange;let release,entered=false;
  const held=new Promise(resolve=>{release=resolve;});
  NativeBody.prototype.exchange=async function(value){
    if(value.op==='tick'&&this.config.body==='h_tavi'){entered=true;await held;}
    return original.call(this,value);
  };
  t.after(()=>{NativeBody.prototype.exchange=original;release();});
  const tick=s.tick();await until(()=>entered);
  const closing=s.close();
  assert.equal(h.wire().closing,true);assert.equal(h.events[0],'connection-fence');
  release();await tick;await closing;
  assert.equal(s.fault,null);assert.equal(s.active,false);
  assert.equal(h.e.applications.length,0);
});
test('voice queued behind an older model turn reaches only the addressed real guest after a delayed round',async t=>{
  let authorityTime=performance.now();const requests=[];
  const h=await setup(t,({alias,request})=>{requests.push({alias,request});return new Promise(()=>{});},
    {observationNow:()=>authorityTime});
  for(const sample of h.snapshots.values())sample.players[0].data_class='adult';
  const s=await launch(t,h);await round(s,h);
  const before=requests.length;
  assert.equal(s.addressVoice({body:'h_tavi',player:'p_offline_owner',text:'hello forge'}).status,'accepted');
  // More than the former two-second queue lifetime, while real source evidence
  // stays continuous. Pending model futures do not confer physical authority.
  authorityTime+=3000;
  for(const sample of h.snapshots.values())sample.validUntil=authorityTime+4900;
  await round(s,h);await turn();
  const voice=requests.slice(before).filter(r=>JSON.stringify(r.request).includes('hello forge'));
  assert.equal(voice.length,1);assert.equal(voice[0].alias,'tavi');
  assert.equal(JSON.stringify(voice[0].request).includes('p_offline_owner'),false);
  await s.close();assert.equal(s.fault,null);
});
