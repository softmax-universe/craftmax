import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import WebSocket from 'ws';
import {productRelay} from '../runtime/product/relay.mjs';
async function fixture(t){
 const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
 const errors=[],relay=productRelay(server,'workspace','local-test-token',e=>errors.push(e));
 t.after(()=>{relay.close();server.close();});
 const connect=async(side,protocol='aide.2')=>{const ws=new WebSocket(`ws://127.0.0.1:${server.address().port}/v2/workspaces/workspace/aide/2/${side}`,protocol);await once(ws,'open');return ws;};
 return {connect,errors,relay};
}
const receive=ws=>once(ws,'message').then(([data])=>JSON.parse(data));
test('product relay first-frame auth, AIDE2 binding and wrapped routing preserve UUID notifications',async t=>{
 const {connect,errors}=await fixture(t),back=await connect('backend');
 let received=receive(back);back.send(JSON.stringify({auth:{token:'local-test-token'}}));assert.equal((await received).binding.version,'2');
 const front=await connect('frontend'),initial=[];front.on('message',data=>initial.push(JSON.parse(data)));
 front.send(JSON.stringify({auth:{token:'local-test-token'}}));while(initial.length<2)await new Promise(r=>setTimeout(r,1));
 assert.equal(initial[0].binding.version,'2');assert.equal(initial[1].method,'aide.presence');assert.equal(typeof initial[1].id,'string');
 const hello={jsonrpc:'2.0',id:'hello-id',method:'hello',params:{}};received=receive(back);front.send(JSON.stringify(hello));const wrapped=await received;assert.deepEqual(wrapped.message,hello);
 const notice={jsonrpc:'2.0',id:'notice-id',method:'chat.state',params:{state:'idle'}};received=receive(front);back.send(JSON.stringify({frontend_id:wrapped.frontend_id,message:notice}));assert.deepEqual(await received,notice);assert.equal(errors.length,0);
});
for(const bad of ['wrong-auth','legacy-open','wrong-protocol'])test(`product relay refuses ${bad} before binding`,async t=>{
 const {connect,errors}=await fixture(t),ws=await connect('backend',bad==='wrong-protocol'?'aide.1.0.0':'aide.2');
 const closed=once(ws,'close');
 if(bad!=='wrong-protocol')ws.send(JSON.stringify(bad==='wrong-auth'?{auth:{token:'wrong'}}:{jsonrpc:'2.0',id:'open',method:'session.open',params:{}}));
 assert.equal((await closed)[0],1008);if(bad!=='wrong-protocol')assert.equal(errors.length,1);
});
