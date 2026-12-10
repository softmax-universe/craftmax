// Opt-in current coworld-neutral v4 Controller/message-router, no model or Paper required.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import net from 'node:net';
import {endpoint,bodyId} from '../../../connector/test/endpoint.mjs';
import {launch} from '../run.mjs';
const harness=process.env.AIDE2_HARNESS_V4;
// Protocol fixture, not Paper proof: exercise the launcher's actual RCON path.
async function hudRcon(t) {
  const commands=[],sockets=new Set();
  const server=net.createServer(socket=>{
    sockets.add(socket);socket.on('close',()=>sockets.delete(socket));
    let buffer=Buffer.alloc(0);
    socket.on('data',chunk=>{
      buffer=Buffer.concat([buffer,chunk]);
      while(buffer.length>=4 && buffer.length>=buffer.readInt32LE(0)+4) {
        const size=buffer.readInt32LE(0)+4,id=buffer.readInt32LE(4),type=buffer.readInt32LE(8);
        const text=buffer.toString('utf8',12,size-2);buffer=buffer.subarray(size);
        if(type===2)commands.push(text);
        const response=Buffer.alloc(14);response.writeInt32LE(10);response.writeInt32LE(type===3 && text!=='fixture-hud' ? -1 : id,4);
        socket.write(response);
      }
    });
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{for(const socket of sockets)socket.destroy();server.close();});
  return {commands,env:{RCON_PORT:String(server.address().port),RCON_PASSWORD:'fixture-hud'}};
}
test('real v4 workspace launcher: one craftmax conversation for deck and mc.heard',{skip:!harness,timeout:30000},async t=>{
  const {workspace}=await import(pathToFileURL(join(resolve(harness),'controller/test/workspace.mjs')));
  const directory=workspace(['message-router']);
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const e=await endpoint(t),owner=JSON.parse(readFileSync(new URL('../../../spec/v0.1/examples/valid/event.body.appeared.json',import.meta.url))).message.params.data.owner.player;
  const tokenFile=join(directory,'adapter.token');writeFileSync(tokenFile,e.config.token,{mode:0o600});
  const modelFile=join(directory,'model.json');writeFileSync(modelFile,'{}',{mode:0o600}); // No model coglets in this routing fixture.
  const rcon=await hudRcon(t);
  const inherited=Object.fromEntries(['AIDE_BOOTSTRAP','AIDE_SPEAKER_MODEL_CONFIG','AIDE_BUILDER_MODEL_CONFIG'].map(key=>[key,process.env[key]]));
  const runtime=await launch({...rcon.env,AIDE2_HARNESS_V4:harness,AIDE_WORKSPACE:directory,AIDE_SPEAKER_MODEL_CONFIG:modelFile,AIDE_BUILDER_MODEL_CONFIG:modelFile,CRAFTMAX_BODY:bodyId(1),CRAFTMAX_OWNER:owner,ADAPTER_TOKEN_FILE:tokenFile,ADAPTER_URL:e.config.url,COMMAND_DECK_PORT:'0'});
  t.after(()=>runtime.close());
  assert.equal(process.env.AIDE_SPEAKER_MODEL_CONFIG,modelFile);
  assert.equal(process.env.AIDE_BUILDER_MODEL_CONFIG,modelFile);
  assert.equal(JSON.parse(readFileSync(process.env.AIDE_BOOTSTRAP)).platform_url,runtime.origin);
  const wait=async f=>{const end=Date.now()+15000;while(!await f()){if(Date.now()>end)throw Error('Timed out');await new Promise(r=>setTimeout(r,10));}};
  await wait(()=>runtime.bridge.ready && runtime.bridge.bodies.size===1);
  const post=text=>fetch(runtime.origin+'/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text})}).then(r=>r.json());
  assert.equal((await post('deck first')).accepted,true);
  runtime.bridge.connector.emit('notification',{server:e.config.id,message:{method:'mc.heard',params:{body:bodyId(1),at:Date.now(),data:{player:owner,text:'owner in game'}}}});
  await wait(()=>runtime.sidecar.snapshot().chat.length>=2);
  const history=await fetch(runtime.origin+'/api/history').then(r=>r.json());
  assert.equal(history.thread,runtime.bridge.thread);
  assert.ok(history.messages.some(m=>m.text==='deck first'));
  assert.ok(history.messages.some(m=>m.text==='owner in game'));
  assert.equal(new Set(runtime.sidecar.snapshot().chat.map(m=>m.thread)).size,1);
  assert.equal(runtime.bridge.ready,true);
  runtime.sidecar.notice({method:'chat.state',params:{thread:runtime.bridge.thread,busy:true,activity:'Thinking'}});
  // The launcher's normal refresh projects busy Speaker intent through RCON.
  await wait(()=>rcon.commands.some(command=>command.includes('Planning: owner in game')));
  runtime.sidecar.notice({method:'chat.state',params:{thread:runtime.bridge.thread,busy:false}});
  await wait(()=>rcon.commands.at(-1)===`helper hud ${bodyId(1)} clear`);
  await runtime.close();assert.equal(rcon.commands.at(-1),`helper hud ${bodyId(1)} clear`);
  for(const [key,value] of Object.entries(inherited))assert.equal(process.env[key],value);
});
