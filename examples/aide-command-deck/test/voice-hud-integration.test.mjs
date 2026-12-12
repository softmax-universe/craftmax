import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {Sidecar,createSidecarHandler} from '../sidecar.mjs';
import {createHudSync} from '../hud.mjs';
import {DeckClient} from '../../macos-ptt/client.mjs';
import {Session} from '../../macos-ptt/state.mjs';
const tick=()=>new Promise(r=>setImmediate(r));

test('real loopback companion HUD and chat/STT carry the same gesture fence',async t=>{
  const store=new Sidecar();store.pinThread('thread');const commands=[],admitted=[],updates=[];
  const hud=createHudSync({body:'h_pip',send:async command=>commands.push(command)});
  hud.syncHud({tasks:[{title:'Building tower',status:'active'}]});
  let handler;
  const server=createServer((req,res)=>handler(req,res));await once(server.listen(0,'127.0.0.1'),'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;
  handler=createSidecarHandler(store,{origin,voiceHud:v=>{updates.push(v);hud.voiceHud(v);},
    chat:async (text,options,turn)=>{assert.equal(options.source,'voice');admitted.push({text,turn});hud.admitTurn(turn,text);return {accepted:true};},
    voice:{transcribe:async()=> 'cloud words'}});
  const client=new DeckClient({origin}),pending=[];
  const session=new Session({client:{chat:(...args)=>client.chat(...args),hud:v=>{
    const p=client.hud(v);pending.push(p);return p;
  }}});
  t.after(async()=>{session.close();await Promise.all(pending);await hud.close();store.close();server.closeAllConnections();server.close();});
  session.device({type:'focus',active:true});session.device({type:'start',id:1});await tick();await Promise.all(pending);
  const turn=updates.at(-1).turn;assert.match(turn,/^[\w-]+$/);assert.match(commands.at(-1),/🎙️ ▌/);
  session.device({type:'transcript',id:1,text:'local words'});await session.pending;await tick();await Promise.all(pending);
  assert.deepEqual(admitted,[{text:'local words',turn}]);assert.match(commands.at(-1),/🎙️ local words$/);
  // Even a late first listening POST cannot reopen this admitted turn.
  await client.hud({state:'listening',turn});await tick();assert.match(commands.at(-1),/🎙️ local words$/);
  const audio=Buffer.alloc(76);audio.write('RIFF');audio.write('WAVE',8);
  await client.transcribe(audio,undefined,'cloud-turn');assert.deepEqual(admitted.at(-1),{text:'cloud words',turn:'cloud-turn'});
  await client.hud({state:'partial',text:'late cloud',turn:'cloud-turn'});await tick();assert.match(commands.at(-1),/🎙️ cloud words$/);
});

test('loopback /api/voice/hud streams an ephemeral voice.hud frame to /api/stream subscribers, never into chat or snapshots',async t=>{
  const store=new Sidecar();store.pinThread('thread');
  let handler;const server=createServer((req,res)=>handler(req,res));await once(server.listen(0,'127.0.0.1'),'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;
  handler=createSidecarHandler(store,{origin,voiceHud(){},chat:async()=>({accepted:true})});
  const controller=new AbortController();
  t.after(()=>{controller.abort();store.close();server.closeAllConnections();server.close();});
  const stream=await fetch(`${origin}/api/stream`,{signal:controller.signal,headers:{origin}});
  const reader=stream.body.getReader(),decoder=new TextDecoder();let text='';
  const until=async re=>{while(!re.test(text)){const {value,done}=await reader.read();if(done)break;text+=decoder.decode(value);}};
  await until(/event: snapshot/);
  const chatBefore=JSON.stringify(store.view.chat),eventsBefore=store.view.recent_events.length;
  const r=await fetch(`${origin}/api/voice/hud`,{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify({state:'partial',turn:'t1',text:'build\u0000 a tower'})});
  assert.equal(r.status,200);await until(/event: voice\.hud/);
  const frame=text.slice(text.indexOf('event: voice.hud'));assert.doesNotMatch(frame.split('\n')[0],/id:/);
  assert.deepEqual(JSON.parse(frame.split('\n')[1].slice(6)),{state:'partial',turn:'t1',text:'build a tower',source:'macos-ptt',key:'Right ⌥'});
  assert.equal(JSON.stringify(store.view.chat),chatBefore);assert.equal(store.view.recent_events.length,eventsBefore);
  const bad=await fetch(`${origin}/api/voice/hud`,{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify({state:'bad'})});
  assert.notEqual(bad.status,200);
});
