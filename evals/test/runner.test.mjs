import test from 'node:test';
import assert from 'node:assert/strict';
import {scriptFromYaml,runScript,matches} from '../runner.mjs';
import {FakeOwner,FakeAdapter} from '../owner/fake.mjs';
import {runLoad} from '../load.mjs';
test('YAML rejects duplicate keys, unknown verbs, empty steps and invalid deadlines',()=>{
  for(const yaml of ['steps: []','steps: [{do: eval}]','steps: [{do: logOn, timeoutMs: -1}]',
    'steps: [{do: logOn}]\ntimeoutMs: .inf','steps: [{do: logOn}]\nsteps: []',
    ...['false','0','null','""','[]','true','"online"'].map(expect=>`steps: [{do: logOn, expect: ${expect}}]`)])
    assert.throws(()=>scriptFromYaml(yaml));
});
test('partial object expectations but exact arrays/scalars',()=>{
  assert.ok(matches({a:{b:1,c:2}},{a:{b:1}}));
  assert.ok(!matches({a:[1,2]},{a:[1]})); assert.ok(!matches({a:1},{a:'1'}));
});
test('expectations poll; mismatch times out deterministically and stops later verbs',async()=>{
  const owner=new FakeOwner(new FakeAdapter(),'o');
  await assert.rejects(runScript(owner,{timeoutMs:25,steps:[{do:'logOn',expect:{online:false}},{do:'logOff'}]}),/step 1.*timed out/);
  assert.equal(owner.observe().online,true);
});
test('verb timeout aborts cooperative work and rejects a hung backend',async()=>{
  let cancelled=false;
  const owner={say:(_a,{signal})=>new Promise(resolve=>signal.addEventListener('abort',()=>{cancelled=true;resolve();})),observe:()=>({})};
  await assert.rejects(runScript(owner,{steps:[{do:'say',args:{text:'hello'},timeoutMs:20}]}),/timed out/);
  assert.equal(cancelled,true);
  await assert.rejects(runScript({...owner,say:()=>new Promise(()=>{})},{steps:[{do:'say',args:{text:'hello'},timeoutMs:20}]}),/timed out/);
});
test('caller abort stops the script',async()=>{
  const c=new AbortController();c.abort(new Error('caller cancelled'));
  await assert.rejects(runScript({}, {steps:[{do:'logOn'}]}, {signal:c.signal}),/caller cancelled/);
});
test('backend failures propagate rather than becoming successful expectations',async()=>{
  await assert.rejects(runScript({logOn:async()=>{throw new Error('connection refused');}},{steps:[{do:'logOn'}]}),/connection refused/);
});
test('1,000 wire-level owners at one instruction per simulated minute',async t=>{
  const result=await runLoad();
  assert.equal(result.owners,1000);assert.equal(result.completed,60000);assert.equal(result.completed,result.expected);
  assert.equal(result.retainedEvents,1000); assert.equal(result.emittedEvents,result.expected);
  t.diagnostic(JSON.stringify(result));
});
test('timed-out pending Mineflayer join closes its transport, including explicit logOff', {timeout:10000},async t=>{
  const {default:net}=await import('node:net');
  const {PlayerOwner}=await import('../owner/player.mjs');
  const sockets=new Set();let accepted;
  const server=net.createServer(socket=>{sockets.add(socket);socket.on('data',()=>{});socket.once('close',()=>sockets.delete(socket));accepted?.();});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{for(const socket of sockets)socket.destroy();await new Promise(r=>server.close(r));});
  for(const mode of ['timeout','logOff']) {
    const p=new PlayerOwner({port:server.address().port,username:'TimeoutOwner'});
    const connected=new Promise(resolve=>{accepted=resolve;});
    const result=runScript(p,{steps:[{do:'logOn',timeoutMs:500}]}).then(()=>null,e=>e);
    await connected;
    if(mode==='logOff')await p.logOff();
    assert.match((await result).message,mode==='timeout'?/timed out/:/logged off/);
    await p.logOff();
    const deadline=Date.now()+2000;
    while(sockets.size && Date.now()<deadline)await new Promise(r=>setTimeout(r,10));
    assert.equal(sockets.size,0,'pending socket leaked');assert.equal((await p.observe()).online,false);
  }
});
