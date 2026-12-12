import test from 'node:test';
import assert from 'node:assert/strict';
import {createHudSync,hudLabel,voiceHudLabel,voiceHudMirror,truncateHud} from '../hud.mjs';
import {Sidecar} from '../sidecar.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('launcher RCON wiring publishes only normalized successful changes, including reconnect and repeated clear',async()=>{
  const source=readFileSync(new URL('../run.mjs',import.meta.url),'utf8');
  const start=source.indexOf('        if (!env.RCON_PORT || !env.RCON_PASSWORD)');
  const end=source.indexOf('\n      }) });',start);
  assert.ok(start>=0 && end>start);
  const sidecar=new Sidecar(), commands=[], body='h_pip';
  const context={sidecar,target:body,capture:()=>()=>true,env:{RCON_PORT:'25575',RCON_PASSWORD:'fixture'},
    createHudSync:options=>createHudSync({...options,debounceMs:0}),
    Rcon:{connect:async()=>({run:async command=>{commands.push(command);return '';},close(){}})}};
  const hud=vm.runInNewContext('(function(){\n'+source.slice(start,end)+'\n})()',context);
  try {
    hud.voiceHud({state:'listening',turn:'v'});await tick();await tick();
    hud.invalidate();hud.voiceHud({state:'listening',turn:'fresh'});await tick();await tick();
    hud.voiceHud({state:'clear',turn:'fresh'});await tick();await tick();
    await hud.close();
    const updates=sidecar.view.recent_events.filter(e=>e.type==='hud.update').map(e=>e.data);
    assert.deepEqual(updates.map(({text,source})=>({text,source})),[
      {text:'🎧 Listening…',source:'voice'}, {text:'',source:'clear'}]);
    assert.ok(updates.every(e=>Number.isFinite(Date.parse(e.at))));
    assert.equal(sidecar.view.status.hud,'');
    assert.ok(commands.filter(c=>c.endsWith(' clear')).length>=2);
  } finally {await hud.close();sidecar.close();}
});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(send=async()=>{}) {
  const sidecar=new Sidecar(), frames=[], timers=new Map();let seq=0;
  sidecar.clients.add({writableLength:0,write:frame=>{frames.push(frame);return true;},end(){}});
  const hud=createHudSync({body:'h_pip',send,onUpdate:data=>sidecar.emit('hud.update',data),
    schedule:(fn,ms)=>{timers.set(++seq,{fn,ms});return seq;},unschedule:id=>timers.delete(id)});
  const flush=async(ms=150)=>{for(const [id,timer] of [...timers])if(timer.ms===ms){timers.delete(id);timer.fn();}await tick();};
  const updates=()=>sidecar.view.recent_events.filter(e=>e.type==='hud.update').map(e=>e.data);
  return {sidecar,hud,frames,flush,updates};
}
const view=title=>({tasks:[{title,status:'active'}]});

test('HUD publishes successful displayed changes to status, retained events and SSE; identical ticks/reconnects dedupe',async()=>{
  let release;const commands=[];
  const f=fixture(async command=>{commands.push(command);if(commands.length===1)await new Promise(r=>release=r);});
  assert.equal(f.sidecar.snapshot().status.hud,'');
  f.hud.syncHud(view('Build tower'));await f.flush();assert.deepEqual(f.updates(),[]);
  release();await tick();assert.equal(f.sidecar.snapshot().status.hud,'⛏️ Build tower');
  assert.equal(f.updates()[0].source,'task');assert.ok(Number.isFinite(Date.parse(f.updates()[0].at)));
  assert.match(f.frames[0],/event: hud.update\ndata: /);
  for(let i=0;i<10;i++){f.hud.syncHud(view('Build tower'));await f.flush();}
  f.hud.invalidate();f.hud.syncHud(view('Build tower'));await f.flush();
  assert.equal(commands.length,2);assert.equal(f.updates().length,1);
  f.sidecar.emit('state.update',{status:{connected:true}});assert.equal(f.sidecar.snapshot().status.hud,'⛏️ Build tower');
  f.hud.voiceHud({state:'listening',turn:'v'});await tick();
  f.hud.voiceHud({state:'listening',turn:'v'});await tick();
  f.hud.voiceHud({state:'partial',text:'make it taller',turn:'v'});await tick();
  f.hud.syncHud(view('Build higher'));await f.flush();
  f.hud.admitTurn('v');await tick();
  f.hud.voiceHud({state:'partial',text:'late',turn:'v'});await tick();
  f.hud.syncHud({});await f.flush();await f.hud.close();
  assert.deepEqual(f.updates().map(({text,source})=>({text,source})),[
    {text:'⛏️ Build tower',source:'task'}, {text:'🎧 Listening…',source:'voice'},
    {text:'🎧 Listening: "make it taller"',source:'voice'}, {text:'⛏️ Build higher',source:'task'}, {text:'',source:'clear'},
  ]);
  assert.equal(f.sidecar.snapshot().status.hud,'');
});

