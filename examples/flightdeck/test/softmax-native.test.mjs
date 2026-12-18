// Real upstream native QUIC/pipe -> Flightdeck -> HTTP daemon fixture round-trip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { pairSoftmax } from '../../../scripts/softmax-pip.mjs';

const helper = process.env.SOFTMAX_HELPER_BIN;
test('native Softmax helper pairs with launcher and speaks Pip voice/text replies', { skip: !helper && 'SOFTMAX_HELPER_BIN and SOFTMAX_BRIDGE_BIN required', timeout:15000 }, async t => {
  const child = spawn(helper, [], {stdio:['pipe','pipe','inherit']});
  t.after(() => child.kill());
  const lines = createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const read = async () => JSON.parse((await lines.next()).value);
  const send = value => child.stdin.write(JSON.stringify(value)+'\n');
  send({key:randomBytes(32).toString('hex')});
  const ready = await read(); assert.equal(ready.state,'ready');
  const streams = new Set(), posts = [];
  const daemon = createServer(async (req,res) => {
    if(req.url === '/api/stream') {
      streams.add(res); res.writeHead(200,{'content-type':'text/event-stream'}); res.flushHeaders();
      res.on('close',()=>streams.delete(res)); return;
    }
    let raw=''; for await(const c of req) raw+=c;
    const body=JSON.parse(raw);
    if (req.url === '/api/voice/tts') {
      assert.deepEqual(body, {text:'Hello, owner.',format:'pcm'});
      res.writeHead(200, {'content-type':'audio/pcm;rate=24000;channels=1;format=s16le'});
      res.end(Buffer.alloc(4800)); return;
    }
    assert.equal(req.url, '/api/chat'); posts.push(body);
    res.writeHead(200,{'content-type':'application/json'});res.end('{"ok":true,"accepted":true}');
    for(const stream of streams) for(const action of [
      {capability:'face.mood',args:{name:'happy',intensity:500,duration_ms:100}},
      {capability:'face.say',args:{text:'Hello, owner.'}},
      {capability:'product.report',args:{status:'done'}}
    ]) stream.write(`event: action\ndata: ${JSON.stringify({type:'action',data:{...action,correlation_id:body.correlation_id}})}\n\n`);
  });
  await once(daemon.listen(0,'127.0.0.1'),'listening');
  t.after(()=>{daemon.closeAllConnections();daemon.close();});
  const deck=await pairSoftmax({...process.env,SOFTMAX_DEVICE_ID:ready.device,COGLET_DAEMON_URL:`http://127.0.0.1:${daemon.address().port}`,COMMAND_DECK_PORT:'0'});
  t.after(deck.close);
  send({hub:deck.pairing.hub,addresses:deck.pairing.addresses});
  const connected=await read(); assert.equal(connected.state,'connected');assert.ok([1,2].includes(connected.conversation_version));
  for(const source of ['voice','text']) {
    send({type:'conversation_turn',turn_id:source,text:'Hello Pip',source});
    assert.deepEqual(await read(),{type:'face_mood',turn_id:source,name:'happy',intensity:500,duration_ms:100});
    if (connected.conversation_version === 1) {
      assert.deepEqual(await read(),{type:'speech_reply',turn_id:source,text:'Hello, owner.',chunk:0,final_chunk:true});
    } else {
      assert.deepEqual(await read(),{type:'speech_reply',turn_id:source,text:'Hello, owner.',chunk:0,final_chunk:false});
      assert.deepEqual(await read(),{type:'turn_done',turn_id:source});
    }
  }
  assert.equal(posts.length,2); assert.deepEqual(posts.map(p=>p.source),['voice','text']);
});
