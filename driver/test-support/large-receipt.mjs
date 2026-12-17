// Launched by SecureEndpointTest: real Java endpoint -> production SDK, no Paper.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Connector} from '@softmax/craftmax-client';
const [url, dir] = process.argv.slice(2);
const c = new Connector({url, token:'fixture-token', tls:{ca:readFileSync(join(dir,'ca.pem'))}});
try {
  const hello = await c.connect();
  assert.ok(hello.limits.state_bytes_max <= 65536);
  const pos = i => ({x:-30000000+i,y:-2048,z:-30000000});
  const changed = Array.from({length:2000}, (_,i) => ({pos:pos(i),from:'fixture:'+'a'.repeat(120),to:'fixture:'+'b'.repeat(120)}));
  const skipped = Array.from({length:2000}, (_,i) => ({pos:pos(i),code:'not_in_claim'}));
  for (const id of ['changed','skipped']) {
    const message = await c.act('mc.fill_area','h_fixture', {
      x:-30000000,y:-2048,z:-30000000,x2:-29998001,y2:-2048,z2:-30000000,block:'fixture:'+'b'.repeat(120),
    }, {id});
    assert.deepEqual(message.result, {
      status:'done',code:'area_filled',note:'界'.repeat(1000),evidence:{
        changed:id==='changed'?changed:[],skipped:id==='skipped'?skipped:[],completed:id==='changed'?2000:0,
      },
    });
    const bytes = Buffer.byteLength(JSON.stringify(message));
    assert.ok(bytes > 65536 && bytes <= 1024*1024, `${id}: ${bytes} bytes`);
    assert.equal(c.closed,null,'receipt must not disconnect');
    console.log(`${new URL(url).protocol} ${id}: ${bytes} bytes delivered intact`);
  }
  assert.deepEqual(c.violations,[],'SDK validates receipt evidence against the operation schema');
  // The larger outbound allowance must not widen the Java request decoder.
  const closed = c.whenClosed();
  if (url.startsWith('tls:')) c.ws._socket.write(Buffer.alloc(65537,120));
  else c.ws.send('x'.repeat(65537));
  assert.equal((await closed).code,1009);
} finally { c.close(); }
