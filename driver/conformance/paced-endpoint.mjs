// Real Connector + real Java Endpoint; Java test supplies 100 server-agnostic fixture bodies.
// Not a Paper scale/capacity claim. No provider/model/network service beyond loopback.
import assert from 'node:assert/strict';
import { Connector } from '../src/client.mjs';
const c=new Connector({url:process.argv[2],token:'fixture-token',pace:true});
try {
  await c.connect();
  const results=await Promise.all(Array.from({length:10000},(_,i)=>c.act('mc.stop',`h_fixture_${i%100}`,{}, {id:`load-${i}`})));
  assert.equal(results.length,10000);
  assert.equal(results.filter(r=>r.result?.code==='rate_limited').length,0);
  assert.ok(results.every(r=>r.result?.status==='done' && r.result?.code==='stopped'));
  assert.deepEqual(c.violations,[]);
  console.log('paced endpoint: actions=10000 bodies=100 done=10000 rate_limited=0 violations=0');
} finally { c.close(); }
