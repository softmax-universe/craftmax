import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,mkdir,writeFile,access,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {createRequire} from 'node:module';
import {once} from 'node:events';
const {WebSocket}=createRequire(new URL('../../connector/package.json',import.meta.url))('ws');
import {execFile,spawn} from 'node:child_process';
import {Connector} from '../../connector/index.mjs';
import {createLoopback} from './aide-loopback.mjs';
import {createOffline} from './offline.mjs';
import {runDemo} from './run.mjs';
import {renderChat,ticketAlias} from './demo-scenarios.mjs';
import {until} from './support.mjs';
import {refreshWithOwner} from './live.mjs';
const exec=promisify(execFile);
import {FixtureAide,config as fixtureConfig} from '../../skills/cogent/tests/fixture.mjs';
const temporary=async t=>{const p=await mkdtemp(join(tmpdir(),'cogent-test-'));t.after(()=>rm(p,{recursive:true,force:true}));return p;};
const json=async p=>JSON.parse(await readFile(p,'utf8'));
async function peer(t,options={}) {
  const root=await temporary(t);
  const fixture=await createOffline({FixtureAide,fixtureConfig,...options});
  const connector=new Connector({servers:[fixture.server],textSafety:{root:join(root,'ledger'),context:()=>({owner:fixture.owner,available:true,policy:{data_class:'adult',mode:'blocklist-moderation',owner_online:true,reply_allowed:true,reply_chars:{adult:300,minor:120}}})}});
  let loop;
  t.after(async()=>{await loop?.close();connector.stop();await fixture.close();});
  loop=await createLoopback({connector,body:fixture.body,owner:fixture.owner,renderChat,onOwnerRequest:options.onOwnerRequest});
  await loop.ready();await until(()=>connector.routes.has(fixture.body));
  return {loop,fixture,connector};
}
test('all three paths use real policy, simulator, bridge receipts and deduplicated JSONL', {timeout:30000},async t=>{
  const parent=await temporary(t),out=join(parent,'fresh');
  // Child isolation matters: the pack deliberately maintains its hot-loaded registry.
  const runner=fileURLToPath(new URL('./run.mjs',import.meta.url));
  const {stdout}=await exec(process.execPath,[runner,'--offline','--out',out],{cwd:parent,timeout:25000});
  assert.match(stdout,/"status":"passed"/);
  const report=await json(join(out,'report.json'));
  assert.deepEqual(report.paths,['recall','synthesis-hot-load','ticket-refresh']);
  assert.equal(report.generationCalls,1);assert.equal(report.simulationCalls,1);
  assert.equal(report.acts.length,5);
  for(const act of report.acts){assert.equal(act.raw.source,'adapter');assert.equal(act.result.code,'arrived');}
  for(const chat of report.chats){assert.equal(chat.receipt.source,'adapter');assert.equal(chat.shown,chat.rendered);}
  const lines=(await readFile(join(out,'tickets.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(lines.length,1);assert.equal(report.tickets[0].ticket_id,lines[0].ticket_id);
  assert.equal(report.tickets[0].id,ticketAlias(lines[0].ticket_id));
  const pending=await json(join(out,'policy/pending-tickets.json'));
  assert.equal(pending.tickets[0].status,'resolved');
  await assert.rejects(access(join(out,'policy/policy.lock')), {code:'ENOENT'});
});
for(const modes of [[],['--offline','--disposable']])test(`explicit exclusive mode required: ${modes.join(' ')||'none'}`,async t=>{
  const parent=await temporary(t),out=join(parent,'out');
  await assert.rejects(exec(process.execPath,['examples/cogent-e2e/run.mjs',...modes,'--out',out]),e=>e.code===1&&/choose exactly one mode/.test(e.stderr));
  await assert.rejects(access(out),{code:'ENOENT'});
});
test('removed sibling option is refused before creating output',async t=>{
  const parent=await temporary(t),out=join(parent,'out');
  const obsolete='--'+['coglet','dir'].join('-');
  await assert.rejects(exec(process.execPath,['examples/cogent-e2e/run.mjs','--offline',obsolete,'absent','--out',out]),e=>e.code===1&&/usage: run.mjs/.test(e.stderr));
  await assert.rejects(access(out),{code:'ENOENT'});
});
for(const kind of ['empty','checkpoint','skill','ticket','symlink'])test(`output refuses ${kind} residue without deletion`,async t=>{
  const parent=await temporary(t),out=join(parent,'used');
  if(kind==='symlink')await symlink(join(parent,'absent'),out);
  else{await mkdir(out);if(kind!=='empty')await writeFile(join(out,kind),'uncertain');}
  await assert.rejects(runDemo({offline:true,out}),/already exists/);
  if(!['empty','symlink'].includes(kind))assert.equal(await readFile(join(out,kind),'utf8'),'uncertain');
});
test('fresh state before terminal reply is accepted without a heartbeat; repeated acts are paced', {timeout:10000},async t=>{
  const {loop,fixture}=await peer(t,{heartbeatMs:0,stateBeforeReply:true});
  await assert.rejects(loop.io.act('mc_goto',{body:'wrong'},'craftmax'),/wrong pinned body/);
  await assert.rejects(loop.io.registry('wrong'),/wrong configured app/);
  const call=()=>loop.io.act('mc_goto',{body:fixture.body,args:{x:2,y:78,z:0,r:1},deadline_s:10},'craftmax');
  const start=performance.now();
  assert.equal((await call()).code,'arrived');
  const state=await loop.io.pull('mc_state',{body:fixture.body},'craftmax');
  assert.equal(state.data.pos.x,2);
  assert.equal((await call()).code,'arrived');
  assert.ok(performance.now()-start>=200,'two actions must not burst through adapter quotas');
});
test('offline restart holds heartbeats until hello and starts a new event sequence', {timeout:10000},async t=>{
  t.mock.timers.enable({apis:['setInterval']});
  const fixture=await createOffline({FixtureAide,fixtureConfig,heartbeatMs:5});
  const sockets=[];
  t.after(async()=>{for(const ws of sockets)ws.terminate();await fixture.close();});
  async function connect(previous){
    const ws=new WebSocket(fixture.server.url),frames=[];
    sockets.push(ws);ws.on('message',bytes=>frames.push(JSON.parse(bytes)));
    await once(ws,'open');
    if(previous){
      const closed=once(previous,'close');
      previous.send(JSON.stringify({jsonrpc:'2.0',id:'stale-hello',method:'hello',params:{token:fixture.server.token}}));
      await closed;
    }
    // Force heartbeat callbacks before hello; its reply flushes prior frames.
    t.mock.timers.tick(40);
    ws.send(JSON.stringify({jsonrpc:'2.0',id:'hello',method:'hello',params:{token:fixture.server.token}}));
    await until(()=>frames.some(m=>m.method==='mc.state'));
    assert.equal(frames[0].id,'hello','no adapter events before hello');
    const events=frames.filter(m=>m.method);
    assert.equal(events[0].method,'body.appeared');
    assert.deepEqual(events.map(m=>m.params.seq),events.map((_,i)=>i+1));
    ws.send(JSON.stringify({jsonrpc:'2.0',id:'hello-again',method:'hello',params:{token:fixture.server.token}}));
    await until(()=>frames.some(m=>m.id==='hello-again')&&frames.filter(m=>m.method).length>=4);
    const repeated=frames.filter(m=>m.method);
    assert.deepEqual(repeated.map(m=>m.params.seq),repeated.map((_,i)=>i+1),'repeated hello must not reset sequence');
    return ws;
  }
  const first=await connect();
  const replacement=await connect(first);
  const closed=once(replacement,'close');
  await fixture.refresh({resetSeq:true});await closed;
  await connect();
});
test('host-targeted notification survives refresh without reviving stale command reply custody',async t=>{
  const {loop,fixture}=await peer(t);
  const bridge=loop.bridge;
  assert.equal(bridge.prepareCommand(null).commit(),true);
  const custody=bridge.replyCustody;
  await fixture.refresh();
  await loop.ready();
  await until(()=>bridge.connector.routes.get(fixture.body)!==custody.route && bridge.ready);
  const seq=bridge.chatSeq;
  await loop.io.chat('Minecraft go-to: done');
  assert.equal(loop.chats.at(-1).shown,'The Minecraft demo task is done.');
  assert.equal(bridge.replyCustody,custody,'host notification must not manufacture command admission');
  assert.equal(bridge.chatSeq,seq,'host notification is an explicitly targeted actuator, not untagged cogent chat');
});
test('registration refresh resets state epoch without replaying work', {timeout:10000},async t=>{
  const {loop,fixture}=await peer(t);
  await loop.io.act('mc_goto',{body:fixture.body,args:{x:2,y:78,z:0,r:1},deadline_s:10},'craftmax');
  await loop.io.pull('mc_state',{body:fixture.body},'craftmax');
  const registrations=loop.registrations.length,acts=loop.acts.length;
  await fixture.refresh({resetSeq:true});
  await until(()=>loop.registrations.length>registrations);
  await loop.io.pull('mc_state',{body:fixture.body},'craftmax');
  assert.equal(loop.acts.length,acts,'refresh must not resubmit an action');
  assert.ok(loop.registrations.at(-1).actuators.some(a=>a.name==='mc_collect'));
});

test('unadvertised operation is refused before adapter dispatch', {timeout:10000},async t=>{
  const {loop,fixture}=await peer(t);
  await assert.rejects(loop.io.act('mc_collect',{body:fixture.body,args:{}},'craftmax'),{code:'invalid'});
  assert.equal(loop.acts.length,1);assert.equal(loop.acts[0].result,undefined);
  assert.equal(fixture.world.calls.filter(c=>c.method==='act').length,0);
});
test('close joins in-flight owner callback and releases pending fresh-state waiters', {timeout:10000},async t=>{
  let entered=false,finished=false,release;
  const barrier=new Promise(r=>{release=r;});
  const {loop,fixture}=await peer(t,{onOwnerRequest:async()=>{entered=true;await barrier;finished=true;}});
  fixture.request('go to 2 78 0');await until(()=>entered);
  let closed=false;const closing=loop.close().then(()=>{closed=true;});
  await new Promise(r=>setTimeout(r,40));assert.equal(closed,false);
  release();await closing;assert.equal(finished,true);
  await assert.rejects(loop.io.registry('craftmax'),/closed/);
});
for(const control of ['/quit','stop'])test(`interactive ${control} exits and removes policy lock with stdin still open`,{timeout:10000},async t=>{
  const parent=await temporary(t),out=join(parent,'interactive');
  const child=spawn(process.execPath,['examples/cogent-e2e/run.mjs','--offline','--interactive','--out',out]);
  t.after(()=>child.kill('SIGKILL'));
  let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b;});child.stderr.on('data',b=>{stderr+=b;});
  const exited=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>resolve(code));});
  await until(()=>stdout.includes('/quit exits'));
  // A real policy must own its lock before either termination path is exercised.
  await until(async()=>{try{await access(join(out,'policy/policy.lock'));return true;}catch{return false;}});
  child.stdin.write(control+'\n');
  assert.equal(await exited,control==='/quit'?0:1,stderr);
  if(control==='stop')assert.match(stderr,/ambiguous or control request/);
  await assert.rejects(access(join(out,'policy/policy.lock')),{code:'ENOENT'});
});