test('failed sends never project success; retry, voice expiry and teardown publish in transport order',async()=>{
  let attempts=0;
  const f=fixture(async()=>{if(++attempts===1)throw Error('offline');});
  // Catch expected transport diagnostics without an unhandled rejection.
  // createHudSync defaults to a no-op diagnostic callback.
  f.hud.syncHud(view('Build'));await f.flush();assert.equal(f.updates().length,0);
  f.hud.syncHud(view('Build'));await f.flush();assert.equal(f.sidecar.view.status.hud,'⛏️ Build');
  f.hud.voiceHud({state:'sending',text:'tower'});await tick();
  await f.flush(3000);assert.equal(f.sidecar.view.status.hud,'⛏️ Build');
  await f.hud.close();assert.deepEqual(f.updates().map(x=>x.source),['task','voice','task','clear']);
});

test('formatted labels budget quotes/progress within 48, clean word boundaries and Unicode, never raw prompt fallback',()=>{
  assert.equal(truncateHud('Build a stone tower beside the river',22),'Build a stone tower…');
  assert.equal(truncateHud('Build a stone tower',13),'Build a…');
  assert.equal(truncateHud('Build a stone tower',14),'Build a stone…');
  for(const title of ['word '.repeat(60),'X'.repeat(100),'🌲'.repeat(60),'a'.repeat(46)+'🌲 more']) {
    for(const progress of [undefined,0,100]) {
      const label=hudLabel({tasks:[{title,status:'active',progress}]});
      assert.ok(label.length<=48,label);assert.equal(label.isWellFormed(),true);
      if(progress!==undefined)assert.ok(label.endsWith(` (${progress}%)`));
    }
    for(const state of ['partial','sending']) {
      const label=voiceHudLabel({state,text:title});
      assert.ok(label.length<=48,label);assert.equal(label.isWellFormed(),true);assert.ok(label.endsWith('"'));
    }
  }
  const prompt='Session rule: (1) Speak in first person. NEVER say coordinates. '+ 'Do this next. '.repeat(20);
  assert.equal(hudLabel({status:{busy:true,intent:prompt,activity:prompt},chat:[{role:'user',text:prompt}]}),'💭 Thinking…');
  assert.equal(hudLabel({tasks:[{description:prompt,status:'active'}]}),'💭 Thinking…');
});

test('Pip HUD reads Heard/Thinking for the internal "sending" wire state, never Sending',()=>{
  assert.equal(voiceHudLabel({state:'sending',text:'follow me'}),'💭 Heard: "follow me"');
  assert.equal(voiceHudLabel({state:'sending'}),'💭 Thinking…');
  assert.equal(voiceHudLabel({state:'listening'}),'🎧 Listening…');
  assert.equal(voiceHudLabel({state:'partial',text:'follow'}),'🎧 Listening: "follow"');
  // The wire/mirror state is unchanged for compatibility with existing clients.
  assert.equal(voiceHudMirror({state:'sending',turn:'t',text:'follow me'}).state,'sending');
  for(const text of ['follow me','']) assert.doesNotMatch(voiceHudLabel({state:'sending',text}),/Sending/);
});

test('Pip HUD sparkles only completion labels; a spoken reply under mood done stays verbatim',()=>{
  assert.equal(hudLabel({presence:{mood:'done',label:'Done! (12 blocks placed)'}}),'✨ Done! (12 blocks placed)');
  assert.equal(hudLabel({presence:{mood:'done',label:'I arrived beside you.'}}),'I arrived beside you.');
  assert.equal(hudLabel({presence:{mood:'working',label:'Placing blocks'}}),'⛏️ Placing blocks');
});
