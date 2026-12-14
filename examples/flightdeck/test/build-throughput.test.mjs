// Build throughput: out_of_reach auto-approach, TTS retry/status reporting, queue-while-busy.
import test from 'node:test';
import assert from 'node:assert/strict';
import {actWithApproach,approachTarget} from '../native-approach.mjs';
import {providerTTS} from '../../../connector/voice/tts.mjs';
import {voiceRoutes} from '../voice.mjs';
import {createServer} from 'node:http';
import {once} from 'node:events';

const done=code=>({source:'adapter',result:{status:'done',code}});
const reach={source:'adapter',result:{status:'rejected',code:'out_of_reach'}};

test('out_of_reach in creative-sandbox moves within reach and retries exactly once',async()=>{
  const calls=[];
  const act=async(op,args)=>{calls.push([op,args]);return op==='mc.goto'?done('arrived'):calls.length===1?reach:done('placed');};
  const steps=[];
  const out=await actWithApproach({act,op:'mc.fill_area',args:{x:0,y:70,z:0,x2:10,y2:72,z2:4,block:'minecraft:stone'},playProfile:'creative-sandbox',onStep:s=>steps.push(s)});
  assert.equal(out.result.code,'placed');
  assert.deepEqual(calls.map(c=>c[0]),['mc.fill_area','mc.goto','mc.fill_area']);
  assert.deepEqual(calls[1][1],{x:5,y:71,z:2,r:1});
  assert.equal(steps[0].ok,true);
});
test('approach radius 1 lands inside 4-block 3D reach when Y differs',()=>{
  const t=approachTarget('mc.place',{x:10,y:74,z:10});
  assert.equal(t.r,1);
  const yDelta=3.5; // live demo: XZ stop plus vertical eye/block offset
  assert.ok(Math.hypot(t.r,yDelta)<4);
  assert.ok(Math.hypot(2,yDelta)>=4,'r=2 is the out_of_reach miss after goto');
});
test('bench recovery closes the radius-2 arrival dead zone before retrying place', async () => {
  const args = {x:248,y:77,z:9,block:'minecraft:oak_planks'};
  // Geometry port: an intervening placed row occludes the radius-2 stance.
  // Native LOS remains authoritative; this is a host recovery regression only.
  let distance = 2, placements = 0;
  const calls = [];
  const act = async (op, target) => {
    calls.push(op);
    if (op === 'mc.goto') { distance = target.r; return done('arrived'); }
    placements++;
    return distance > 1 ? reach : done('placed');
  };
  const result = await actWithApproach({act,op:'mc.place',args,playProfile:'creative-sandbox'});
  assert.equal(result.result.code,'placed');
  assert.equal(placements,2);
  assert.deepEqual(calls,['mc.place','mc.goto','mc.place']);
});
test('auto-approach never loops, ignores other profiles/ops and surfaces the original refusal on failure',async()=>{
  let n=0;const always=async()=>{n++;return reach;};
  const moved=async(op)=>op==='mc.goto'?done('arrived'):(n++,reach);
  assert.equal((await actWithApproach({act:moved,op:'mc.place',args:{x:1,y:2,z:3},playProfile:'creative-sandbox'})).result.code,'out_of_reach');
  assert.equal(n,2,'one retry only');
  n=0;await actWithApproach({act:always,op:'mc.place',args:{x:1,y:2,z:3},playProfile:'survival'});assert.equal(n,1);
  n=0;await actWithApproach({act:always,op:'mc.goto',args:{x:1,y:2,z:3},playProfile:'creative-sandbox'});assert.equal(n,1);
  const failed=async(op)=>op==='mc.goto'?{source:'adapter',result:{status:'rejected',code:'no_path'}}:reach;
  assert.equal((await actWithApproach({act:failed,op:'mc.clear_area',args:{x:1,y:2,z:3},playProfile:'creative-sandbox'})).result.code,'out_of_reach');
  const throws=async(op)=>{if(op==='mc.goto')throw Error('revoked');return reach;};
  assert.equal((await actWithApproach({act:throws,op:'mc.place',args:{x:1,y:2,z:3},playProfile:'creative-sandbox'})).result.code,'out_of_reach');
  assert.equal(approachTarget('mc.place',{x:'1'}),undefined);
});

