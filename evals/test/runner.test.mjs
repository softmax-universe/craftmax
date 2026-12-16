import test from 'node:test';
import assert from 'node:assert/strict';
import {scriptFromYaml,runScript,matches} from '../runner.mjs';
import {FakeOwner,FakeAdapter} from '../owner/fake.mjs';
import {runLoad} from '../load.mjs';
import {gradeChatHygiene} from '../jobs/score.mjs';
import {voxelIoU,layerDiff} from '../jobs/build-score.mjs';
import {tickOptions,createTickGate} from '../runner.mjs';
test('chat hygiene grades only agents, catches leaks and consecutive spam',()=>{
  const agent=text=>({role:'agent',sender:'Pip',text}),human=text=>({role:'human',text});
  assert.equal(gradeChatHygiene([agent('I’ll use pale walls and dark beams.')]).passed,true);
  for(const text of ['x=-12','Go to (1, 78, -3)','Use oak_planks','mc.query now','Calling the tool call'])
    assert.equal(gradeChatHygiene([agent(text)]).passed,false,text);
  assert.equal(gradeChatHygiene([human('x=12 oak_planks')]).passed,true);
  assert.equal(gradeChatHygiene([agent('One'),agent('Two'),agent('Three')]).passed,false);
  assert.equal(gradeChatHygiene([agent('One'),human('More?'),agent('Two')]).passed,true);
});
test('voxel IoU checks all four horizontal rotations, material and extra cells',()=>{
  const target=[{x:0,y:0,z:0,block:'stone'},{x:1,y:0,z:0,block:'oak_planks'},{x:0,y:1,z:0,block:'glass'}];
  for(let turn=0;turn<4;turn++){
    const actual=target.map(p=>{let {x,z}=p;for(let i=0;i<turn;i++)[x,z]=[-z,x];return {...p,x:x+20,y:p.y+78,z:z-10};});
    const score=voxelIoU(target,actual);assert.equal(score.voxelIoU,1);assert.equal(score.rotations.length,4);
  }
  assert.ok(voxelIoU(target,target.map(p=>({...p,block:'dirt'}))).voxelIoU<1);
  assert.equal(voxelIoU(target,[...target,{x:4,y:0,z:0,block:'stone'}]).voxelIoU,0.75);
  assert.equal(voxelIoU([],[]).voxelIoU,1);
  assert.throws(()=>voxelIoU(target,[target[0],target[0]]),/duplicate/);
});
test('ASCII layer diff detects blockstate changes including removed cells',()=>{
  const p={x:0,y:78,z:0,block:'minecraft:oak_stairs[facing=north,half=bottom]'};
  assert.equal(layerDiff([p],[{...p,block:'oak_stairs[half=bottom,facing=north]'}]).matched,1);
  const diff=layerDiff([p],[{...p,block:'oak_stairs[facing=south,half=bottom]'}]);
  assert.equal(diff.wrongState,1);assert.match(diff.ascii,/!/);
  assert.equal(layerDiff([p],[]).missing,1);
});
test('freeze during LLM gates arbitrary latency and restores ticks after errors',async()=>{
  for(const tickMode of ['sprint','frozen-step']){
    const commands=[];let release;
    const gate=createTickGate({tickMode,freezeDuringLlm:true,owned:true,command:async c=>commands.push(c)});
    await gate.start();
    const pending=gate.inference(()=>new Promise(r=>{release=r;}));
    await new Promise(r=>setImmediate(r));
    assert.equal(commands.at(-1),tickMode==='frozen-step'?'tick step stop':'tick freeze');
    await new Promise(r=>setTimeout(r,20));assert.equal(commands.at(-1),tickMode==='frozen-step'?'tick step stop':'tick freeze');
    release('reply');assert.equal(await pending,'reply');
    await gate.action(async()=>{assert.equal(commands.includes('tick unfreeze'),tickMode!=='frozen-step');});
    if(tickMode==='frozen-step')assert.deepEqual(commands.slice(-2),['tick step 20','tick step stop']);
    await assert.rejects(gate.inference(async()=>{throw Error('model failure');}),/model failure/);
    await gate.close();assert.deepEqual(commands.slice(-3),['tick sprint stop','tick unfreeze','tick rate 20']);
  }
  assert.throws(()=>createTickGate({tickMode:'sprint'}),/owned/);
  assert.throws(()=>tickOptions(['--tick-mode','oops']),/invalid/);
  assert.equal(tickOptions(['--tick-mode','frozen-step','--freeze-during-llm']).freezeDuringLlm,true);
});
test('frozen action latency never unfreezes the world and action failures stop stepping',async()=>{
  const commands=[];let release;
  const gate=createTickGate({tickMode:'frozen-step',owned:true,command:async c=>commands.push(c)});
  await gate.start();
  const pending=gate.action(()=>new Promise(r=>{release=r;}));
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(commands,['tick freeze','tick step 20']);
  await new Promise(r=>setTimeout(r,25));
  assert.deepEqual(commands,['tick freeze','tick step 20']);
  release();await pending;
  assert.equal(commands.at(-1),'tick step stop');
  await assert.rejects(gate.action(async()=>{throw Error('action failure');}),/action failure/);
  assert.equal(commands.at(-1),'tick step stop');
  await gate.close();
});
test('runner refuses hookless tick owners before touching the server and configures supported owners',async()=>{
  const commands=[],options={tickMode:'frozen-step',ownsDisposableServer:true,tickCommand:async c=>commands.push(c)};
  const script={steps:[{do:'say',args:{text:'hello'}}]};
  await assert.rejects(runScript({say:async()=>{},observe:()=>({})},script,options),/configureTicks/);
  assert.deepEqual(commands,[]);
  let gate;
  const owner={configureTicks:async o=>{gate=o.tickGate;},say:async()=>{
    await gate.inference(async()=>{assert.equal(commands.includes('tick unfreeze'),false);});
    await gate.action(async()=>{});
  },observe:()=>({})};
  await runScript(owner,script,options);
  assert.ok(commands.includes('tick step 20'));
  assert.deepEqual(commands.slice(-3),['tick sprint stop','tick unfreeze','tick rate 20']);
});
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
