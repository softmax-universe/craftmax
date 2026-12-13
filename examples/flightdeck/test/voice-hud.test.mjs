import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {createHudSync,voiceHudLabel,voiceHudMirror} from '../hud.mjs';
import {Sidecar,createSidecarHandler} from '../sidecar.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
function clock(){let time=0,seq=0;const timers=new Map();return {
  schedule:(fn,ms)=>{timers.set(++seq,{fn,at:time+ms});return seq;},unschedule:id=>timers.delete(id),
  async advance(ms){time+=ms;for(const [id,v] of [...timers])if(v.at<=time){timers.delete(id);v.fn();}await tick();},timers,
};}
test('voice HUD is single-line, strips controls/formatting and caps the whole label at 48',()=>{
  assert.equal(voiceHudLabel({state:'listening'}),'🎙️ ▌');
  assert.equal(voiceHudLabel({state:'partial',text:'build\n\0§\u202e a\t tower'}),'🎙️ build a tower ▌');
  assert.equal(voiceHudLabel({state:'sending',text:'tower'}),'🎙️ tower');
  for(const state of ['partial','sending'])assert.equal(voiceHudLabel({state,text:'x'.repeat(200)}).length,48);
  for(const v of [null,{},[],{state:'bad'},{state:'partial',text:42}])assert.throws(()=>voiceHudLabel(v));
});
test('voice subtitles include short helper names inside the total 48-unit budget',()=>{
  assert.equal(voiceHudLabel({state:'listening',helper:'[AI] Dot'}),'🎙️ [->Dot] ▌');
  assert.equal(voiceHudLabel({state:'partial',helper:'[AI] Dot',text:'build a bench'}),'🎙️ [->Dot] build a bench ▌');
  assert.equal(voiceHudLabel({state:'final',helper:'[AI] Pip',text:'build a bench'}),'🎙️ [->Pip] build a bench');
  assert.equal(voiceHudLabel({state:'partial',helper:'[AI] Dot',text:'build a beautiful wooden bench near the river please'}),'🎙️ [->Dot] build a beautiful wooden bench… ▌');
  for(const state of ['listening','partial','sending','final'])for(const helper of ['[AI] Dot','Dot','x'.repeat(200),'😀'.repeat(100)]) {
    const label=voiceHudLabel({state,helper,text:'x'.repeat(200)});
    assert.ok(label.length<=48,label);assert.equal(label,label.toWellFormed());
  }
});
test('HUD target resolver survives final admission and never adds idle status',async()=>{
  const c=clock(),commands=[];let helper='[AI] Dot';
  const hud=createHudSync({body:'h_dot',helper:()=>helper,send:async x=>commands.push(x),...c});
  hud.voiceHud({state:'listening',turn:'one'});await tick();
  assert.equal(commands.at(-1),'helper hud h_dot 🎙️ [->Dot] ▌');
  hud.voiceHud({state:'partial',turn:'one',text:'build a bench'});await tick();
  assert.equal(commands.at(-1),'helper hud h_dot 🎙️ [->Dot] build a bench ▌');
  hud.admitTurn('one','build a bench');await tick();
  assert.equal(commands.at(-1),'helper hud h_dot 🎙️ [->Dot] build a bench');
  await c.advance(2000);assert.equal(commands.at(-1),'helper hud h_dot clear');
  helper='[AI] Pip';hud.admitTurn('two','build a bench');await tick();
  assert.equal(commands.at(-1),'helper hud h_dot 🎙️ [->Pip] build a bench');
  await hud.close();
});
test('voice overrides tasks, heartbeat renews TTL, expiry and clear return to blank without helper fallback',async()=>{
  const c=clock(),commands=[];const hud=createHudSync({body:'h_pip',send:async x=>commands.push(x),...c});
  const view=title=>({tasks:[{title,status:'active'}]});
  hud.syncHud(view('Build tower'));await c.advance(150);
  hud.voiceHud({state:'listening'});await tick();assert.match(commands.at(-1),/🎙️ ▌/);
  hud.syncHud(view('Clear tower'));await c.advance(2000);assert.match(commands.at(-1),/🎙️ ▌/);
  hud.voiceHud({state:'partial',text:'demolish'});await tick();await c.advance(2999);assert.match(commands.at(-1),/demolish ▌/);
  await c.advance(1);assert.match(commands.at(-1),/ clear$/);
  hud.voiceHud({state:'sending',text:'tower'});await tick();hud.voiceHud({state:'clear'});await tick();assert.match(commands.at(-1),/🎙️ tower$/);await c.advance(2000);assert.match(commands.at(-1),/ clear$/);
  assert.ok(commands.some(x=>x.endsWith(' clear')));await hud.close();assert.equal(c.timers.size,0);
});
test('admission without transcript clears and fences delayed sending',async()=>{
  const c=clock(),commands=[];let release;
  const hud=createHudSync({body:'h_pip',...c,send:async x=>{commands.push(x);if(commands.length===1)await new Promise(r=>release=r);}});
  hud.syncHud({status:{busy:true,activity:'Planning'}});hud.voiceHud({state:'listening'});await tick();
  hud.admitTurn();hud.voiceHud({state:'sending',text:'late'});release();await tick();await c.advance(150);
  assert.match(commands.at(-1),/ clear$/);assert.ok(!commands.some(x=>x.includes('late')));
  hud.voiceHud({state:'listening'});await tick();assert.match(commands.at(-1),/🎙️ ▌/);await hud.close();
});
test('gesture identity fences late listening/admission/clear without losing a coalesced new gesture',async()=>{
  const c=clock(),commands=[];
  const hud=createHudSync({body:'h_pip',...c,send:async x=>commands.push(x)});
  hud.syncHud({tasks:[{title:'Build',status:'active'}]});await c.advance(150);
  hud.admitTurn('old'); // Chat may beat the independent listening HTTP request.
  hud.voiceHud({state:'listening',turn:'old'});await tick();assert.match(commands.at(-1),/ clear$/);
  hud.voiceHud({state:'partial',text:'new words',turn:'new'});await tick();assert.match(commands.at(-1),/new words/);
  hud.admitTurn('old');hud.voiceHud({state:'clear',turn:'old'});await tick();assert.match(commands.at(-1),/new words/);
  hud.admitTurn('new');hud.voiceHud({state:'sending',text:'late',turn:'new'});await tick();assert.match(commands.at(-1),/ clear$/);
  hud.voiceHud({state:'partial',text:'third',turn:'third'});await tick();
  hud.voiceHud({state:'clear',turn:'third'});hud.voiceHud({state:'listening',turn:'third'});await tick();assert.match(commands.at(-1),/ clear$/);
  await hud.close();
});
test('HTTP HUD hook requires exact Host and Origin and valid bounded JSON POST; no provider needed',async t=>{
  const store=new Sidecar(),updates=[];let handler;
  const server=createServer((req,res)=>handler(req,res));await once(server.listen(0,'127.0.0.1'),'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;
  handler=createSidecarHandler(store,{origin,voiceHud:v=>updates.push(v)});
  t.after(()=>{store.close();server.closeAllConnections();server.close();});
  const post=(body,headers={},method='POST')=>new Promise((resolve,reject)=>{
    const req=request(origin+'/api/voice/hud',{method,setHost:false,headers:{host:new URL(origin).host,origin,'content-type':'application/json',...headers}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});req.on('error',reject);req.end(body);
  });
  store.emit('state.update',{status:{body:'h_dot'},bodies:[{body:'h_pip',name:'[AI] Pip'},{body:'h_dot',name:'[AI] Dot'}]});
  assert.equal(await post('{"state":"listening","helper":"spoofed"}'),200);assert.equal(updates.length,1);
  assert.equal(voiceHudLabel(updates[0]),'🎙️ [->Dot] ▌');
  store.emit('state.update',{status:{body:'h_pip'}});
  assert.equal(await post('{"state":"partial","text":"build a bench"}'),200);
  assert.equal(voiceHudLabel(updates[1]),'🎙️ [->Pip] build a bench ▌');
  for(const headers of [{origin:''},{origin:'null'},{origin:'https://evil.test'},{host:'evil.test'},{host:''},{'content-type':'text/plain'}])assert.equal(await post('{"state":"clear"}',headers),400,JSON.stringify(headers));
  for(const body of ['{','null','{"state":"bad"}','{"state":"partial","text":1}','x'.repeat(1025)])assert.equal(await post(body),400);
  assert.equal(await post('',{},'GET'),400);assert.equal(updates.length,2);
});

test('voiceHudMirror projects bounded sanitized words and rejects what voiceHudLabel rejects',()=>{
  assert.deepEqual(voiceHudMirror({state:'partial',turn:'t1',text:'build\n\0§ a\ttower'}),{state:'partial',turn:'t1',text:'build a tower',source:'macos-ptt',key:'Right ⌥'});
  assert.equal(voiceHudMirror({state:'clear',turn:'t1',text:'secret'}).text,'');
  assert.ok(voiceHudMirror({state:'partial',text:'x'.repeat(500)}).text.length<=160);
  for(const v of [null,{},{state:'bad'},{state:'partial',text:42},{state:'partial',turn:'../x'}])assert.throws(()=>voiceHudMirror(v));
});
