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
    chat:async (text,options,turn)=>{assert.equal(options.source,'voice');admitted.push({text,turn});hud.admitTurn(turn);return {accepted:true};},
    voice:{transcribe:async()=> 'cloud words'}});
  const client=new DeckClient({origin}),pending=[];
  const session=new Session({client:{chat:(...args)=>client.chat(...args),hud:v=>{
    const p=client.hud(v);pending.push(p);return p;
  }}});
  t.after(async()=>{session.close();await Promise.all(pending);await hud.close();store.close();server.closeAllConnections();server.close();});
  session.device({type:'focus',active:true});session.device({type:'start',id:1});await tick();await Promise.all(pending);
  const turn=updates.at(-1).turn;assert.match(turn,/^[\w-]+$/);assert.match(commands.at(-1),/Listening/);
  session.device({type:'transcript',id:1,text:'local words'});await session.pending;await tick();await Promise.all(pending);
  assert.deepEqual(admitted,[{text:'local words',turn}]);assert.match(commands.at(-1),/Building tower$/);
  // Even a late first listening POST cannot reopen this admitted turn.
  await client.hud({state:'listening',turn});await tick();assert.match(commands.at(-1),/Building tower$/);
  const audio=Buffer.alloc(76);audio.write('RIFF');audio.write('WAVE',8);
  await client.transcribe(audio,undefined,'cloud-turn');assert.deepEqual(admitted.at(-1),{text:'cloud words',turn:'cloud-turn'});
  await client.hud({state:'partial',text:'late cloud',turn:'cloud-turn'});await tick();assert.match(commands.at(-1),/Building tower$/);
});
