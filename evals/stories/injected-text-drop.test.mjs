import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {WebSocket,WebSocketServer} from '../../driver/node_modules/ws/wrapper.mjs';
import {injectedTextDrop} from './injected-text-drop.mjs';
test('labelled injection suppresses exactly one matching text before server effect and preserves all later traffic',async t=>{
 const server=new WebSocketServer({host:'127.0.0.1',port:0});await once(server,'listening');
 const actual=[];server.on('connection',s=>s.on('message',raw=>{const m=JSON.parse(String(raw));actual.push(m);s.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}}}));}));
 const proxy=await injectedTextDrop({url:`ws://127.0.0.1:${server.address().port}`,text:'checked'});
 const clients=[];t.after(async()=>{for(const s of clients)s.terminate();await proxy.close();for(const s of server.clients)s.terminate();await new Promise(r=>server.close(r));});
 const send=async(id,text)=>{const s=new WebSocket(proxy.url);clients.push(s);await once(s,'open');const result=once(s,'message');s.send(JSON.stringify({jsonrpc:'2.0',id,method:'mc.reply',params:{body:'b',args:{text}}}));const [raw]=await result;s.close();return JSON.parse(String(raw));};
 assert.equal((await send('first','checked')).result.code,'moderation_dropped');assert.equal(actual.length,0);
 assert.equal((await send('second','checked')).result.code,'shown');
 assert.equal((await send('third','other')).result.code,'shown');
 assert.deepEqual(actual.map(m=>m.id),['second','third']);assert.deepEqual(proxy.events.map(e=>e.kind),['injected-not-server','forwarded','forwarded']);
});
