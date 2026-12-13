import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {once} from 'node:events';
import {Sidecar,createSidecarHandler} from '../sidecar.mjs';
import {createHudSync} from '../hud.mjs';
const tick=()=>new Promise(setImmediate);
const wait=async predicate=>{for(let i=0;i<200 && !predicate();i++)await new Promise(r=>setTimeout(r,2));assert.ok(predicate());};

test('PCM request projects listening and live words straight to HUD before release, without companion HUD POSTs',async t=>{
  const store=new Sidecar(),updates=[],commands=[],admissions=[];let handler,partial;
  const hud=createHudSync({body:'h_pip',send:async command=>commands.push(command),delayMs:10000});
  const server=createServer((req,res)=>handler(req,res));await once(server.listen(0,'127.0.0.1'),'listening');
  const origin=`http://127.0.0.1:${server.address().port}`;store.pinThread('thread');
  handler=createSidecarHandler(store,{origin,voiceHud:value=>{updates.push(value);hud.voiceHud(value);},
    chat:async text=>{admissions.push(text);return {accepted:true};},
    voice:{streamTranscribe:({onPartial})=>{partial=onPartial;return {append:async()=>onPartial('much taller'),finish:async()=> 'much taller ceilings',close(){}};}},
  });
  t.after(async()=>{await hud.close();store.close();server.closeAllConnections();server.close();});
  const req=request(origin+'/api/voice/pcm',{method:'POST',headers:{origin,'content-type':'application/x-ndjson','x-craftmax-voice-turn':'turn1'}});
  t.after(()=>req.destroy());req.flushHeaders();
  const [res]=await once(req,'response');let response='';res.on('data',b=>response+=b);
  await wait(()=>commands.some(c=>c.endsWith('🎙️ ▌')));
  assert.deepEqual(updates,[{state:'listening',turn:'turn1'}]);
  req.write(JSON.stringify({type:'pcm',audio:Buffer.alloc(4800).toString('base64')})+'\n');
  await wait(()=>commands.some(c=>c.endsWith('🎙️ much taller ▌')) && response.includes('partial'));
  assert.deepEqual(updates.at(-1),{state:'partial',turn:'turn1',text:'much taller'});
  assert.deepEqual(admissions,[]);
  req.end('{"type":"commit"}\n');await once(res,'end');
  assert.deepEqual(admissions,['much taller ceilings']);assert.match(response,/"type":"result"/);
  const count=updates.length;partial('late words');await tick();assert.equal(updates.length,count);
});

test('an active partial queued behind an in-flight HUD write has no debounce delay',async()=>{
  const commands=[];let release;
  const hud=createHudSync({body:'h_pip',delayMs:10000,send:async c=>{commands.push(c);if(commands.length===1)await new Promise(r=>release=r);}});
  hud.voiceHud({state:'listening',turn:'one'});await tick();
  hud.voiceHud({state:'partial',turn:'one',text:'taller ceilings'});
  release();await tick();await tick();
  assert.equal(commands.at(-1),'helper hud h_pip 🎙️ taller ceilings ▌');await hud.close();
});
