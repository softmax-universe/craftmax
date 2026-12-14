import test from 'node:test';
import assert from 'node:assert/strict';
import {createHudSync,hudLabel,voiceHudLabel} from '../hud.mjs';
import {createFacePresence} from '../face-presence.mjs';
export const tick=()=>new Promise(resolve=>setImmediate(resolve));
export function clock(){let time=0,seq=0;const timers=new Map();return {
  schedule:(fn,ms)=>{timers.set(++seq,{fn,at:time+ms});return seq;},unschedule:id=>timers.delete(id),
  async advance(ms){time+=ms;for(const [id,v] of [...timers])if(v.at<=time){timers.delete(id);v.fn();}await tick();},timers,
};}

test('transient HUD errors retain explicit listening support for the next voice update',async()=>{
  const commands=[],errors=[];
  let fail=true;
  const hud=createHudSync({body:'h_pip',supportsMood:true,onError:e=>errors.push(e),send:async c=>{
    commands.push(c);if(fail){fail=false;throw Error('HUD sync failed: connection reset');}
  }});
  hud.voiceHud({state:'listening',turn:'retry'});await tick();
  assert.equal(errors.length,1);assert.equal(commands.length,1);
  hud.voiceHud({state:'partial',turn:'retry',text:'Build here'});await tick();
  assert.equal(commands.at(-1),'helper hud h_pip --mood listening 🎙️ Build here ▌');
  await hud.close();
});

test('S8: helper thinking, building, moving, done and idle NEVER own the action bar',async()=>{
  const c=clock(),commands=[],face=createFacePresence();
  const hud=createHudSync({body:'h_pip',send:async x=>commands.push(x),...c});
  const events=[['objective',{id:'tower'}],['action.start',{op:'mc.build'}],['action.start',{op:'mc.goto'}],['loop.activity',{status:'done'}],['reset',{}]];
  for(const [type,data] of events){
    const view={presence:face.consume(type,data),status:{busy:true},tasks:[{title:'Building tower',status:'working'}]};
    assert.equal(hudLabel(view),'');hud.syncHud(view);await c.advance(150);
  }
  assert.deepEqual(commands,['helper hud h_pip clear']);
  hud.voiceHud({state:'listening',turn:'one'});await tick();
  assert.equal(commands.at(-1),'helper hud h_pip 🎙️ ▌');
  for(const label of ['Thinking…','Building…','Moving…','waiting for orders']){
    hud.syncHud({presence:{mood:'working',label}});await c.advance(150);
    assert.equal(commands.at(-1),'helper hud h_pip 🎙️ ▌');
  }
  await hud.close();assert.equal(c.timers.size,0);
});

test('S8: PTT listening -> partial -> final -> blank, with no helper fallback or admission flash',async()=>{
  for(const state of ['sending','final','sent']){
    const c=clock(),commands=[];
    const hud=createHudSync({body:'h_pip',send:async x=>commands.push(x),...c});
    hud.voiceHud({state:'listening',turn:'one'});await tick();
    hud.voiceHud({state:'partial',turn:'one',text:'build a'});await tick();
    hud.voiceHud({state,turn:'one',text:'build a tower'});await tick();
    hud.admitTurn('one','build a tower');hud.voiceHud({state:'clear',turn:'one'});
    hud.syncHud({presence:{label:'Thinking…',mood:'thinking'}});
    await c.advance(3499);assert.equal(commands.at(-1),'helper hud h_pip 🎙️ build a tower');
    await c.advance(1);assert.equal(commands.at(-1),'helper hud h_pip clear');
    assert.deepEqual(commands,['helper hud h_pip 🎙️ ▌','helper hud h_pip 🎙️ build a ▌','helper hud h_pip 🎙️ build a tower','helper hud h_pip clear']);
    await hud.close();
  }
});

test('empty PCM sending stays visible and accepts final subtitles for the default 3.5s TTL',async()=>{
  const c=clock(),commands=[];
  const hud=createHudSync({body:'h_pip',helper:'Pip',send:async x=>commands.push(x),...c});
  hud.voiceHud({state:'listening',turn:'pcm'});await tick();
  hud.voiceHud({state:'sending',turn:'pcm',text:''});await tick();
  assert.equal(voiceHudLabel({state:'sending',text:'',helper:'Pip'}),'🎙️ [->Pip] …');
  assert.equal(commands.at(-1),'helper hud h_pip 🎙️ [->Pip] …');
  await c.advance(1000);
  hud.voiceHud({state:'final',turn:'pcm',text:'Come here Pip.'});await tick();
  assert.equal(commands.at(-1),'helper hud h_pip 🎙️ [->Pip] Come here Pip.');
  await c.advance(3499);assert.ok(!commands.some(x=>x.endsWith(' clear')));
  await c.advance(1);assert.equal(commands.at(-1),'helper hud h_pip clear');
  await hud.close();
});

