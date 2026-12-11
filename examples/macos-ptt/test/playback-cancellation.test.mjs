import test from 'node:test';
import assert from 'node:assert/strict';
import {Writable} from 'node:stream';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {DeckClient} from '../client.mjs';
import {PCMPlayer} from '../playback.mjs';
const tick=()=>new Promise(r=>setImmediate(r));
const chunks=async function*(){yield Buffer.alloc(2);};
test('native receipt timeout or rejection cancels HTTP while next is pending',{timeout:3000},async t=>{
  for(const mode of ['timeout','reject']) {
    let player,first;
    const received=new Promise(resolve=>first=resolve);
    const input=new Writable({write(data,_,done){
      const command=JSON.parse(data);done();
      if(command.type==='pcm.start')player.event({type:'pcm.ready',id:command.id});
      if(command.type==='pcm.chunk')first();
    }});
    player=new PCMPlayer(input,{timeoutMs:50});
    const server=createServer((req,res)=>{
      res.setHeader('content-type','audio/pcm;rate=24000;channels=1;format=s16le');res.write(Buffer.alloc(2));
    });
    await once(server.listen(0,'127.0.0.1'),'listening');
    t.after(()=>{server.closeAllConnections();server.close();});
    let peerClosed;
    const disconnected=new Promise(resolve=>peerClosed=resolve);
    server.on('connection',socket=>socket.on('close',()=>peerClosed()));
    const audio=await new DeckClient({origin:`http://127.0.0.1:${server.address().port}`}).speak('id');
    const playing=assert.rejects(player.play(audio,new AbortController().signal,0));
    await received;await tick(); // next() is waiting for a second HTTP chunk.
    if(mode==='reject')player.event({type:'pcm.error',id:1});
    await playing;await disconnected;assert.equal(player.current,null);
  }
});
test('blocked stdin callback is fenced by timeout and abort; closed pipe refuses future playback',{timeout:3000},async()=>{
  for(const mode of ['timeout','abort']) {
    const input=new Writable({write(){ /* native stopped draining */ }});
    const player=new PCMPlayer(input,{timeoutMs:50});const abort=new AbortController();
    const playing=assert.rejects(player.play(chunks(),abort.signal,0));
    await tick();if(mode==='abort')abort.abort();
    await playing;assert.equal(input.destroyed,true);assert.equal(player.current,null);
    const size=input.writableLength;
    await assert.rejects(player.play(chunks(),new AbortController().signal,0),/pipe closed/);
    assert.equal(input.writableLength,size);
  }
});
