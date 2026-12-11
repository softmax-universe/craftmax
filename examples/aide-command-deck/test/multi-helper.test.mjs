import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter,once} from 'node:events';
import {createServer} from 'node:http';
import {Aide2Bridge} from '../../../connector/aide2.mjs';
import {snapshot} from '../../../connector/test/owner-grounding-recording.mjs';
import {Sidecar,createSidecarHandler} from '../sidecar.mjs';
import {deckControls} from '../controls.mjs';
import {selectOwnerHelper,ownerBuildApproval} from '../run-v4.mjs';
import {createHudSync} from '../hud.mjs';
const owner='p_owner',pip='h_pip',dot='h_dot',foreign='h_foreign';
const tick=()=>new Promise(r=>setImmediate(r));
test('owner-only World-Memory can start before live helper selection',t=>{
  const connector=Object.assign(new EventEmitter(),{routes:new Map(),act:async()=>{},start(){},stop(){}});
  const observed=[];
  const memory={owner,blackboard:()=>({}),observe:e=>{observed.push(e);return false;},register(){},remember(){}};
  const bridge=new Aide2Bridge({connector,platformURL:'http://localhost:1',workspaceId:'fixture',token:'fixture',chatOwner:owner,worldMemory:memory});
  t.after(()=>bridge.stop());
  assert.doesNotThrow(()=>bridge.start());
  const outcome={body:pip,server:'fixture',generation:1};
  connector.emit('landmark-outcome',outcome);assert.equal(observed.length,0);
  connector.routes.set(pip,{server:'fixture',generation:1});bridge.owners.set(pip,owner);
  bridge.bodies.set(pip,{body:pip,owner:{player:owner}});
  bridge.ready=true;selectOwnerHelper(bridge,owner,pip);
  connector.emit('landmark-outcome',outcome);assert.deepEqual(observed,[outcome]);
  connector.emit('landmark-outcome',{...outcome,body:foreign});assert.equal(observed.length,1);
});
test('owner build consent admits siblings and pins each lease through lock switches',()=>{
  const connector=Object.assign(new EventEmitter(),{routes:new Map()});
  const bridge={ready:true,epoch:1,bodies:new Map(),states:new Map(),chatBody:pip};
  for(const [body,player] of [[pip,owner],[dot,owner],[foreign,'p_other']]) {
    connector.routes.set(body,{server:'fixture'});
    bridge.bodies.set(body,{owner:{player,data_class:'adult'},capabilities:{moves:'fly',inventory_stacks:1}});
    bridge.states.set(body,{data:{pos:{x:0,y:64,z:0},owner:{player,online:true,stop_epoch:'stop',presence_epoch:'present'}}});
  }
  const config={env:{CRAFTMAX_AUTO_APPROVE_BUILD:'1'},owner,connector,getBridge:()=>bridge};
  assert.equal(ownerBuildApproval({...config,env:{}}),undefined);
  const approve=ownerBuildApproval(config),request={approval:'local-auto',placements:[{x:1,y:64,z:0,block:'minecraft:stone'}]};
  const admit=body=>approve({body,route:connector.routes.get(body),request});
  const first=admit(pip);assert.ok(first);
  bridge.chatBody=dot;const second=admit(dot);assert.ok(second);assert.equal(first.valid(),true);
  assert.equal(admit(foreign),null);
  bridge.states.get(dot).data.owner.stop_epoch='new';assert.equal(second.valid(),false);assert.equal(first.valid(),true);
  first.release();second.release();assert.equal(connector.listenerCount('notification'),0);
});
function fixture() {
  const connector=new EventEmitter(),acts=[],sent=[];
  connector.routes=new Map([pip,dot,foreign].map(b=>[b,{server:'fixture'}]));
  connector.act=async(...args)=>{acts.push(args);return {source:'adapter',result:{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:snapshot}}};};
  const bridge=new Aide2Bridge({connector,platformURL:'http://localhost',workspaceId:'fixture',token:'fixture',chatOwner:owner,chatBody:pip});
  bridge.ready=true;bridge.thread='one';
  for(const [body,name,player] of [[pip,'[AI] Pip',owner],[dot,'Dot',owner],[foreign,'Foreign','p_other']]) {
    bridge.owners.set(body,player);bridge.bodies.set(body,{body,name,owner:{player,online:true}});
    bridge.states.set(body,{data:{owner:{player,pos:{x:1,y:2,z:3}}}});
  }
  const sidecar=new Sidecar();sidecar.pinThread('one');
  const relay={ready:true,thread:'one',request:async(method,params)=>{sent.push({method,params});return {};}};
  const controls=deckControls({connector,bridge,relay,sidecar,owner,getBody:()=>bridge.chatBody});
  return {connector,bridge,controls,sidecar,acts,sent,select:body=>({body:selectOwnerHelper(bridge,owner,body)})};
}
test('reply guidance stays explicit after a sibling leaves',async()=>{
  const f=fixture();await f.controls.chat('Pip, hello');
  assert.equal(f.bridge.explicitReplies,true);
  f.connector.routes.delete(dot);f.bridge.bodies.delete(dot);
  await f.controls.chat('hello again');
  assert.match(f.sent.at(-1).params.context.reply_guidance,/mc_reply with this command context.body/);
  assert.match(f.bridge.replyGuidance(),/send_message is Deck-only/);
});
test('inventory receipts remain independent across helper switches',async()=>{
  const f=fixture(),pending=new Map();
  f.connector.act=(op,body)=>new Promise(resolve=>pending.set(body,resolve));
  f.controls.action('mc.query',{what:'inventory'});
  f.select(dot);f.controls.action('mc.query',{what:'inventory'});
  for(const [body,count] of [[pip,1],[dot,2]])pending.get(body)({source:'adapter',result:{status:'done',code:'queried',evidence:{inventory:[{count}]}}});
  await tick();
  assert.deepEqual(f.controls.projectState().data.inventory,[{count:2}]);
  f.select(pip);assert.deepEqual(f.controls.projectState().data.inventory,[{count:1}]);
});
for (const change of ['owner', 'route']) {
  test(`Deck inventory receipt is withheld after a change in ${change}`, async () => {
    const { connector, bridge, controls, sidecar } = fixture();
    let release;
    connector.act = () => new Promise(resolve => { release = resolve; });
    assert.equal(controls.action('mc.query', { what: 'inventory' }).accepted, true);
    if (change === 'owner') bridge.bodies.get(pip).owner.player = 'p_other';
    else connector.routes.set(pip, { server: 'fixture' });
    release({ source: 'adapter', result: { status: 'done', code: 'queried', evidence: { inventory: ['minecraft:diamond'] } } });
    await tick();
    const snapshot = sidecar.snapshot();
    const terminal = snapshot.recent_events.find(event => event.type === 'action.result');
    assert.equal(terminal?.data.code, 'not_found');
    assert.doesNotMatch(JSON.stringify(snapshot), /minecraft:diamond/);
  });
}
test('Cancel fences prefixed sibling custody rather than only the selected helper',async()=>{
  const f=fixture();await f.controls.chat('Dot, come here');
  const before=f.bridge.admittedCommands.get(dot);f.controls.cancel();
  assert.ok(f.bridge.admittedCommands.get(dot)>before);
  assert.equal(f.bridge.chatBody,pip);
});
test('live helper lock retargets prewarm, chat snapshots and all direct reflexes',async()=>{
  const f=fixture();
  f.controls.prewarm();assert.equal(f.acts.at(-1)[1],pip);await tick();
  f.select(dot);f.controls.prewarm();assert.equal(f.acts.at(-1)[1],dot);
  await f.controls.chat('come here');
  assert.equal(f.sent.at(-1).params.context.body,dot);
  assert.deepEqual(f.sent.at(-1).params.context.owner_snapshot,snapshot);
  assert.match(f.sent.at(-1).params.context.reply_guidance,/mc_reply with this command context.body/);
  assert.match(f.sent.at(-1).params.context.reply_guidance,/send_message is Deck-only/);
  f.controls.action('mc.follow',{player:owner});
  f.controls.action('mc.goto',{x:1,y:2,z:3});
  f.controls.action('mc.stop');f.controls.action('mc.query',{what:'inventory'});
  assert.ok(f.acts.slice(-4).every(a=>a[1]===dot));
  for(const body of [foreign,'h_missing'])assert.throws(()=>f.select(body),/not live|owned/);
  f.connector.routes.delete(pip);assert.throws(()=>f.select(pip),/not live/);
  assert.equal(f.bridge.chatBody,dot,'refused selection retains current lock');
  f.bridge.ready=false;assert.throws(()=>f.select(dot),/not live/);
});
test('helper-name prefixes bind only that helper without cancelling sibling commands',async()=>{
  const f=fixture();await f.controls.chat('Pip, look here');
  const pipCommand=f.bridge.grounding.latest.get(pip);
  await f.controls.chat('dOt, come here');
  assert.deepEqual(f.sent.map(s=>s.params.context.body),[pip,dot]);
  assert.equal(f.bridge.chatBody,pip,'explicit prefix is per-command, not a lock switch');
  assert.equal(f.bridge.grounding.latest.get(pip),pipCommand);
  assert.ok(f.sent.every(s=>s.method==='chat.send'));
  f.bridge.bodies.get(dot).name='[AI] Pip';
  await assert.rejects(f.controls.chat('Pip, stop'),/Ambiguous/);
});
test('real POST helper validates live ownership and immediately changes subsequent targeting',async t=>{
  const f=fixture();
  let handler, admissionMs;
  const server=createServer(async (req,res)=>{
    // Start when Node dispatches the request, after TCP setup and header parsing.
    const started=performance.now();
    await handler(req,res);
    if(req.method==='POST'&&req.url==='/api/helper'&&res.statusCode===200)admissionMs=performance.now()-started;
  });
  await once(server.listen(0,'127.0.0.1'),'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const origin=`http://127.0.0.1:${server.address().port}`;
  handler=createSidecarHandler(f.sidecar,{origin,selectHelper:f.select,...f.controls});
  const post=body=>fetch(origin+'/api/helper',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({body})});
  const accepted=await post(dot);
  assert.equal(accepted.status,200);assert.equal((await accepted.json()).body,dot);
  assert.equal(f.bridge.chatBody,dot);
  t.diagnostic(`POST /api/helper server-side admission: ${admissionMs?.toFixed(2)} ms`);
  assert.ok(admissionMs<50,`expected admission under 50 ms, measured ${admissionMs} ms`);
  assert.equal((await post(foreign)).status,400);assert.equal(f.bridge.chatBody,dot);
  f.controls.prewarm();assert.equal(f.acts.at(-1)[1],dot);
});
test('HUD serializes old in-flight write, old clear, then current target sync',async()=>{
  const commands=[];let release;
  const hud=createHudSync({body:pip,delayMs:0,send:command=>{commands.push(command);if(commands.length===1)return new Promise(r=>{release=r;});}});
  hud.voiceHud({state:'listening',turn:'one'});await tick();
  hud.retarget(dot);hud.syncHud({presence:{label:'Building',mood:'thinking'}});
  release();await tick();await tick();await tick();
  assert.deepEqual(commands.slice(0,3),[`helper hud ${pip} Listening…`,`helper hud ${pip} clear`,`helper hud ${dot} Listening…`]);
  await hud.close();assert.equal(commands.at(-1),`helper hud ${dot} clear`);
});
test('switching to idle Dot clears Pip work even while Pip is still placing',async()=>{
  const {sidecar,select}=fixture(),commands=[],timers=new Set();
  let release;
  const hud=createHudSync({body:pip,send:command=>{
    commands.push(command);
    if(commands.length===1)return new Promise(resolve=>{release=resolve;});
  },schedule:fn=>{timers.add(fn);return fn;},unschedule:fn=>timers.delete(fn)});
  sidecar.emit('state.update',{status:{body:pip,connected:true}});
  const action={id:'pip-place',body:pip,op:'mc.place',args:{block:'stone'},progress:{placed:0}};
  sidecar.emit('trace.action',{...action,phase:'dispatch-attempt'});
  hud.syncHud(sidecar.view);
  for(const flush of timers){timers.delete(flush);flush();}
  await tick();
  assert.deepEqual(commands,[`helper hud ${pip} Building (stone) · 0 blocks`]);

  const {body}=select(dot);
  hud.retarget(body);
  sidecar.emit('state.update',{status:{...sidecar.view.status,body}});
  assert.equal(sidecar.view.presence.mood,'idle');
  hud.syncHud(sidecar.view);
  release();await tick();
  assert.deepEqual(commands,[`helper hud ${pip} Building (stone) · 0 blocks`,`helper hud ${pip} clear`,`helper hud ${dot} clear`]);

  sidecar.emit('trace.action',{...action,phase:'result',source:'adapter',status:'failed'});
  assert.equal(sidecar.view.presence.mood,'idle');
  sidecar.emit('trace.action',{...action,id:'dot-place',body:dot,phase:'dispatch-attempt',args:{block:'dirt'}});
  hud.syncHud(sidecar.view);
  for(const flush of timers){timers.delete(flush);flush();}
  await tick();
  assert.equal(commands.at(-1),`helper hud ${dot} Building (dirt) · 0 blocks`);
  await hud.close();
});