test('Paper refresh publishes capabilities only after owner rejoin, and stays stopped on failure',async()=>{
  for(const fail of [false,true]){
    const calls=[];
    let release;
    const joined=new Promise(resolve=>{release=resolve;});
    const connector={stop(){calls.push('stop');},start(){calls.push('start');}};
    const refreshing=refreshWithOwner(connector,{
      leave(){calls.push('leave');},
      async down(){calls.push('down');},
      async up(){calls.push('up');},
      async join(){calls.push('join');await joined;if(fail)throw Error('owner absent');},
    });
    await until(()=>calls.includes('join'));
    assert.deepEqual(calls,['stop','leave','down','up','join']);
    release();
    if(fail){await assert.rejects(refreshing,/owner absent/);assert.ok(!calls.includes('start'));}
    else{await refreshing;assert.equal(calls.at(-1),'start');}
  }
});

test('chat renderer refuses arbitrary prose and preserves exact ticket alias',()=>{
  const id='01234567-89ab-cdef-0123-456789abcdef',alias=ticketAlias(id);
  assert.match(alias,/^factory-[a-p]{32}$/);
  assert.equal(renderChat(`Minecraft missing mc.collect: Factory ticket ${alias}.`),`Minecraft Factory ticket ${alias} is pending.`);
  assert.equal(renderChat(`Minecraft capability ready: mc.collect (ticket ${alias}).`),`Minecraft Factory ticket ${alias} is ready. Please ask again.`);
  assert.throws(()=>renderChat('untrusted https://example.com'),/unrecognized/);
  assert.throws(()=>ticketAlias('not-a-uuid'),/UUID/);
});
test('offline replacement retires old hello and fences old operation completion', {timeout:5000}, async t=>{
  const fixture=await createOffline({FixtureAide,fixtureConfig,heartbeatMs:0});
  t.after(()=>fixture.close());
  const open=async()=>{const ws=new WebSocket(fixture.server.url);t.after(()=>ws.terminate());await once(ws,'open');return ws;};
  const hello=ws=>ws.send(JSON.stringify({jsonrpc:'2.0',id:'hello',method:'hello',params:{token:'offline-demo'}}));
  const old=await open(),retired=once(old,'close');
  const active=await open(),messages=[];
  active.on('message',bytes=>messages.push(JSON.parse(bytes)));
  await retired;
  hello(old); // A delayed hello on the retired transport cannot authenticate active.
  active.ping();await once(active,'pong');
  assert.equal(messages.length,0);
  hello(active);while(messages.length<3)await once(active,'message');
  let release,entered;
  const started=new Promise(r=>{entered=r;});
  fixture.world.act=async()=>{entered();return new Promise(r=>{release=r;});};
  active.send(JSON.stringify({jsonrpc:'2.0',id:'old-act',method:'mc.goto',params:{args:{}}}));
  await started;
  const replaced=once(active,'close'),next=await open(),fresh=[];
  next.on('message',bytes=>fresh.push(JSON.parse(bytes)));
  await replaced;
  hello(next);while(fresh.length<3)await once(next,'message');
  release({status:'done',code:'arrived'});
  await new Promise(r=>setImmediate(r));
  next.ping();await once(next,'pong');
  assert.deepEqual(fresh.map(m=>m.id??m.method),['hello','body.appeared','mc.state']);
  assert.equal(fresh[1].params.seq,1);
});
test('offline heartbeat cannot precede hello and each reconnect starts a fresh sequence', {timeout:5000}, async t=>{
  let heartbeat;
  t.mock.method(globalThis,'setInterval',callback=>{heartbeat=callback;return null;});
  const fixture=await createOffline({FixtureAide,fixtureConfig});
  t.after(()=>fixture.close());
  for(let connection=0;connection<2;connection++) {
    const ws=new WebSocket(fixture.server.url),messages=[];
    t.after(()=>ws.terminate());
    ws.on('message',bytes=>messages.push(JSON.parse(bytes)));
    await once(ws,'open');
    // Exercise the exact heartbeat-between-accept-and-hello interleaving.
    heartbeat();
    ws.send(JSON.stringify({jsonrpc:'2.0',id:'hello',method:'hello',params:{token:'offline-demo'}}));
    while(messages.length<3)await once(ws,'message');
    assert.equal(messages[0].id,'hello','authentication response must precede all notifications');
    assert.equal(messages[1].method,'body.appeared');
    assert.equal(messages[1].params.seq,1,'sequence must reset on every connection');
    assert.equal(messages[2].method,'mc.state');
    assert.equal(messages[2].params.seq,2);
    heartbeat();
    await once(ws,'message');
    assert.equal(messages[3].params.seq,3);
    ws.close();await once(ws,'close');
  }
});