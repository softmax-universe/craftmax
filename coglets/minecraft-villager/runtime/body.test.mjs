import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import {NativeBody,NativeClock} from './body.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));

test('clock uses send-side upper bound, not a latency-created budget',()=>{
  const c=new NativeClock();assert.throws(()=>c.now(1),/uncalibrated/);
  // True native epoch offset=1000us. Send at100ms; native samples at110ms;
  // parent receives at150ms. The naive receive-side mapping would be -39000us.
  c.observe(111000,100);
  assert.equal(c.now(150),162000); // true now151000; conservative by11ms
  c.observe(202000,200); // tighter send-side sample, true now201000
  assert.equal(c.now(210),213000);assert.equal(c.now(205),213000); // no regression
  assert.throws(()=>c.observe(NaN,0),/invalid/);
});
async function start(t,onLoss) {
  const binary=process.env.CRAFTMAX_NATIVE_BODY;
  assert.ok(binary,'check.py must supply the actual native serve-body binary');
  const temp=await mkdtemp(join(tmpdir(),'craftmax-native-body-'));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const source=join(temp,'source');const recipe=join(temp,'recipe');const policy=join(temp,'policy');
  await writeFile(source,await (await import('node:fs/promises')).readFile(join(root,'src/lib.rs')));
  await writeFile(recipe,'cargo build --offline --locked --release --target wasm32-wasip1');
  await writeFile(policy,'actual private IPC test; synthetic terminal receipts only');
  const body=await NativeBody.start({binary:resolve(binary),timeoutMs:90_000,onLoss,
    args:[join(root,'target/wasm32-wasip1/release/craftmax_minecraft_villager.wasm'),
      join(root,'personas/tavi.json'),'h_tavi','owned-paper',source,recipe,policy,join(temp,'state'),'recorded-offline']});
  return body;
}
const observation=sequence=>({sequence,active:true,nearby:null,said:null,click:null});
test('real native child: calibrated deadlines, assigned-only work, terminal report and clean exit',async t=>{
  const losses=[];const body=await start(t,e=>losses.push(e.message));
  try {
    const sampled=(await body.exchange({op:'clock'})).logical_time_us;
    assert.ok(body.clock.now()>=sampled,'parent last-hop estimate must not underestimate native clock');
    const first=await body.exchange({op:'tick',observation:observation(0),answer:null});
    assert.equal(first.actions,undefined);assert.ok(first.llm_requests[0].id);
    const next=await body.exchange({op:'tick',observation:observation(1),answer:{request:first.llm_requests[0].id,output:{landmark:1,line:null}}});
    assert.equal(next.actions,undefined);assert.ok(next.assigned.length);
    for(const assigned of next.assigned) {
      assert.equal(assigned.owner,body.config.coglet);assert.equal(assigned.executor,body.config.executor);
      assert.ok(body.clock.now()<assigned.deadline,'actual fresh assignment still has actuator budget');
      const report=Object.fromEntries(['request','owner','executor','turn','call','epoch','deadline'].map(k=>[k,assigned[k]]));
      Object.assign(report,{status:'succeeded',summary:'synthetic IPC test receipt'});
      assert.equal((await body.exchange({op:'complete',report})).completed,assigned.request);
    }
    const result=await body.close();assert.deepEqual(result,{code:0,signal:null});assert.deepEqual(losses,[]);
  } catch(error) {await body.abort();throw error;}
});
test('real malformed input fences parent before rejecting and reaps the owned child',async t=>{
  let fenced=false,losses=0;const body=await start(t,()=>{fenced=true;losses++;});
  const pending=body.exchange({op:'tick',observation:{arbitrary:'not authorized'},answer:null});
  await assert.rejects(pending,/native body/);
  assert.equal(fenced,true);assert.equal(losses,1);
  await body.abort();assert.equal(losses,1);
  await assert.rejects(body.exchange({op:'clock'}),/closed/);
});