test('retired turns never resurrect on late admission, but final admission may correct preview',async()=>{
  for(const retire of ['clear','expiry','invalidate']){
    const c=clock(),commands=[],hud=createHudSync({body:'h_pip',send:async x=>commands.push(x),...c});
    hud.voiceHud({state:'listening',turn:'old'});await tick();
    if(retire==='clear')hud.voiceHud({state:'clear',turn:'old'});
    else if(retire==='expiry')await c.advance(3000);
    else {hud.invalidate();hud.syncHud({});await c.advance(150);}
    await tick();hud.admitTurn('old','late words');await tick();assert.ok(!commands.some(x=>x.includes('late words')));await hud.close();
  }
  const c=clock(),commands=[],hud=createHudSync({body:'h_pip',send:async x=>commands.push(x),...c});
  hud.voiceHud({state:'sending',turn:'new',text:'preview'});await tick();
  hud.voiceHud({state:'clear',turn:'new'});hud.admitTurn('new','corrected words');await tick();
  assert.match(commands.at(-1),/corrected words$/);await c.advance(3500);assert.match(commands.at(-1),/ clear$/);await hud.close();
});

test('failed subtitle retries unchanged text without another event and preserves the RCON error',async()=>{
  const c=clock(),commands=[],errors=[],updates=[];let fail=true;
  const hud=createHudSync({body:'h_pip',...c,onError:e=>errors.push(e.message),onUpdate:x=>updates.push(x),
    send:async command=>{commands.push(command);if(fail){fail=false;throw Error('RCON connection reset');}}});
  hud.voiceHud({state:'partial',turn:'one',text:'Destroy this tree'});await tick();
  assert.deepEqual(errors,['RCON connection reset']);assert.equal(updates.length,0);
  await c.advance(149);assert.equal(commands.length,1);
  await c.advance(1);assert.equal(commands.length,2);assert.equal(commands[0],commands[1]);
  assert.equal(updates.length,1);await hud.close();assert.equal(c.timers.size,0);
});

test('subtitle retry cannot replay after custody loss or close',async()=>{
  for(const stop of ['custody','close']){
    const c=clock(),commands=[];let live=true;
    const hud=createHudSync({body:'h_pip',...c,capture:()=>()=>live,
      send:async (command,admit)=>{if(!admit())throw Error('revoked');commands.push(command);throw Error('offline');}});
    hud.voiceHud({state:'partial',turn:'one',text:'hello'});await tick();
    if(stop==='custody')live=false;else await hud.close();
    const count=commands.length;await c.advance(150);assert.equal(commands.length,count);
    await hud.close();
  }
});

test('subtitle formatting is bounded, Unicode-safe and strips controls',()=>{
  assert.equal(voiceHudLabel({state:'partial',text:'build\n\0§\u202e a\t tower'}),'🎙️ build a tower ▌');
  for(const text of ['word '.repeat(80),'X'.repeat(100),'🌲'.repeat(80)])for(const state of ['partial','final']){
    const label=voiceHudLabel({state,text});assert.ok(label.length<=48);assert.ok(label.isWellFormed());
  }
  for(const v of [null,{},[],{state:'bad'},{state:'partial',text:42}])assert.throws(()=>voiceHudLabel(v));
});

test('HUD serializes writes, retries failures, reconnects blank and clears after in-flight close',async()=>{
  const c=clock(),commands=[];let release,fail=true;
  const hud=createHudSync({body:'h_pip',...c,send:async command=>{
    if(fail){fail=false;throw Error('offline');}commands.push(command);
    if(commands.length===1)await new Promise(r=>release=r);
  }});
  hud.syncHud({});await c.advance(150);hud.syncHud({});await c.advance(150);
  hud.voiceHud({state:'partial',turn:'one',text:'hello'});await tick();assert.equal(commands.length,1);
  release();await tick();await c.advance(150);assert.match(commands.at(-1),/hello ▌$/);
  hud.invalidate();hud.syncHud({});await c.advance(150);assert.equal(commands.at(-1),'helper hud h_pip clear');
  await hud.close();assert.equal(commands.at(-1),'helper hud h_pip clear');
  assert.throws(()=>createHudSync({body:'h_pip\nstop',send(){}}),/Invalid HUD body/);
});