test('area recovery requires a confirmed zero-change reach refusal', async () => {
  for (const op of ['mc.fill_area', 'mc.clear_area']) {
    for (const [source, evidence, truncated, recover] of [
      ['adapter', { changed: [], completed: 0 }, false, true],
      ['adapter', { changed: [{ x: 1, y: 70, z: 0 }], completed: 1 }, false, false],
      ['adapter', { changed: [], completed: 1 }, false, false],
      ['adapter', {}, false, false],
      ['adapter', { changed: [], completed: 0 }, true, false],
      ['protocol', { changed: [], completed: 0 }, false, false],
    ]) {
      const receipt = { source, truncated, result: { status: 'failed', code: 'interrupted', note: 'out_of_reach', evidence } };
      const calls = [];
      const act = async name => {
        calls.push(name);
        return calls.length === 1 ? receipt : done(name === 'mc.goto' ? 'arrived' : 'completed');
      };
      const result = await actWithApproach({ act, op, args: { x: 0, y: 70, z: 0 }, playProfile: 'creative-sandbox' });
      assert.deepEqual(calls, recover ? [op, 'mc.goto', op] : [op]);
      if (!recover) assert.equal(result, receipt);
    }
  }
});

test('TTS rejects unbounded or malformed retry configuration',()=>{
  for (const retries of [-1, 3, Infinity, NaN, 0.5, '2'])
    assert.throws(()=>providerTTS({key:'k',retries}), /retries/);
  for (const backoffMs of [-1, Infinity, NaN, 2001])
    assert.throws(()=>providerTTS({key:'k',backoffMs}), /backoff/);
});

const resp=(status,body='audio')=>new Response(status<300?body:'provider secret detail',{status});
test('TTS retries transient failures with bounded backoff and reports the real HTTP status',async()=>{
  const sleeps=[];let calls=0;
  const speak=providerTTS({key:'k',sleep:async ms=>sleeps.push(ms),transport:async()=>++calls<3?resp(503):resp(200,'ok')});
  assert.equal((await speak('hi',{})).toString(),'ok');
  assert.equal(calls,3);assert.deepEqual(sleeps,[250,500]);
  calls=0;
  const down=providerTTS({key:'k',sleep:async()=>{},transport:async()=>{calls++;return resp(500);}});
  await assert.rejects(down('hi',{}),e=>e.status===500&&e.attempts===3&&/HTTP 500/.test(e.message)&&!/secret/.test(e.message));
  assert.equal(calls,3,'bounded');
});
test('TTS keeps HTTP status and retry count when an errored response body cannot cancel', async () => {
  for (const [status, attempts] of [[503, 3], [401, 1]]) {
    let calls = 0;
    const speak = providerTTS({ key: 'k', sleep: async () => {}, transport: async () => {
      calls++;
      const body = new ReadableStream({ start(controller) { controller.error(Error('socket reset')); } });
      return new Response(body, { status });
    } });
    await assert.rejects(speak('hi', {}), { message: `TTS failed (HTTP ${status})`, status, attempts });
    assert.equal(calls, attempts);
  }
});

test('TTS does not retry auth/validation errors and wraps network faults',async()=>{
  let calls=0;
  const bad=providerTTS({key:'k',sleep:async()=>{},transport:async()=>{calls++;return resp(401);}});
  await assert.rejects(bad('hi',{}),e=>e.status===401&&e.attempts===1);assert.equal(calls,1);
  calls=0;
  const net=providerTTS({key:'k',retries:1,sleep:async()=>{},transport:async()=>{calls++;throw Object.assign(Error('boom'),{code:'ECONNRESET'});}});
  await assert.rejects(net('hi',{}),e=>/network error/.test(e.message)&&e.attempts===2);assert.equal(calls,2);
});
test('voice route logs the HTTP status and returns it to the client instead of a generic TTS error',async t=>{
  const logs=[];
  const speak=providerTTS({key:'k',retries:0,transport:async()=>resp(429)});
  const route=voiceRoutes({sidecar:{thread:'t',view:{chat:[{id:'r',thread:'t',role:'assistant',text:'Hi.'}]}},speak,log:m=>logs.push(m)});
  const server=createServer((req,res)=>{
    const json=(s,b)=>res.writeHead(s,{'content-type':'application/json'}).end(JSON.stringify(b));
    route(req,res,json).catch(e=>json(400,{error:e.message}));
  });
  await once(server.listen(0,'127.0.0.1'),'listening');t.after(()=>{server.closeAllConnections();server.close();});
  const r=await fetch(`http://127.0.0.1:${server.address().port}/api/voice/tts`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:'r',format:'mp3'})});
  assert.equal(r.status,400);
  assert.match((await r.json()).error,/TTS failed \(HTTP 429\); check server configuration/);
  assert.match(logs[0],/status=429/);
});