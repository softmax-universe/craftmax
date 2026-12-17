import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { launch } from '../run.mjs';

test('Softmax voice/text companion HTTP contract maps correlated daemon speech and mood', async t => {
  const streams = new Set(), posts = [];
  const daemon = createServer(async (req, res) => {
    if (req.url === '/api/stream') {
      streams.add(res); res.writeHead(200, { 'content-type': 'text/event-stream' }); res.flushHeaders();
      res.write('event: snapshot\ndata: {"type":"snapshot","data":{"text":"never speak history"}}\n\n');
      res.on('close', () => streams.delete(res)); return;
    }
    let raw = ''; for await (const c of req) raw += c;
    const body = JSON.parse(raw); posts.push(body);
    res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"ok":true,"accepted":true}');
    const emit = data => { for (const stream of streams) stream.write(`event: action\ndata: ${JSON.stringify({type:'action',data})}\n\n`); };
    emit({ capability:'product.report', correlation_id:body.correlation_id, args:{status:'planning'} });
    emit({ capability:'face.say', correlation_id:'unrelated', args:{text:'private sibling'} });
    emit({ capability:'face.mood', correlation_id:body.correlation_id, args:{name:'happy',intensity:800,duration_ms:500} });
    emit({ capability:'face.say', correlation_id:body.correlation_id, args:{text:'On it.'} });
    emit({ capability:'product.report', correlation_id:body.correlation_id, args:{status:'working'} });
    emit({ capability:'face.say', correlation_id:body.correlation_id, args:{text:'Hello from Pip.'} });
    emit({ capability:'product.report', correlation_id:body.correlation_id, args:{status:'done'} });
  });
  await once(daemon.listen(0,'127.0.0.1'),'listening');
  t.after(() => { daemon.closeAllConnections(); daemon.close(); });
  const ui = await launch({ COGLET_DAEMON_URL:`http://127.0.0.1:${daemon.address().port}`, COMMAND_DECK_PORT:'0' });
  t.after(ui.close);
  for (const source of ['voice','text']) {
    const id = `turn-${source}`, abort = new AbortController();
    const stream = await fetch(ui.origin + `/api/stream?turn_id=${id}`, {signal:abort.signal});
    const reading = stream.text();
    const response = await fetch(ui.origin+'/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({text:'hello',turn_id:id,source})});
    assert.equal(response.status,200);
    const output = await reading;
    const events = output.trim().split('\n\n').map(line => JSON.parse(line.slice(6)));
    assert.deepEqual(events,[{type:'face_mood',turn_id:id,name:'happy',intensity:800,duration_ms:500},{type:'speech_reply',turn_id:id,text:'On it.',chunk:0,final_chunk:false},{type:'speech_reply',turn_id:id,text:'Hello from Pip.',chunk:1,final_chunk:true}]);
    assert.match(posts.at(-1).correlation_id,/^[0-9a-f]{32}$/);
    assert.deepEqual(posts.at(-1),{text:'hello',correlation_id:posts.at(-1).correlation_id,steering:false,source});
    abort.abort();
  }
  assert.equal((await fetch(ui.origin+'/api/stream?turn_id=bad%20id')).status,400);
  const post = value => fetch(ui.origin+'/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(value)});
  const before = posts.length;
  assert.equal((await post({text:'offline',turn_id:'absent',source:'voice'})).status,400);
  const abort = new AbortController();
  const cancelled = await fetch(ui.origin+'/api/stream?turn_id=cancelled',{signal:abort.signal});
  assert.equal((await fetch(ui.origin+'/api/stream?turn_id=cancelled')).status,400);
  assert.equal((await fetch(ui.origin+'/api/stream?turn_id=foreign',{headers:{origin:'https://foreign.invalid'}})).status,403);
  assert.equal((await post({text:'bad',turn_id:'cancelled',source:'partial'})).status,400);
  abort.abort(); await cancelled.body.cancel().catch(()=>{});
  // Wait for close to propagate to the server; no automatic resubmission.
  for(let n=0;n<50 && streams.size;n++) await new Promise(r=>setTimeout(r,2));
  assert.equal((await post({text:'late',turn_id:'cancelled',source:'voice'})).status,400);
  assert.equal(posts.length,before);
});
