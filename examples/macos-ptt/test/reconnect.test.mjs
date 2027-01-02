import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {Session} from '../state.mjs';
import {DeckClient} from '../client.mjs';
import {reconnectStream} from '../reconnect.mjs';
const frame=(type,value)=>`event: ${type}\ndata: ${JSON.stringify(value)}\n\n`;
const reply=id=>({data:{id,role:'assistant',text:'hello'}});
const tick=()=>new Promise(ok=>setImmediate(ok));
async function until(fn){for(let i=0;i<300;i++){if(fn())return;await delay(10);}throw Error('timed out');}

test('real SSE EOF and refused restart reconnect, seed fresh history and resume new turns only',async t=>{
  let connections=0,current,refuse=false;const spoken=[],played=[],logs=[],posts=[];
  const server=createServer((req,res)=>{
    if(req.url!=='/api/stream'){posts.push(req.url);res.end(JSON.stringify({accepted:true}));return;}
    assert.equal(req.headers['last-event-id'],undefined);
    connections++;
    if(refuse){res.writeHead(503);res.end();return;}
    res.writeHead(200,{'content-type':'text/event-stream'});current=res;
    if(connections===1)res.write(frame('snapshot',{chat:[{id:'old'}]}));
    else {
      res.write(frame('chat.message',reply('pre-snapshot')));
      res.write(frame('snapshot',{chat:[{id:'old'},{id:'outage'}]}));
      for(const id of ['old','outage','fresh','fresh'])res.write(frame('chat.message',reply(id)));
    }
  });
  await once(server.listen(0,'127.0.0.1'),'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const client=new DeckClient({origin:`http://127.0.0.1:${server.address().port}`});
  client.speak=async(id,signal)=>{spoken.push({id,signal});return Buffer.from('mp3');};
  const session=new Session({client,tts:true,play:async audio=>played.push(audio),log:m=>logs.push(m)});
  session.device({type:'focus',active:true});
  const controller=new AbortController();t.after(()=>{controller.abort();session.close();});
  const running=reconnectStream({client,session,signal:controller.signal,log:m=>logs.push(m),initialMs:10,maxMs:30});
  await until(()=>session.ready);
  session.device({type:'start',id:1});
  refuse=true;current.end();await until(()=>!session.ready);
  assert.equal(session.recording,null);assert.equal(session.closed,false);
  session.device({type:'transcript',id:1,text:'discarded'});
  session.device({type:'start',id:2});session.device({type:'transcript',id:2,text:'offline'});
  await until(()=>connections>=2);assert.equal(posts.filter(p=>p==='/api/chat').length,0);
  refuse=false;await until(()=>spoken.length===1);await tick();
  assert.deepEqual(spoken.map(m=>m.id),['fresh']);assert.equal(played.length,1);
  session.device({type:'start',id:3});session.device({type:'transcript',id:3,text:'new physical turn'});
  await session.pending;assert.equal(posts.filter(p=>p==='/api/chat').length,1);
  assert.ok(logs.some(m=>m.includes('reconnecting')));assert.ok(logs.some(m=>m.includes('reconnected')));
  controller.abort();await running;const count=connections;await delay(50);assert.equal(connections,count);
});

test('failed attempts use capped exponential backoff; a fresh snapshot resets it',async()=>{
  const controller=new AbortController(),waits=[];let attempts=0;
  const session=new Session({client:{},tts:true});
  const client={stream:async onEvent=>{
    attempts++;if(attempts===5)onEvent('snapshot',{chat:[]});throw Error('drop');
  }};
  await reconnectStream({client,session,signal:controller.signal,initialMs:10,maxMs:40,
    wait:async ms=>{waits.push(ms);if(waits.length===6)controller.abort();}});
  assert.deepEqual(waits,[10,20,40,40,10,20]);assert.equal(session.ready,false);session.close();
});

test('a connection without a snapshot times out and retries; abort stops an active attempt',async t=>{
  const controller=new AbortController();let attempts=0;
  const server=createServer((_req,res)=>{attempts++;res.writeHead(200,{'content-type':'text/event-stream'});res.write(': heartbeat\n\n');});
  await once(server.listen(0,'127.0.0.1'),'listening');t.after(()=>{server.closeAllConnections();server.close();});
  const client=new DeckClient({origin:`http://127.0.0.1:${server.address().port}`});
  const session=new Session({client,tts:true});t.after(()=>{controller.abort();session.close();});
  const running=reconnectStream({client,session,signal:controller.signal,initialMs:5,maxMs:10,snapshotMs:30});
  await until(()=>attempts>=2);controller.abort();await running;assert.equal(session.ready,false);
});

test('disconnect aborts upload and synthesis; late results cannot replay or lock out recovery',async()=>{
  let resolveChat,resolveSpeech;const played=[],logs=[],synthesis=[];
  const session=new Session({tts:true,log:m=>logs.push(m),play:async audio=>played.push(audio),client:{
    speak:(id,signal)=>{synthesis.push({id,signal});return new Promise(ok=>resolveSpeech=ok);},
    chat:(_text,signal)=>{session.chatSignal=signal;return new Promise(ok=>resolveChat=ok);}
  }});
  session.device({type:'focus',active:true});session.event('snapshot',{chat:[]});
  session.event('chat.message',reply('speaking'));session.event('chat.message',reply('queued'));
  session.streamLost();assert.equal(synthesis[0].signal.aborted,true);
  resolveSpeech(Buffer.from('late'));await tick();assert.deepEqual(played,[]);assert.equal(session.queue.length,0);
  session.event('snapshot',{chat:[{id:'outage'}]});
  session.device({type:'start',id:1});session.device({type:'transcript',id:1,text:'uncertain'});
  const pending=session.pending;session.streamLost();assert.equal(session.chatSignal.aborted,true);
  session.event('snapshot',{chat:[{id:'outage'}]});resolveChat({accepted:true,text:'uncertain'});await pending;
  assert.ok(!logs.some(m=>m.startsWith('You:')));assert.equal(session.upload,null);assert.equal(session.ready,true);
  session.event('chat.message',reply('outage'));assert.equal(synthesis.length,1);session.close();
});

test('abort during a long backoff prevents any new connection',async()=>{
  const controller=new AbortController();let attempts=0;
  const session=new Session({client:{},tts:true});
  const running=reconnectStream({session,signal:controller.signal,client:{stream:async()=>{attempts++;throw Error('offline');}},initialMs:5000,
    log:()=>controller.abort()});
  await running;assert.equal(attempts,1);session.close();
});

// behavior: softmax.ptt-face-presence
test('face presence is reported on change, cleared on stream loss, and TTS-off loss keeps the turn',()=>{
  const faces=[],session=new Session({client:{},tts:false,onFace:present=>faces.push(present)});
  session.event('snapshot',{presence:{face_present:false}});
  session.event('presence.changed',{data:{face_present:true}});
  session.event('presence.changed',{data:{face_present:true}});
  session.event('presence.changed',{data:{face_present:false}});
  session.event('snapshot',{presence:{face_present:true}});
  session.device({type:'focus',active:true});session.device({type:'start',id:1});
  session.streamLost();
  assert.deepEqual(faces,[true,false,true,false]);
  assert.equal(session.recording,1);assert.equal(session.ready,true);
  session.close();
});
