import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Connector} from '../index.mjs';
import {GroundingCommands,freshOwnerCommand} from '../owner-grounding.mjs';
import {Aide2Bridge,registration} from '../aide2.mjs';
import {localRelay} from '../local-relay.mjs';
import {createServer} from 'node:http';
import {once} from 'node:events';
import WebSocket from 'ws';
import {endpoint,until,bodyId} from './endpoint.mjs';
import {snapshot} from './owner-grounding-recording.mjs';
const owner='p_owner1',body=bodyId(1);
async function setup(t,data_class='minor',log) {
  const e=await endpoint(t,{hold:true}),root=mkdtempSync(join(tmpdir(),'grounding-text-'));
  const context={owner,available:true,custody:'fixture-generation',policy:{data_class,owner_online:true,reply_allowed:true,mode:'strict-allowlist'}};
  e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}}}));
  e.hold=false;
  const c=new Connector({servers:[e.config],minIntervalMs:1,log,textSafety:{root,context:()=>context.available?context:null}});
  t.after(()=>{c.stop();rmSync(root,{recursive:true,force:true});});c.start();await until(()=>c.routes.has(body));
  const commands=new GroundingCommands(c);let live=true;
  const capture=s=>commands.capture(body,owner,s,()=>live,{presenceEpoch:snapshot.presence_epoch,stopEpoch:snapshot.stop_epoch});
  const reply=(id,selection)=>commands.reply({body,command_id:id,selection});
  const pace=()=>new Promise(r=>setTimeout(r,120));
  return {e,c,commands,context,capture,reply,pace,revoke:()=>live=false};
}
for(const dataClass of ['minor','adult'])test(`bounded host grounding uses intact strict ${dataClass} gate and exact receipt`,async t=>{
  const f=await setup(t,dataClass);
  for(const [selection,s,expected] of [
    ['block',snapshot,'Target oak log at x=0, y=79, z=3.'],
    ['owner',snapshot,'Owner position: x=0, y=78, z=0.'],
    ['adjacent',{...snapshot,looking_at:{...snapshot.looking_at,face:'up'}},'Target cell: x=0, y=80, z=3.'],
    ['ask',null,'Which target do you mean? Look at it and try again.']]) {
    await f.pace();const id=f.capture(s),result=await f.reply(id,selection);
    assert.equal(result.source,'adapter',JSON.stringify(result));assert.equal(result.result.evidence.shown,expected);
    assert.equal(f.e.applications.at(-1).params.args.text,expected);
    assert.equal(f.e.applications.at(-1).params.args.owner_presence_epoch,snapshot.presence_epoch);
    assert.equal(f.e.applications.at(-1).params.args.owner_stop_epoch,snapshot.stop_epoch);
    await assert.rejects(f.reply(id,selection),/stale/);
  }
  await f.pace();
  const direct=await f.c.act('mc.reply',body,{text:'Target oak log at x=0, y=79, z=3.'});
  assert.equal(direct.result.evidence.shown,'I can help with Minecraft jobs inside your claim.','model prose gains no host template authority');
});
for(const dataClass of ['minor','adult'])test(`exact native block/entity identities retain strict ${dataClass} host gate`,async t=>{
  const f=await setup(t,dataClass);
  for(const [selection,s,text] of [
    ['block',{...snapshot,looking_at:{...snapshot.looking_at,block:'minecraft:gold_block'}},'Target minecraft:gold_block at x=0, y=79, z=3.'],
    ['entity',{...snapshot,entity:{id:'e_550e8400-e29b-41d4-a716-446655440000',type:'minecraft:pig',distance:1}},'Target entity minecraft:pig at distance 1.000 blocks.']]) {
    await f.pace();const r=await f.reply(f.capture(s),selection);
    assert.equal(r.source,'adapter');assert.equal(r.result.evidence.shown,text);
    assert.equal(f.e.applications.at(-1).params.args.text,text);
  }
  await f.pace();
  const raw=await f.c.act('mc.reply',body,{text:'Target entity minecraft:pig (e_target).'});
  assert.notEqual(raw.result.evidence?.shown,'Target entity minecraft:pig (e_target).','model prose does not gain native host authority');
});
test('missing native custody fails closed; explicit ordinary reply fences survive filtering',async t=>{
  const f=await setup(t);
  for(const field of ['presence_epoch','stop_epoch']) {
    const s=structuredClone(snapshot);delete s[field];
    const id=f.commands.capture(body,owner,s,()=>true);
    await assert.rejects(f.reply(id,'block'),/unavailable owner custody/);
  }
  assert.equal(f.e.applications.length,0);
  const result=await f.c.act('mc.reply',body,{text:'Hello',owner_presence_epoch:'presence',owner_stop_epoch:'stop'});
  assert.equal(result.result.code,'shown');
  assert.deepEqual(f.e.applications.at(-1).params.args,{text:'I can help with Minecraft jobs inside your claim.',owner_presence_epoch:'presence',owner_stop_epoch:'stop'});
});
test('grounding advertisement requires both pinned command ingress and host text authority',async t=>{
  const f=await setup(t);
  assert.equal(f.c.groundingEnabled,true);
  assert.ok(!registration(f.c).actuators.some(a=>a.name==='mc_grounding'));
  assert.ok(registration(f.c,undefined,{grounding:{body,owner}}).actuators.some(a=>a.name==='mc_grounding'));
  const route=f.c.routes.get(body);
  f.c.routes.set('h_other',{...route,capabilities:{...route.capabilities,ops:['mc.reply']}});
  f.c.routes.set(body,{...route,capabilities:{...route.capabilities,ops:[]}});
  assert.ok(!registration(f.c,undefined,{grounding:{body,owner}}).actuators.some(a=>a.name==='mc_grounding'),'another helper cannot lend reply capability');
  f.c.routes.set(body,route);f.context.available=false;
  assert.ok(!registration(f.c,undefined,{grounding:{body,owner}}).actuators.some(a=>a.name==='mc_grounding'),'null authenticated context cannot advertise');
  f.context.available=true;
  assert.ok(!registration(f.c,undefined,{grounding:{body:'h_missing',owner}}).actuators.some(a=>a.name==='mc_grounding'));
  const c=new Connector({servers:[]});
  c.routes.set(body,{capabilities:{ops:['mc.reply']}});
  assert.equal(c.groundingEnabled,false);
  assert.ok(!registration(c,undefined,{grounding:{body,owner}}).actuators.some(a=>a.name==='mc_grounding'));
});
test('new command, cancel, route replacement and lost owner fence old command effects' ,async t=>{
  const f=await setup(t),old=f.capture(snapshot);f.capture(snapshot);
  await assert.rejects(f.reply(old,'block'),/stale/);
  let id=f.capture(snapshot);f.commands.invalidate(body);await assert.rejects(f.reply(id,'block'),/stale/);
  id=f.capture(snapshot);f.c.routes.set(body,{...f.c.routes.get(body)});await assert.rejects(f.reply(id,'block'),/stale/);
  id=f.capture(snapshot);f.revoke();await assert.rejects(f.reply(id,'block'),/stale/);
  assert.equal(f.e.applications.length,0);
});
for(const dataClass of ['minor','adult'])test(`signed and world-edge grounding survives intact contact gate for ${dataClass}`,async t=>{
  const f=await setup(t,dataClass);
  for(const [pos,expected] of [
    [{x:-112,y:77,z:-46},'Target oak log at x=-112, y=77, z=-46.'],
    [{x:-29999999,y:319,z:29999999},'Target oak log at x=-29,999,999, y=319, z=29,999,999.']]) {
    await f.pace();const s={...snapshot,looking_at:{...snapshot.looking_at,...pos}};
    const result=await f.reply(f.capture(s),'block');
    assert.equal(result.source,'adapter');assert.equal(result.result.evidence.shown,expected);
  }
  await f.pace();const contact=await f.c.act('mc.reply',body,{text:'Call 1234567890'});
  assert.notEqual(contact.result.evidence?.shown,'Call 1234567890');
});
test('no target and entity/block ambiguity do not mint a block or adjacent reply',async t=>{
  const f=await setup(t);
  for(const s of [null,{...snapshot,looking_at:null},{...snapshot,entity:{id:'e_target',type:'minecraft:pig',distance:1}}])
    for(const selection of ['block','adjacent'])await assert.rejects(f.reply(f.capture(s),selection),/unresolved/);
  const id=f.capture(snapshot);
  await assert.rejects(f.commands.reply({body,command_id:id,selection:'block',text:'arbitrary'}),/invalid/);
  assert.equal(f.e.applications.length,0);
});
test('moderator drop remains durable and neither fresh command nor direct text can replay it',async t=>{
  const f=await setup(t);
  f.e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'rejected',code:'moderation_dropped',note:'',evidence:{}}}));
  assert.equal((await f.reply(f.capture(snapshot),'block')).result.code,'moderation_dropped');
  await f.pace();const before=f.e.applications.length;
  assert.equal((await f.reply(f.capture(snapshot),'block')).result.code,'text_suppressed');
  assert.equal(f.e.applications.length,before);
});
for(const change of ['none','readiness','thread'])test(`Deck grounding retains originating relay ${change} at final native text admission`,async t=>{
  const relay={ready:true,thread:'one'};let reached=false;
  const f=await setup(t,'minor',e=>{
    if(e.direction==='to_adapter' && e.message.method==='mc.reply') {
      reached=true;
      if(change==='readiness')relay.ready=false;
      if(change==='thread')relay.thread=null;
    }
  });
  f.e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:m.method==='mc.query'
    ?{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:snapshot}}
    :{status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}}}));
  const bridge={connector:f.c,ready:true,epoch:1,thread:'one',chatBody:body,chatOwner:owner,
    bodies:new Map([[body,{owner:{player:owner}}]]),owners:new Map([[body,owner]]),grounding:f.commands};
  for(const method of ['beginCommand','commandCurrent','prepareCommand'])bridge[method]=Aide2Bridge.prototype[method];
  const command=await freshOwnerCommand({connector:f.c,bridge,relay,body,owner});
  let id;command.send(context=>{id=context.command_id;});await f.pace();
  const result=await f.reply(id,'block');assert.equal(reached,true,'exercise real Connector final admission');
  assert.equal(bridge.ready,true);assert.equal(bridge.thread,'one','bridge remains live independently');
  if(change==='none') {
    assert.equal(result.source,'adapter');assert.equal(result.result.code,'shown');
    assert.equal(f.e.applications.filter(a=>a.method==='mc.reply').length,1);
  } else {
    // Proven pre-send refusal releases text custody without adapter settlement.
    assert.equal(result.source,'local');assert.equal(result.result.code,'authority_revoked');
    assert.equal(f.e.applications.filter(a=>a.method==='mc.reply').length,0);
  }
});
test('real local relay close synchronously fences final native reply while bridge stays ready',async t=>{
  let relay,reached=false;
  const f=await setup(t,'minor',e=>{if(e.direction==='to_adapter'&&e.message.method==='mc.reply'){reached=true;relay.close();assert.equal(relay.ready,false);}});
  const server=createServer();await once(server.listen(0,'127.0.0.1'),'listening');t.after(()=>server.close());
  const workspace='grounding-proof',token='fixture-only',url=`ws://127.0.0.1:${server.address().port}/v2/workspaces/${workspace}/aide/2/`;
  relay=localRelay(server,workspace,token);t.after(()=>relay.close());
  const backend=new WebSocket(url+'backend','aide.2'),frontend=new WebSocket(url+'frontend','aide.2');
  let bound=false;frontend.on('message',raw=>{if(JSON.parse(String(raw)).binding)bound=true;});
  t.after(()=>{backend.terminate();frontend.terminate();});
  backend.on('message',raw=>{const f=JSON.parse(String(raw));if(f.message?.method==='hello')backend.send(JSON.stringify({frontend_id:f.frontend_id,message:{jsonrpc:'2.0',id:f.message.id,result:{chat:{thread:'one'}}}}));});
  await Promise.all([once(backend,'open'),once(frontend,'open')]);backend.send(JSON.stringify({auth:{token}}));frontend.send(JSON.stringify({auth:{token}}));
  await until(()=>bound);frontend.send(JSON.stringify({jsonrpc:'2.0',id:'hello-proof',method:'hello',params:{app:{id:'craftmax'}}}));
  await until(()=>relay.ready);
  f.e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:m.method==='mc.query'
    ?{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:snapshot}}
    :{status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}}}));
  const bridge={connector:f.c,ready:true,epoch:1,thread:'one',chatBody:body,chatOwner:owner,
    bodies:new Map([[body,{owner:{player:owner}}]]),owners:new Map([[body,owner]]),grounding:f.commands};
  for(const method of ['beginCommand','commandCurrent','prepareCommand'])bridge[method]=Aide2Bridge.prototype[method];
  const command=await freshOwnerCommand({connector:f.c,bridge,relay,body,owner});let id;
  command.send(c=>{id=c.command_id;});await f.pace();const result=await f.reply(id,'block');
  assert.equal(reached,true);assert.equal(bridge.ready,true);assert.equal(result.source,'local');
  assert.equal(f.e.applications.filter(a=>a.method==='mc.reply').length,0);
});
test('forged host option cannot grant a model coordinate phrase',async t=>{
  const f=await setup(t);
  const r=await f.c.act('mc.reply',body,{text:'Target oak log at 0 79 3.'},{hostGrounding:{}});
  assert.equal(r.result.code,'text_suppressed');assert.equal(f.e.applications.length,0);
});
