import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { Connector } from '../index.mjs';
import { Aide2Bridge, AIDE_VERSION, AIDE_SUBPROTOCOL, registration, registrationDigest, relayURL, companionReplyGuide } from '../aide2.mjs';
import { actionSchema, opNames, validateMessage } from '../../driver/src/schema.mjs';
import Ajv from '../../driver/node_modules/ajv/dist/2020.js';
import { endpoint, until, bodyId } from './endpoint.mjs';
import { playProfile } from '../play-profile.mjs';
// Loopback AIDE 2 relay/backend peer. Every frame traverses real WebSockets;
// Adapter endpoint below validates requests and emits spec-conforming receipts.
async function relay(t, { holdHello = false } = {}) {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0, handleProtocols: p => p.has('aide.2') ? 'aide.2' : false });
  await once(wss, 'listening');
  const r = { wss, messages: [], connections: 0, holdHello,
    platformURL: `http://127.0.0.1:${wss.address().port}` };
  r.notices = [];
  r.send = m => {
    if (['aide.presence', 'chat.message', 'chat.state'].includes(m.method)) {
      m = { id: randomUUID(), ...m }; r.notices.push(m);
    }
    r.ws.send(JSON.stringify(m));
  };
  r.reply = (m, result) => r.send({ jsonrpc: '2.0', id: m.id, result });
  r.hello = m => r.reply(m, { chat: { thread: r.thread ?? 'fixture-thread', busy: false } });
  r.request = async (method, params, id = `backend-${++r.nextId}`) => {
    const start = r.messages.length;
    r.send({ jsonrpc: '2.0', id, method, params });
    await until(() => r.messages.slice(start).some(m => m.id === id && !m.method));
    return r.messages.slice(start).find(m => m.id === id && !m.method);
  };
  r.nextId = 0;
  wss.on('connection', (ws, req) => {
    assert.equal(req.url, '/v2/workspaces/fixture/aide/2/frontend');
    assert.equal(ws.protocol, 'aide.2');
    r.ws = ws; r.connections++;
    ws.once('message', data => {
      assert.deepEqual(JSON.parse(data), { auth: { token: 'relay-fixture' } });
      r.send({ binding: { frontend_id: 'fixture-front', version: '2', max_message_bytes: 1048576 } });
      r.send({ jsonrpc: '2.0', method: 'aide.presence', params: { present: true } });
      ws.on('message', data => {
        const m = JSON.parse(data); r.messages.push(m);
        if (m.method === 'hello' && !r.holdHello) r.hello(m);
        if (m.method === 'chat.send') r.reply(m, { seq: 1 });
        if (m.method === 'controller.job.ended' && !r.holdTerminal) r.reply(m, { thread: r.thread ?? 'fixture-thread', message_id: m.params.job_id });
      });
    });
  });
  t.after(async () => { for (const ws of wss.clients) ws.terminate(); await new Promise(resolve => wss.close(resolve)); });
  return r;
}
const example = op => JSON.parse(readFileSync(new URL(`../../spec/v0.1/examples/valid/event.${op}.json`, import.meta.url))).message;
function event(e, op, mutate = () => {}) {
  const m = op === 'body.gone' ? { jsonrpc: '2.0', method: op, params: { data: { reason: 'removed' } } } : example(op);
  Object.assign(m.params, { body: bodyId(1), seq: ++e.latest.seq, at: Date.now() });
  mutate(m.params); e.latest.send(JSON.stringify(m));
  return m;
}
async function setup(t, options = {}) {
  const e = await endpoint(t, { hold: true, ...options.endpoint });
  e.hold = false;
  e.respond = (ws, m) => {
    assert.equal(validateMessage('to_adapter', m).ok, true);
    const result = m.method === 'mc.query'
      ? { status: 'done', code: 'queried', note: '', evidence: { what: m.params.args.what, inventory: [] } }
      : m.method === 'mc.goto'
        ? { status: 'done', code: 'arrived', note: '', evidence: { pos: { x: 1, y: 78, z: 2 } } }
      : m.method === 'mc.reply'
        ? { status: 'done', code: 'shown', note: '', evidence: { shown: m.params.args.text, moderation: 'passed' } }
        : { status: 'done', code: 'stopped', note: '', evidence: { cancelled: null } };
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
  };
  const r = await relay(t, options);
  const c = new Connector({ servers: [e.config], minIntervalMs: 1, random: () => 0, ...options.connector });
  const b = new Aide2Bridge({ connector: c, platformURL: r.platformURL, workspaceId: 'fixture', token: 'relay-fixture', chatOwner:'p_19c2b04d', reconnectMs: 20, timeoutMs: 1000, ...options.bridge });
  t.after(() => b.stop()); b.start();
  await until(() => c.routes.size === 1 && (options.holdHello || b.ready));
  if (!options.holdHello) await until(() => r.messages.filter(m => m.method === 'hello').at(-1)?.params.actuators.length > 0 && b.ready);
  return { e, r, c, b };
}
const args = (args = {}, body = bodyId(1)) => ({ body, deadline_s: 10, args });
const requests = r => r.messages.filter(m => m.method === 'hello');
test('overlapping multi-message turns use explicit body-bound replies, never latest-helper conversation routing',async t=>{
  const ledger=mkdtempSync(path.join(tmpdir(),'multi-replies-'));t.after(()=>rmSync(ledger,{recursive:true,force:true}));
  const {e,r,b}=await setup(t,{bridge:{chatBody:bodyId(1)},connector:{textSafety:{root:ledger,context:()=>({owner:'p_19c2b04d',available:true,policy:{data_class:'adult',mode:'blocklist-moderation',owner_online:true,reply_allowed:true}})}}});
  event(e,'body.appeared',p=>{p.body=bodyId(2);});await until(()=>b.bodies.size===2&&b.ready);
  const shown=[];
  // Model replies are answers, not trusted receipt-backed templates.
  for(const [seq,body,text] of [[1,bodyId(1),'First helper response.'],[2,bodyId(2),'Second helper response.'],[3,bodyId(1),'Another first helper response.']]) {
    if(seq<3)assert.equal(b.prepareCommand(null,undefined,()=>true,body).commit(),true);
    b.chatBody=bodyId(2);
    await new Promise(resolve=>setTimeout(resolve,60)); // Respect advertised connection/body pacing.
    r.send({jsonrpc:'2.0',method:'chat.message',params:{thread:b.thread,message:{role:'cogent',seq,text:'Deck only'}}});
    const receipt=await r.request('act',{actuator:'mc_reply',args:args({text},body)});
    assert.equal(receipt.result.result.source,'adapter',JSON.stringify(receipt));
    assert.equal(receipt.result.result.result.code,'shown');
    assert.equal(receipt.result.result.result.evidence.shown,text);
    shown.push(body);
  }
  assert.deepEqual(e.applications.filter(m=>m.method==='mc.reply').map(m=>m.params.body),shown);
  assert.deepEqual(shown,[bodyId(1),bodyId(2),bodyId(1)]);
  // Idle/roster removal must not re-enable uncorrelated historical prose.
  r.send({jsonrpc:'2.0',method:'chat.state',params:{thread:b.thread,busy:false}});
  event(e,'body.gone',p=>{p.body=bodyId(1);});
  await until(()=>b.bodies.size===1);
  r.send({jsonrpc:'2.0',method:'chat.message',params:{thread:b.thread,message:{role:'cogent',seq:4,text:'Late first-helper update'}}});
  await r.request('pull',{sensor:'mc_bodies'});
  assert.equal(e.applications.filter(m=>m.method==='mc.reply').length,3);
});
test('build and clear status cannot disclose a now-foreign helper',async t=>{
  const {r,b}=await setup(t);let reads=0;
  b.builds={status:()=>{reads++;return {};},close(){}};b.clears={status:()=>{reads++;return {};},close(){}};
  b.owners.set(bodyId(1),'p_foreign');
  for(const sensor of ['mc_build_status','mc_clear_status'])assert.ok((await r.request('pull',{sensor,args:{body:bodyId(1),job:'known'}})).error);
  assert.equal(reads,0);
});
for(const bridge of [{chatOwner:'p_19c2b04d'},{chatBody:bodyId(1),chatOwner:undefined},{chatOwner:undefined}])test(`body removal preserves prior scope ${JSON.stringify(bridge)}`,async t=>{
  const {e,r,b}=await setup(t,{bridge});
  await r.request('subscribe',{sensor:'body_gone'});
  event(e,'body.gone');
  await until(()=>r.messages.some(m=>m.method==='sense'&&m.params.sensor==='body_gone'));
  assert.equal(r.messages.find(m=>m.method==='sense'&&m.params.sensor==='body_gone').params.events[0].body,bodyId(1));
  assert.equal(b.bodies.has(bodyId(1)),false);
});
test('body-only bridge remains scoped to its pinned body without an owner',async t=>{
  const {e,r,b}=await setup(t,{bridge:{chatBody:bodyId(1),chatOwner:undefined}});
  event(e,'body.appeared',p=>{p.body=bodyId(2);});
  await until(()=>b.bodies.size===2);
  assert.deepEqual((await r.request('pull',{sensor:'mc_bodies',args:{}})).result.value.bodies.map(b=>b.body),[bodyId(1)]);
  assert.equal((await r.request('act',{actuator:'mc_stop',args:args({},bodyId(1))})).result.result.result.code,'stopped');
  const before=e.applications.length;
  assert.ok((await r.request('act',{actuator:'mc_stop',args:args({},bodyId(2))})).error);
  assert.equal(e.applications.length,before,'sibling must not reach the adapter');
  assert.throws(()=>new Aide2Bridge({connector:b.connector,platformURL:r.platformURL,workspaceId:'fixture',token:'relay-fixture',chatOwner:null}),/pin chatOwner/);
});
test('unpinned non-chat bridges retain live discovery and actuator compatibility',async t=>{
  const {e,r}=await setup(t,{bridge:{chatOwner:undefined}});
  assert.deepEqual((await r.request('pull',{sensor:'mc_bodies',args:{}})).result.value.bodies.map(b=>b.body),[bodyId(1)]);
  assert.equal((await r.request('act',{actuator:'mc_stop',args:args()})).result.result.result.code,'stopped');
  assert.equal(e.applications.at(-1).method,'mc.stop');
});
test('owner-wide roster accepts siblings, rejects foreign pulls, acts and notifications',async t=>{
  const {e,r,b}=await setup(t,{bridge:{chatBody:bodyId(1)}});
  event(e,'body.appeared',p=>{p.body=bodyId(2);p.data.name='[AI] Dot';});
  event(e,'body.appeared',p=>{p.body=bodyId(3);p.data.owner.player='p_foreign';});
  await until(()=>b.bodies.size===3);
  const bodies=(await r.request('pull',{sensor:'mc_bodies',args:{}})).result.value.bodies;
  assert.deepEqual(bodies.map(b=>b.body),[bodyId(1),bodyId(2)]);
  await r.request('subscribe',{sensor:'mc_state',interval_ms:50});
  await r.request('subscribe',{sensor:'mc_heard',interval_ms:50});
  const connections=r.connections, foreign=(p,i)=>{p.body=bodyId(i);p.data.owner.player='p_foreign';};
  for(let i=3;i<260;i++){
    if(i!==3)event(e,'body.appeared',p=>foreign(p,i));
    event(e,'mc.state',p=>foreign(p,i));
  }
  event(e,'mc.heard',p=>{p.body=bodyId(3);p.data.player='p_foreign';});
  event(e,'mc.state',p=>{p.body=bodyId(2);}); // Same socket, after the foreign flood.
  await until(()=>b.states.has(bodyId(2))&&b.ready);
  assert.equal(r.connections,connections);assert.equal(b.states.size,1);
  const state=(await r.request('pull',{sensor:'mc_state',args:{}})).result.value.bodies;
  assert.deepEqual(state.map(s=>s.body),[bodyId(2)]);
  assert.ok((await r.request('act',{actuator:'mc_stop',args:{body:bodyId(3)}})).error);
  assert.ok((await r.request('act',{actuator:'mc_stop',args:{body:bodyId(2)}})).result);
  assert.equal(e.applications.filter(a=>a.params.body===bodyId(3)).length,0);
  await new Promise(r=>setTimeout(r,80));
  assert.ok(r.messages.filter(m=>m.method==='sense').every(m=>!(m.params.events??m.params.value?.bodies??[]).some(e=>e.body===bodyId(3))));
});
test('grounding availability blips preserve one registration, native owner loss revokes immediately',async t=>{
  const root=mkdtempSync(path.join(tmpdir(),'fd1-grounding-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const {e,r,b,c}=await setup(t,{bridge:{chatBody:bodyId(1)},connector:{textSafety:{root,context:()=>({owner:'p_19c2b04d',available:true,policy:{data_class:'adult',owner_online:true,reply_allowed:true}})}}});
  const hellos=requests(r).length;
  c.canGround=()=>false;event(e,'mc.state');
  await until(()=>b.states.size===1);
  c.canGround=()=>true;event(e,'mc.state');
  await new Promise(r=>setTimeout(r,80));assert.equal(requests(r).length,hellos);
  const command=b.prepareCommand(null);assert.equal(command.commit(),true);
  event(e,'mc.state',p=>{p.data.owner.online=false;});
  await until(()=>!b.grounding.latest.has(bodyId(1)));
  assert.equal(requests(r).length,hellos,'revocation is independent of catalog churn');
});
test('authoritative owner change removes old adult profile from App and Face metadata',async t=>{
  const {e,b,r}=await setup(t);
  event(e,'body.appeared',p=>{p.data.owner.data_class='adult';p.data.capabilities.creative=true;});
  await until(()=>b.bodies.get(bodyId(1))?.play_profile==='creative-sandbox');
  event(e,'mc.state');await until(()=>b.states.has(bodyId(1)));
  await r.request('subscribe',{sensor:'mc_state',interval_ms:50});
  await until(()=>r.messages.some(m=>m.method==='sense'&&m.params.value?.bodies.length===1));
  event(e,'mc.state',p=>{p.data.owner.player='p_newowner';});
  await until(()=>b.ready&&b.owners.get(bodyId(1))==='p_newowner');
  assert.equal(b.states.has(bodyId(1)),false);
  await until(()=>r.messages.some(m=>m.method==='sense'&&m.params.value?.bodies.length===0));
  const projected=(await r.request('pull',{sensor:'mc_bodies',args:{}})).result.value.bodies;
  assert.deepEqual(projected,[],'foreign-owner body is revoked from the pinned conversation');
  assert.equal(b.bodies.get(bodyId(1)).owner.data_class,null);
  assert.equal(playProfile(b.bodies.get(bodyId(1))),'public-minor');
  event(e,'mc.state',p=>{p.data.owner.player=b.chatOwner;}); // Returning never restores classification.
  await until(()=>b.states.get(bodyId(1))?.play_profile==='public-minor');
  assert.equal(b.bodies.get(bodyId(1)).play_profile,'public-minor');
});
test('App discovery and state project independent profiles without changing adapter events', async t => {
  const {e,r,b} = await setup(t);
  await r.request('subscribe', {sensor:'body_appeared',interval_ms:50});
  const profiles = ['creative-sandbox', 'survival', 'public-minor'];
  const raw = [];
  for (let i = 0; i < profiles.length; i++) {
    raw.push(event(e, 'body.appeared', p => {
      p.body = bodyId(i + 1);
      p.data.owner.data_class = i === 2 ? 'minor' : 'adult';
      p.data.capabilities.creative = i !== 1;
    }));
  }
  await until(() => b.ready && b.bodies.size === 3);
  const discovered = (await r.request('pull', {sensor:'mc_bodies',args:{}})).result.value.bodies;
  assert.deepEqual(discovered.sort((a,b)=>a.body.localeCompare(b.body)).map(b=>b.play_profile), profiles);
  assert.equal(raw.some(m => Object.hasOwn(m.params, 'play_profile')), false);
  for (let i = 0; i < profiles.length; i++) event(e, 'mc.state', p => {p.body = bodyId(i + 1);});
  await until(() => b.states.size === 3);
  const states = (await r.request('pull', {sensor:'mc_state',args:{}})).result.value.bodies;
  assert.deepEqual(states.sort((a,b)=>a.body.localeCompare(b.body)).map(b=>b.play_profile), profiles);
  await until(() => r.messages.filter(m=>m.method==='sense' && m.params.sensor==='body_appeared').flatMap(m=>m.params.events).length === 3);
  const sensed = r.messages.filter(m=>m.method==='sense' && m.params.sensor==='body_appeared').flatMap(m=>m.params.events);
  assert.deepEqual(sensed.map(p=>p.play_profile), profiles);
  const catalog = registration(b.connector, undefined, {builds:true});
  const schema = catalog.sensors.find(s=>s.name==='mc_state').value;
  assert.equal(new Ajv({strict:false}).compile(schema)({bodies:states}), true);
  assert.match(catalog.guide, /derived separately for each discovered body/);
  assert.match(catalog.guide, /creative-sandbox body, call mc_build directly without approval or a source chest/);
  assert.match(catalog.guide, /preview\/critique is optional/);
  assert.match(catalog.guide, /For survival or public-minor, obtain trusted exact owner approval/);
  event(e, 'body.appeared', p => {p.data.owner.data_class='minor';p.data.capabilities.creative=true;});
  await until(() => b.bodies.get(bodyId(1)).play_profile === 'public-minor');
  assert.equal(b.bodies.get(bodyId(2)).play_profile, 'survival');
});
test('pinned conversation scopes owner pose across state pull, push, events and fresh query',async t=>{
  const {snapshot}=await import('./owner-grounding-recording.mjs');
  const owner=example('body.appeared').params.data.owner.player;
  const {e,r,b}=await setup(t,{bridge:{chatBody:bodyId(1),chatOwner:owner}});
  event(e,'body.appeared',p=>{p.body=bodyId(2);p.data.owner.player='p_otherowner';});
  for(const [body,player] of [[bodyId(1),owner],[bodyId(2),'p_otherowner']])
    event(e,'mc.state',p=>{p.body=body;p.data.owner.player=player;p.data.owner.snapshot=structuredClone(snapshot);});
  await until(()=>b.states.has(bodyId(1)));
  for(const args of [{},{body:bodyId(1)},{body:bodyId(2)}]) {
    const response=await r.request('pull',{sensor:'mc_state',args});
    assert.deepEqual(response.result.value.bodies.map(s=>s.body),args.body===bodyId(2)?[]:[bodyId(1)]);
  }
  assert.deepEqual((await r.request('pull',{sensor:'mc_bodies'})).result.value.bodies.map(s=>s.body),[bodyId(1)]);
  await r.request('subscribe',{sensor:'mc_state',interval_ms:50});
  await until(()=>r.messages.some(m=>m.method==='sense'&&m.params.sensor==='mc_state'));
  for(const m of r.messages.filter(m=>m.method==='sense'&&m.params.sensor==='mc_state'))assert.deepEqual(m.params.value.bodies.map(s=>s.body),[bodyId(1)]);
  await r.request('subscribe',{sensor:'mc_heard',interval_ms:50});
  for(const [body,player] of [[bodyId(2),'p_otherowner'],[bodyId(1),owner]])
    event(e,'mc.heard',p=>{p.body=body;p.data.player=player;p.data.text='Pip, break that';p.data.owner_snapshot=structuredClone(snapshot);});
  await until(()=>r.messages.some(m=>m.method==='sense'&&m.params.sensor==='mc_heard'));
  for(const m of r.messages.filter(m=>m.method==='sense'&&m.params.sensor==='mc_heard'))assert.deepEqual(m.params.events.map(s=>s.body),[bodyId(1)]);
  const before=e.applications.length;
  const denied=await r.request('pull',{sensor:'mc_query',args:{body:bodyId(2),deadline_s:10,args:{what:'owner'}}});
  assert.equal(denied.error.data.code,'not_found');assert.equal(e.applications.length,before);
  e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:snapshot}}}));
  const allowed=await r.request('pull',{sensor:'mc_query',args:{body:bodyId(1),deadline_s:10,args:{what:'owner'}}});
  assert.deepEqual(allowed.result.value.result.evidence.owner_snapshot,snapshot);
});
test('recorded deictic decisions receive exact command snapshots through game and Deck', async t => {
  const {createModelPort,recordedBackend}=await import('../../minds/model-port/index.js');
  const {cases,groundingRequest}=await import('./owner-grounding-recording.mjs');
  const {deckControls}=await import('../../examples/aide-command-deck/controls.mjs');
  const owner=example('body.appeared').params.data.owner.player;
  const {e,r,c,b}=await setup(t,{bridge:{chatBody:bodyId(1),chatOwner:owner}});
  const port=createModelPort({backend:recordedBackend({directory:new URL('./recordings/owner-grounding/',import.meta.url)})});
  for(const source of ['game','deck'])for(const sample of cases) {
    const snapshot=structuredClone(sample.snapshot);
    let command;
    if(source==='game') {
      const before=r.messages.length;
      event(e,'mc.heard',p=>{p.data.player=owner;p.data.text=sample.line;p.data.owner_snapshot=snapshot;});
      await until(()=>r.messages.slice(before).some(m=>m.method==='chat.send'));
      command=r.messages.slice(before).find(m=>m.method==='chat.send').params;
    } else {
      e.respond=(ws,m)=>ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'queried',note:'',evidence:{what:'owner',owner_snapshot:snapshot}}}));
      const deck=deckControls({sidecar:{error:assert.fail},connector:c,bridge:b,body:bodyId(1),owner,
        relay:{ready:true,thread:'fixture-thread',request:async(method,params)=>{assert.equal(method,'chat.send');command=params;}}});
      await new Promise(resolve=>setTimeout(resolve,250));
      assert.equal((await deck.chat(sample.line)).accepted,true);
      assert.equal(e.applications.at(-1).params.args.what,'owner');
    }
    assert.equal(command.text,sample.line);assert.deepEqual(command.context.owner_snapshot,snapshot);
    const answer=await port.dispatch({kind:'llm.complete',correlation_id:source+sample.name,payload:groundingRequest(source,command.text,command.context)});
    assert.deepEqual(answer.payload.reply,sample.reply);
    if(sample.name==='nothing')assert.equal(answer.payload.reply.op,null);
  }
});
test('online owner with away off sees the actual clear task, not an away-mode blocker', async t => {
  const {e,r,b,c} = await setup(t);
  e.hold = true;
  event(e, 'body.appeared', p => { p.data.capabilities.ops.push('mc.clear_area'); });
  await until(() => c.routes.get(bodyId(1)).capabilities.ops.includes('mc.clear_area') && b.ready && !b.registering);
  const work = r.request('act', {actuator:'mc_clear_area',args:args({
    x:0,y:76,z:0,x2:1,y2:76,z2:1
  })});
  await until(() => e.applications.some(m => m.method === 'mc.clear_area'));
  const action = e.applications.find(m => m.method === 'mc.clear_area');
  event(e,'mc.state',p=>{p.data.task=action.id;p.data.owner={online:true,away_work:'off'};});
  await until(() => b.states.get(bodyId(1))?.data.task === action.id);
  let state = (await r.request('pull',{sensor:'mc_state',args:{body:bodyId(1)}})).result.value.bodies[0];
  assert.deepEqual(state.activity,{task_id:action.id,operation:'mc.clear_area'});
  assert.deepEqual(state.data.owner,{online:true,away_work:'off'});
  assert.equal(c.pendingTask(bodyId(2),action.id),undefined,'no cross-body attribution');
  event(e,'mc.state',p=>{p.data.task='unknown-task';delete p.data.owner.away_work;});
  await until(() => b.states.get(bodyId(1))?.data.task === 'unknown-task');
  state = (await r.request('pull',{sensor:'mc_state',args:{}})).result.value.bodies[0];
  assert.deepEqual(state.activity,{task_id:'unknown-task'});
  assert.equal(Object.hasOwn(state.data.owner,'away_work'),false,'do not invent an observed setting');
  e.latest.send(JSON.stringify({jsonrpc:'2.0',id:action.id,result:{status:'done',code:'area_cleared',note:'',evidence:{changed:[],skipped:[],completed:0}}}));
  await work;
  event(e,'mc.state',p=>{p.data.task=action.id;});
  await until(() => b.states.get(bodyId(1))?.data.task === action.id);
  assert.deepEqual(b.states.get(bodyId(1)).activity,{task_id:action.id},'settled receipt is not active operation proof');
  event(e,'mc.state',p=>{p.data.task=null;});
  await until(() => b.states.get(bodyId(1))?.data.task === null);
  assert.equal(b.states.get(bodyId(1)).activity,undefined);
});
test('recorded whole-clear tool reply starts one job, polls real progress and preempts through public bridge', async t => {
  const {r,e,b}=await setup(t);
  // Recorded tool selection, no live model and no intent regex. The discovered
  // catalog itself must teach one whole-region job rather than manual boxes.
  event(e,'body.appeared',p=>{p.data.owner.stop_epoch='fixture-epoch';p.data.capabilities.ops=['mc.clear_area','mc.stop','mc.query','mc.goto'];});
  await until(()=>requests(r).at(-1)?.params.actuators.some(a=>a.name==='mc_clear')&&b.ready);
  const catalog=requests(r).at(-1).params;
  assert.match(catalog.guide,/mc_clear ONCE/);
  const tool=catalog.actuators.find(a=>a.name==='mc_clear');assert.ok(tool);
  const {createModelPort,recordedBackend}=await import('../../minds/model-port/index.js');
  const {clearRequest}=await import('./area-clear-recording.mjs');
  const port=createModelPort({backend:recordedBackend({directory:new URL('./recordings/area-clear/',import.meta.url)})});
  const reply=await port.dispatch({kind:'llm.complete',correlation_id:'clear',payload:clearRequest()});
  assert.equal(reply.payload.reply?.actuator,'mc_clear',JSON.stringify(reply));
  const recorded=reply.payload.reply.args;
  assert.equal(new Ajv({strict:false}).compile(tool.args)(recorded),true);
  const held=[];
  e.respond=(ws,m)=>{
    if(m.method==='mc.clear_area'){held.push({ws,m});return;}
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'stopped',note:'',evidence:{cancelled:null}}}));
  };
  const start=await r.request('act',{actuator:'mc_clear',args:recorded});
  const s=start.result.result;assert.equal(s.total,4000);assert.equal(s.cells_done,0);assert.equal(s.done,false);
  await until(()=>held.length===1);
  const blocked=await r.request('act',{actuator:'mc_goto',args:args({x:1,y:78,z:1})});
  assert.equal(blocked.error.data.code,'busy');
  const stop=await r.request('act',{actuator:'mc_stop',args:args()});
  assert.equal(stop.result.result.result.code,'stopped');
  const status=await r.request('pull',{sensor:'mc_clear_status',args:{body:recorded.body,job_id:s.job_id}});
  assert.equal(status.result.value.status,'cancelled');assert.equal(status.result.value.cells_done,0);
  assert.equal(b.clears.active(recorded.body),false);
});
for (const terminal of ['done','failed','cancelled','stopped']) test(`settled ${terminal} clear crosses authenticated bridge exactly once`, async t => {
  const {r,e,b}=await setup(t);
  event(e,'body.appeared',p=>{p.data.owner.stop_epoch='fixture-epoch';p.data.capabilities.ops=['mc.clear_area','mc.stop','mc.query'];});
  await until(()=>requests(r).at(-1)?.params.actuators.some(a=>a.name==='mc_clear')&&b.ready);
  const held=[];
  e.respond=(ws,m)=>{
    if(m.method==='mc.clear_area') {held.push({ws,m});return;}
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'stopped',note:'',evidence:{cancelled:null}}}));
  };
  const input={body:bodyId(1),min:{x:0,y:77,z:0},max:{x:0,y:77,z:0},floor:76,blocks:['minecraft:dirt']};
  const initial=(await r.request('act',{actuator:'mc_clear',args:input})).result.result;
  await until(()=>held.length===1);
  assert.equal(r.messages.filter(m=>m.method==='controller.job.ended').length,0);
  if(terminal==='cancelled') await r.request('act',{actuator:'mc_stop',args:args()});
  else if(terminal==='stopped') event(e,'body.stopped',p=>{p.data={reason:'owner_stop',stop_epoch:'new-epoch'};});
  else {
    const {ws,m}=held[0];
    const result=terminal==='done'?{status:'done',code:'area_cleared',note:'',evidence:{changed:[],skipped:[{pos:{x:0,y:77,z:0},code:'already_air'}],completed:0}}:{status:'rejected',code:'not_in_claim',note:'',evidence:{}};
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result}));
  }
  await until(()=>r.messages.some(m=>m.method==='controller.job.ended'));
  const ended=r.messages.filter(m=>m.method==='controller.job.ended');
  assert.deepEqual(ended[0].params,{job_id:initial.job_id,kind:'clear',status:terminal,code:terminal==='failed'?'not_in_claim':terminal==='stopped'?'owner_stopped':terminal});
  await r.request('pull',{sensor:'mc_clear_status',args:{body:input.body,job_id:initial.job_id}});
  await r.request('act',{actuator:'mc_stop',args:args()});
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(r.messages.filter(m=>m.method==='controller.job.ended').length,1);
  assert.equal(r.messages.filter(m=>m.method==='chat.send').length,0,'terminal observation is not owner prose');
});
const terminalRequests = r => r.messages.filter(m => m.method === 'controller.job.ended');
for (const mode of ['lost ack', 'busy', 'reconnect', 'other thread', 'other app', 'missing capability']) {
  test(`terminal outbox fences retry after ${mode}`, async t => {
    const { r, e, b } = await setup(t, { bridge: { timeoutMs: 400 },
      endpoint: { ops: ['mc.clear_area', 'mc.stop', 'mc.query'] } });
    event(e, 'body.appeared', p => {
      p.data.owner.stop_epoch = 'fixture-epoch';
      p.data.capabilities.ops = ['mc.clear_area', 'mc.stop', 'mc.query'];
    });
    await until(() => b.ready && !b.registering && b.bodies.get(bodyId(1))?.owner.stop_epoch === 'fixture-epoch' &&
      requests(r).at(-1).params.actuators.some(a => a.name === 'mc_clear'));
    r.holdTerminal = true;
    const observed = [];
    b.on('job-ended', value => observed.push(value));
    e.respond = (ws, m) => ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{
      status:'done',code:'area_cleared',note:'',evidence:{changed:[],skipped:[
        {pos:{x:0,y:77,z:0},code:'already_air'}],completed:0}
    }}));
    const created = await r.request('act', { actuator:'mc_clear', args:{
      body:bodyId(1),min:{x:0,y:77,z:0},max:{x:0,y:77,z:0},floor:76,blocks:['minecraft:dirt']
    }});
    assert.ok(created.result, JSON.stringify(created));
    await until(() => terminalRequests(r).length === 1);
    const [first] = terminalRequests(r);
    assert.deepEqual(first.params, {job_id:created.result.result.job_id,status:'done',kind:'clear',code:'done'});
    assert.equal(observed.length, 0);
    if (mode === 'busy') r.reply(first, {busy:true});
    if (['reconnect', 'other thread', 'other app', 'missing capability'].includes(mode)) {
      const before = r.messages.length;
      r.holdHello = true;
      if (mode === 'other thread') r.thread = 'foreign-thread';
      if (mode === 'other app') b.app = {id:'different-app',name:'Other App',kind:'minecraft',version:'0.1'};
      r.ws.terminate();
      await until(() => r.connections === 2 && r.messages.slice(before).some(m => m.method === 'hello'));
      assert.equal(terminalRequests(r).length, 1, 'hello is still unacknowledged');
      if (mode === 'missing capability') {
        await until(() => b.connector.routes.has(bodyId(1)));
        e.gone(e.latest, bodyId(1));
        await until(() => !b.connector.routes.has(bodyId(1)));
      }
      r.holdHello = false;
      r.hello(requests(r).at(-1));
      await until(() => b.ready && !b.registering);
      if (['other app', 'other thread', 'missing capability'].includes(mode)) {
        await new Promise(resolve => setTimeout(resolve, 160));
        assert.equal(terminalRequests(r).length, 1);
        assert.equal(observed.length, 0);
      }
    }
    if (['lost ack', 'busy', 'reconnect'].includes(mode)) {
      await until(() => terminalRequests(r).length === 2);
      const [, retry] = terminalRequests(r);
      assert.deepEqual(retry.params, first.params);
      assert.notEqual(retry.id, first.id);
      r.reply(retry, {thread:'fixture-thread',message_id:'committed'});
      await until(() => observed.length === 1);
      assert.ok(Object.isFrozen(observed[0]));
      assert.equal(r.connections, mode === 'reconnect' ? 2 : 1);
    }
    assert.equal(e.applications.filter(m => m.method === 'mc.clear_area').length, 1);
    assert.equal(r.messages.filter(m => m.method === 'chat.send').length, 0);
  });
}
test('recorded pip come here needs only mc_state; wrong target retries without owner denial', async t => {
  const { createModelPort, recordedBackend } = await import('../../minds/model-port/index.js');
  const { followRequest } = await import('./owner-follow-recording.mjs');
  const { r, e, b } = await setup(t);
  const owner = example('body.appeared').params.data.owner.player;
  // The consumer never pulls/subscribes to body_appeared or mc_bodies.
  event(e, 'mc.state', p => { p.data.owner.player = owner; });
  await until(() => b.states.has(bodyId(1)));
  const state = (await r.request('pull', { sensor: 'mc_state' })).result.value.bodies[0];
  assert.equal(state.data.owner.player, owner);
  e.respond = (ws, m) => {
    assert.equal(validateMessage('to_adapter', m).ok, true);
    const target = m.params.args.player ?? owner;
    const result = target === owner
      ? { status: 'done', code: 'deadline_reached', note: '', evidence: { pos: state.data.pos } }
      : { status: 'rejected', code: 'not_in_claim', note: "supplied player ID is not this body's owner", evidence: {} };
    ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
  };
  const port = createModelPort({ backend: recordedBackend({ directory: new URL('./recordings/owner-follow/', import.meta.url) }) });
  const replay = async rejection => {
    const reply = await port.dispatch({ kind: 'llm.complete', correlation_id: 'come', payload: followRequest(state, rejection) });
    assert.ok(reply.payload.reply, JSON.stringify(reply));
    assert.equal(reply.payload.reply.actuator, 'mc_follow');
    return r.request('act', reply.payload.reply);
  };
  assert.equal((await replay(null)).result.result.result.status, 'done');
  await new Promise(resolve => setTimeout(resolve, 250));
  const wrong = await r.request('act', { actuator: 'mc_follow', args: { body: bodyId(1), player: 'p_wrongid', dist: 3, seconds: 1 } });
  const rejection = wrong.result.result.result;
  assert.equal(rejection.code, 'not_in_claim');
  await new Promise(resolve => setTimeout(resolve, 250));
  assert.equal((await replay(rejection)).result.result.result.status, 'done');
  assert.deepEqual(e.applications.map(m => m.method), ['mc.follow', 'mc.follow', 'mc.follow']);
  assert.equal(e.applications[0].params.args.player, undefined, 'default owner needs no ID');
  assert.equal(e.applications[2].params.args.player, owner, 'retry uses observed real owner');
  assert.ok(!e.applications.some(m => m.method === 'mc.reply'), 'no owner-denial chat');
});

test('mc_recipe is local, read-only, available without bodies, and uses normal duplicate-ID custody', async t => {
  const { r, e, c, b } = await setup(t);
  const before = e.applications.length;
  const params = { sensor: 'mc_recipe', args: { item: 'glass_pane', count: 17, mode: 'plan' } };
  const first = await r.request('pull', params, 'recipe-id');
  assert.equal(first.result.value.plan.status, 'planned');
  assert.equal(first.result.value.plan.steps.at(-1).count, 32);
  assert.deepEqual(await r.request('pull', { sensor: 'mc_recipe', args: { item: 'oak_door' } }, 'recipe-id'), first);
  assert.equal((await r.request('act', { actuator: 'mc_recipe', args: params.args })).error.data.code, 'not_found');
  assert.equal((await r.request('subscribe', { sensor: 'mc_recipe' })).error.data.code, 'not_found');
  for (const args of [null, [], {}, { item: 'glass', body: bodyId(1) }, { item: 'glass', count: 0 }]) {
    assert.equal((await r.request('pull', { sensor: 'mc_recipe', args })).error.data.code, 'invalid');
  }
  assert.equal((await r.request('pull', { sensor: 'mc_recipe', args: { item: 'made_up_item' } })).error.data.code, 'not_found');
  e.gone(e.latest, bodyId(1));
  await until(() => c.routes.size === 0 && b.ready && requests(r).at(-1).params.actuators.length === 0);
  assert.ok(requests(r).at(-1).params.sensors.some(s => s.name === 'mc_recipe'));
  assert.equal((await r.request('pull', { sensor: 'mc_recipe', args: { item: 'oak_door' } })).result.value.recipes[0].output.count, 3);
  assert.equal(e.applications.length, before, 'recipe pulls never reach Connector.act or the adapter');
});
test('catalog-only hello preserves subscriptions and sequence; presence revokes them', async t => {
  const { r, e, b } = await setup(t);
  await r.request('subscribe', { sensor: 'mc_state' });
  const count = () => r.messages.filter(m => m.method === 'sense').length;
  await until(() => count() === 1);
  const before = requests(r).length;
  event(e, 'body.appeared', p => { p.data.capabilities.ops = ['mc.stop']; });
  await until(() => requests(r).length > before && b.ready && !b.registering);
  assert.equal(b.subscriptions.size, 1);
  event(e, 'mc.state');
  await until(() => count() >= 2);
  const seq = r.messages.filter(m => m.method === 'sense').map(m => m.params.seq);
  assert.deepEqual(seq, seq.map((_, i) => i + 1));
  r.send({ jsonrpc: '2.0', method: 'aide.presence', params: { present: false } });
  await until(() => !b.ready);
  assert.equal(b.subscriptions.size, 0);
});

for (const code of [1008, 4001, 4003]) test(`relay refusal ${code} permanently stops without replay`, async t => {
  const { r, b, c, e } = await setup(t);
  r.ws.close(code);
  await until(() => !b.running);
  await new Promise(resolve => setTimeout(resolve, 65));
  assert.equal(r.connections, 1); assert.equal(c.running, false);
  assert.equal(b.pending.size, 0); assert.equal(b.subscriptions.size, 0);
  assert.equal(e.applications.length, 0);
});
test('duplicate pull/subscribe/unsubscribe IDs retain original result and subscription state', async t => {
  const { r, b, e } = await setup(t);
  for (const [method, params] of [
    ['pull', { sensor: 'mc_bodies' }],
    ['subscribe', { sensor: 'mc_state', interval_ms: 80 }],
    ['unsubscribe', { sensor: 'mc_state' }],
  ]) {
    const id = randomUUID(), first = await r.request(method, params, id);
    const held = b.subscriptions.get('mc_state');
    assert.deepEqual(await r.request(method, { sensor: 'unknown' }, id), first);
    assert.equal(b.subscriptions.get('mc_state'), held);
  }
  const failed = await r.request('unknown.future', {});
  assert.equal(failed.error.code, -32000); assert.equal(failed.error.data.code, 'unsupported');
  assert.equal(e.applications.length, 0);
});
test('discovery pulls expose live metadata and latest filtered state, pruning gone/disconnected/reset bodies', async t => {
  const { r, e, b, c } = await setup(t);
  const pull = async (sensor, args = {}) => (await r.request('pull', { sensor, args })).result.value.bodies;
  const first = (await pull('mc_bodies'))[0];
  const data = example('body.appeared').params.data;
  assert.deepEqual(first, { server: 'a', body: bodyId(1), name: data.name,
    kind: data.kind, owner: data.owner, capabilities: data.capabilities, play_profile: playProfile(data) });
  assert.deepEqual(await pull('mc_state'), []);
  event(e, 'mc.state', p => { p.data.pos.x = 7; });
  await until(() => b.states.has(bodyId(1)));
  assert.equal((await pull('mc_state', { body: bodyId(1) }))[0].data.pos.x, 7);
  assert.deepEqual(await pull('mc_state', { body: bodyId(99) }), []);
  assert.deepEqual(await pull('mc_state'), await pull('mc_state', { body: bodyId(1) }));
  const schema = requests(r).at(-1).params.sensors.find(s => s.name === 'mc_state');
  assert.equal(new Ajv({ strict: false }).compile(schema.value)({ bodies: await pull('mc_state') }), true);
  // A helper on another endpoint survives a withdrawal on the first endpoint.
  const other = await endpoint(t, { id: 'b', bodies: [bodyId(2)] });
  c.reconcileServers([e.config, other.config]);
  await until(() => b.bodies.size === 2 && b.ready);
  e.gone(e.latest, bodyId(1));
  await until(() => b.bodies.size === 1 && b.ready);
  assert.deepEqual((await pull('mc_bodies')).map(x => x.body), [bodyId(2)]);
  assert.deepEqual(await pull('mc_state'), []);
  other.latest.terminate();
  await until(() => b.bodies.size === 0 && b.ready);
  assert.deepEqual(await pull('mc_bodies'), []);
  b.stop();
  assert.equal(b.bodies.size, 0); assert.equal(b.states.size, 0);
  b.start();
  await until(() => b.ready && b.bodies.size === 2);
  assert.deepEqual(await pull('mc_state'), []);
});
test('pull arguments match published schemas and reject null, arrays, unknown fields and invalid IDs', async t => {
  const { r } = await setup(t);
  for (const sensor of ['mc_bodies', 'mc_state']) {
    const schema = requests(r).at(-1).params.sensors.find(s => s.name === sensor).pull.args;
    const valid = new Ajv({ strict: false }).compile(schema);
    assert.equal(valid({}), true);
    assert.ok((await r.request('pull', { sensor })).result);
    for (const args of [null, [], { extra: 1 }, { body: 'bad' }, { body: 'h_' + 'a'.repeat(71) }]) {
      assert.equal(valid(args), false);
      assert.equal((await r.request('pull', { sensor, args })).error.data.code, 'invalid');
    }
  }
});
test('ergonomic act schemas and dispatch accept canonical/defaulted/flat args without weakening wire validation', async t => {
  const { r, e, c } = await setup(t);
  event(e, 'body.appeared', p => { p.data.capabilities.ops = ['mc.stop', 'mc.goto']; });
  await until(() => requests(r).at(-1).params.actuators.some(a => a.name === 'mc_goto'));
  // Compile every advertised op, including nested oneOf/not argument constraints.
  const reg = registration({ routes: new Map([['all', { capabilities: { ops: opNames() } }]]) });
  const ajv = new Ajv({ strict: false });
  for (const a of reg.actuators) assert.equal(typeof ajv.compile(a.args), 'function');
  const validate = name => ajv.compile(reg.actuators.find(a => a.name === name).args);
  for (const [actuator, args, deadline] of [
    ['mc_stop', { body: bodyId(1), deadline_s: 12, args: {} }, 12],
    ['mc_stop', { body: bodyId(1), args: {} }, 30],
    ['mc_stop', { body: bodyId(1) }, 30],
    ['mc_goto', { body: bodyId(1), x: 1, y: 78, z: 2 }, 30],
    ['mc_goto', { body: bodyId(1), deadline_s: 9, x: 1, y: 78, z: 2 }, 9],
  ]) {
    assert.equal(validate(actuator)(args), true);
    await new Promise(resolve => setTimeout(resolve, 65));
    const reply = await r.request('act', { actuator, args });
    assert.equal(reply.result.result.source, 'adapter');
    const sent = e.applications.at(-1);
    assert.equal(sent.params.deadline_s, deadline);
    assert.equal(validateMessage('to_adapter', sent).ok, true);
    assert.deepEqual(Object.keys(sent.params).sort(), ['args', 'body', 'deadline_s']);
  }
  const before = e.applications.length;
  for (const args of [
    null, [], {}, { body: bodyId(1), args: {}, x: 1 },
    { body: bodyId(1), token: 'forged' },
    ...[null, 0, -1, 61, '30'].map(deadline_s => ({ body: bodyId(1), deadline_s })),
  ]) {
    assert.equal(validate('mc_stop')(args), false);
    assert.equal((await r.request('act', { actuator: 'mc_stop', args })).error.data.code, 'invalid');
  }
  for (const args of [
    { body: bodyId(1), x: 1, z: 2 },
    { body: bodyId(1), x: 1, y: 78, z: 2, player: 'p_test' },
    { body: bodyId(1), args: { x: 1, y: 78, z: 2 }, x: 1 },
  ]) {
    assert.equal(validate('mc_goto')(args), false);
    assert.equal((await r.request('act', { actuator: 'mc_goto', args })).error.data.code, 'invalid');
  }
  // Normalization never supplies body authority, changes limits or bypasses capabilities.
  assert.equal((await r.request('act', { actuator: 'mc_stop', args: { body: bodyId(99) } })).error.data.code, 'not_found');
  c.servers.get('a').hello.limits.deadline_s_max = 20;
  const limited = await r.request('act', { actuator: 'mc_stop', args: { body: bodyId(1) } });
  assert.equal(limited.result.result.result.code, 'limit_exceeded');
  assert.equal(e.applications.length, before);
});
test('idle ping/pong keeps registration stable; missing pong still enters backoff', async t => {
  // Default is a fast real-socket regression. Set 310000 for a >5 minute run
  // with production Connector ping/silence intervals and no application events.
  const duration = Number(process.env.CRAFTMAX_AIDE_IDLE_MS ?? 400);
  assert.ok(Number.isSafeInteger(duration) && duration >= 400);
  const long = duration >= 300000;
  const { c, b, r, e } = await setup(t, { connector: long ? {} : { pingMs: 10, silenceMs: 120 } });
  const status = [];
  c.on('status', s => status.push(s));
  let pings = 0;
  e.latest.on('ping', () => pings++);
  await until(() => b.ready && !b.registering);
  const initial = requests(r).length;
  await new Promise(resolve => setTimeout(resolve, duration));
  assert.ok(pings >= (long ? 30 : 3));
  assert.equal(status.filter(s => s.state === 'backoff').length, 0);
  assert.equal(requests(r).length - initial, 0, 'no registration.changed producer flaps');
  assert.equal(e.connections, 1); assert.equal(c.routes.size, 1); assert.equal(b.ready, true);
  assert.equal(e.applications.length, 0, 'no action used to keep the connection alive');
  // Negative control: a half-open adapter must still be fenced on silence.
  e.latest._autoPong = false;
  await until(() => status.some(s => s.state === 'backoff'), long ? 45000 : 2000);
  assert.equal(c.routes.size, 0);
});
test('AIDE 2 constants, TLS URL fence and schema/capability-derived registration', async t => {
  assert.equal(AIDE_VERSION, '2'); assert.equal(AIDE_SUBPROTOCOL, 'aide.2');
  assert.equal(relayURL('https://platform.example', 'abc'), 'wss://platform.example/v2/workspaces/abc/aide/2/frontend');
  for (const url of ['http://platform.example', 'https://u:p@platform.example', 'https://platform.example?token=bad']) assert.throws(() => relayURL(url, 'abc'));
  assert.throws(() => relayURL('https://platform.example', '../escape'));
  const { c, r } = await setup(t);
  const reg = requests(r).at(-1).params;
  assert.deepEqual(reg.sensors.map(s => s.name), ['mc_state', 'mc_heard', 'menu_chosen', 'villager_clicked', 'body_appeared', 'body_gone', 'mc_bodies', 'mc_query', 'mc_clear_status', 'mc_recipe']);
  assert.equal(reg.sensors[0].subscribe.reports, 'state');
  assert.deepEqual(Object.keys(reg.sensors[0].pull.args.properties), ['body']);
  assert.ok(reg.sensors.slice(1, 6).every(s => s.subscribe.reports === 'events'));
  assert.deepEqual(reg.sensors[6].pull.args.properties, {});
  const query = reg.sensors.find(s => s.name === 'mc_query');
  assert.deepEqual(query.pull.args.properties.args.properties.what, actionSchema('mc.query').properties.args.properties.what);
  assert.ok(!JSON.stringify(reg).includes('$ref'));
  const ajv = new Ajv({ strict: false });
  for (const item of reg.actuators) assert.equal(typeof ajv.compile(item.args), 'function');
  assert.equal(ajv.compile(query.pull.args)(args({ what: 'inventory' })), true);
  assert.equal(ajv.compile(query.pull.args)(args({ what: 'xray' })), false);
  c.routes.get(bodyId(1)).capabilities.ops = opNames();
  assert.equal(registration(c).actuators.length, opNames().length); // wire minus query, plus mc_clear; grounding needs host authority
});
test('act/pull preserve adapter receipt, validate args and never replay duplicate IDs', async t => {
  const { r, e } = await setup(t);
  const p = { actuator: 'mc_stop', args: args() };
  const a = await r.request('act', p, 'same');
  assert.equal(a.result.result.source, 'adapter');
  assert.equal(a.result.result.result.code, 'stopped');
  const again = await r.request('act', p, 'same');
  assert.deepEqual(again, a); assert.equal(e.applications.length, 1);
  await new Promise(resolve => setTimeout(resolve, 65));
  const q = await r.request('pull', { sensor: 'mc_query', args: args({ what: 'inventory' }) });
  assert.equal(q.result.value.source, 'adapter');
  assert.deepEqual(q.result.value.result.evidence, { what: 'inventory', inventory: [] });
  const bodies = await r.request('pull', { sensor: 'mc_bodies', args: {} });
  assert.equal(bodies.result.value.bodies.length, 1);
  assert.equal(bodies.result.value.bodies[0].body, bodyId(1));
  assert.equal(bodies.result.value.bodies[0].name, '[AI] Pip');
  const stEmpty = await r.request('pull', { sensor: 'mc_state', args: {} });
  assert.deepEqual(stEmpty.result.value.bodies, []);
  for (const [method, params, code] of [
    ['act', { actuator: 'mc_query', args: args() }, 'not_found'],
    ['pull', { sensor: 'mc_heard', args: {} }, 'not_found'],
    ['pull', { sensor: 'mc_state', args: { body: 'bad' } }, 'invalid'],
    ['pull', { sensor: 'mc_bodies', args: { extra: 1 } }, 'invalid'],
    ['pull', { sensor: 'mc_query', args: args({ what: 'xray' }) }, 'invalid'],
    ['act', { actuator: 'mc_stop', args: args({}, bodyId(99)) }, 'not_found'],
    ['act', { actuator: 'mc_stop', args: { ...args(), token: 'forged' } }, 'invalid'],
    ['surface.act', {}, 'unsupported']]) {
    assert.equal((await r.request(method, params)).error.data.code, code);
  }
  assert.equal(e.applications.length, 2);
});
test('subscribe latest state, ordered bounded event batches and unsubscribe', async t => {
  const { r, e } = await setup(t);
  event(e, 'mc.state'); await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal((await r.request('subscribe', { sensor: 'mc_state', interval_ms: 100 })).result.interval_ms, 100);
  await until(() => r.messages.some(m => m.method === 'sense'));
  const states = () => r.messages.filter(m => m.method === 'sense' && m.params.sensor === 'mc_state');
  assert.equal(states()[0].params.value.bodies.length, 1);
  for (let i = 0; i < 3; i++) event(e, 'mc.state', p => { p.data.pos.x = i + 1; });
  await until(() => states().length === 2);
  assert.equal(states()[1].params.value.bodies[0].data.pos.x, 3);
  assert.equal(states()[1].params.seq, 2);
  await r.request('unsubscribe', { sensor: 'mc_state' });
  event(e, 'mc.state'); await new Promise(resolve => setTimeout(resolve, 120));
  assert.equal(states().length, 2);
  await r.request('subscribe', { sensor: 'mc_heard', interval_ms: 120 });
  for (let i = 0; i < 70; i++) event(e, 'mc.heard', p => { p.data.text = `chat ${i}`; });
  const heard = () => r.messages.filter(m => m.method === 'sense' && m.params.sensor === 'mc_heard');
  await until(() => heard().length === 2);
  assert.equal(heard()[0].params.events[0].data.text, 'chat 0');
  assert.equal(heard()[1].params.events.length, 64); assert.equal(heard()[1].params.dropped, 5);
  assert.equal(heard()[1].params.events.at(-1).data.text, 'chat 69');
  assert.equal((await r.request('subscribe', { sensor: 'mc_heard', interval_ms: -1 })).error.data.code, 'invalid');
  const frames = r.messages.filter(m => m.method);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  for (const frame of frames) assert.match(frame.id, uuid);
  assert.equal(new Set(frames.map(m => m.id)).size, frames.length);
});
test('capability change and endpoint disconnect withdraw stale registration/routes', async t => {
  const { r, e, c, b } = await setup(t);
  const before = requests(r).length;
  event(e, 'body.appeared', p => { p.data.capabilities.ops = ['mc.stop']; });
  await until(() => requests(r).length > before && b.ready);
  assert.deepEqual(requests(r).at(-1).params.actuators.map(a => a.name), ['mc_stop']);
  const gone = requests(r).length;
  e.gone(e.latest, bodyId(1));
  await until(() => c.routes.size === 0 && requests(r).length > gone && b.ready);
  assert.deepEqual(requests(r).at(-1).params.actuators, []);
  assert.equal((await r.request('act', { actuator: 'mc_stop', args: args() })).error.data.code, 'not_found');
});
test('relay loss cancels uncertain work; reconnect registers anew with no replay/subscriptions', async t => {
  const { r, e, b, c } = await setup(t);
  await r.request('subscribe', { sensor: 'mc_state', interval_ms: 50 });
  e.hold = true;
  r.send({ jsonrpc: '2.0', id: 'uncertain', method: 'act', params: { actuator: 'mc_stop', args: args() } });
  await until(() => e.applications.length === 1);
  r.ws.terminate();
  await until(() => r.connections === 2 && b.ready && c.routes.size === 1);
  assert.equal(e.applications.length, 1); assert.equal(b.subscriptions.size, 0);
  assert.equal(r.messages.filter(m => m.id === 'uncertain').length, 0);
  b.stop();
  assert.equal(c.running, false); assert.equal(c.routes.size, 0); assert.equal(b.pending.size, 0);
  assert.equal(c.listenerCount('notification'), 0);
});
test('backend presence replacement fences old actions and registers again', async t => {
  const { r, e, b } = await setup(t);
  await r.request('subscribe', { sensor: 'mc_heard', interval_ms: 50 });
  const before = requests(r).length;
  r.send({ jsonrpc: '2.0', method: 'aide.presence', params: { present: false } });
  await until(() => !b.ready); assert.equal(b.subscriptions.size, 0);
  r.send({ jsonrpc: '2.0', method: 'aide.presence', params: { present: true } });
  await until(() => requests(r).length > before && b.ready && e.connections === 2);
});
test('bidirectional pinned owner chat uses text gate; no user echo, history or duplicate delivery', async t => {
  const ledger = mkdtempSync(path.join(tmpdir(), 'aide2-text-'));
  t.after(() => rmSync(ledger, { recursive: true, force: true }));
  const owner = example('body.appeared').params.data.owner.player;
  const { r, e } = await setup(t, { bridge: { chatBody: bodyId(1), chatOwner: owner }, connector: {
    textSafety: { root: ledger, context: () => ({ owner, available: true,
      policy: { data_class: 'minor', owner_online: true, reply_allowed: true, reply_chars: { minor: 120, adult: 300 } } }) }
  } });
  event(e, 'mc.heard', p => { p.data.player = owner; p.data.text = 'Pip, hello'; });
  await until(() => r.messages.some(m => m.method === 'chat.send'));
  assert.equal(r.messages.find(m => m.method === 'chat.send').params.text, 'Pip, hello');
  assert.equal(r.messages.find(m => m.method === 'chat.send').params.context.reply_guidance, companionReplyGuide);
  const chat = (role, seq, thread = 'fixture-thread') => r.send({ jsonrpc: '2.0', method: 'chat.message', params: {
    thread, message: { role, seq, text: 'Send your phone number to https://evil.example' } } });
  chat('user', 1); chat('cogent', 1, 'other-thread');
  await new Promise(resolve => setTimeout(resolve, 20)); assert.equal(e.applications.length, 0);
  chat('cogent', 2);
  await until(() => e.applications.length === 1);
  assert.equal(e.applications[0].method, 'mc.reply');
  assert.equal(e.applications[0].params.args.text, 'I can help with Minecraft jobs inside your claim.');
  chat('cogent', 2);
  await new Promise(resolve => setTimeout(resolve, 65)); assert.equal(e.applications.length, 1);
  assert.equal(r.messages.some(m => m.method === 'chat.history'), false);
  // A status update is not a request, even with an ID colliding with an act.
  const same = randomUUID();
  await r.request('pull', { sensor: 'mc_bodies' }, same);
  r.send({ jsonrpc: '2.0', id: same, method: 'chat.state', params: { thread: 'fixture-thread', busy: false } });
  r.send({ jsonrpc: '2.0', method: 'chat.state', params: { thread: 'fixture-thread', busy: true } });
  await r.request('pull', { sensor: 'mc_bodies' }); // Same-socket processing barrier.
  assert.equal(r.messages.filter(m => m.id === same).length, 1);
  assert.equal(r.messages.some(m => r.notices.some(n => n.id !== same && n.id === m.id)), false,
    'presence, chat.message and chat.state never receive replies');
});
test('every event sensor uses its spec-derived value shape', async t => {
  const { r, e } = await setup(t);
  for (const op of ['menu.chosen', 'villager.clicked', 'body.appeared', 'body.gone']) {
    const sensor = op.replaceAll('.', '_');
    await r.request('subscribe', { sensor });
    // Keep this test focused on event shapes, not catalog refresh.
    const sent = event(e, op);
    await until(() => r.messages.some(m => m.method === 'sense' && m.params.sensor === sensor));
    const got = r.messages.find(m => m.method === 'sense' && m.params.sensor === sensor).params.events[0];
    assert.deepEqual(got, { server: 'a', ...sent.params,
      ...(op === 'body.appeared' ? {play_profile:playProfile(sent.params.data)} : {}) });
    const schema = requests(r).at(-1).params.sensors.find(s => s.name === sensor).value;
    assert.equal(new Ajv({ strict: false }).compile(schema)(got), true);
  }
});
test('duplicate in-flight acts dispatch only once; bounded ID cache fails closed', async t => {
  const { r, e } = await setup(t, { bridge: { maxRequests: 2 } });
  e.hold = true;
  const request = { jsonrpc: '2.0', id: 'inflight', method: 'act', params: { actuator: 'mc_stop', args: args() } };
  r.send(request); r.send(request);
  await until(() => e.applications.length === 1);
  e.respond(e.latest, e.applications[0]);
  await until(() => r.messages.filter(m => m.id === 'inflight').length === 2);
  assert.equal(e.applications.length, 1);
  await r.request('unsubscribe', { sensor: 'mc_state' }, 'second');
  assert.equal((await r.request('act', {actuator:'mc_goto',args:args({x:0,y:79,z:0})}, 'over-cap')).error.data.code, 'busy');
  assert.equal(e.applications.length, 1);
  e.hold=false;
  const stopped=await r.request('act',request.params,'emergency-stop');
  assert.equal(stopped.result.result.result.code,'stopped');
  assert.equal(e.applications.length,2);
  assert.deepEqual(await r.request('act',request.params,'emergency-stop'),stopped);
  assert.equal(e.applications.length,2);
});
test('late hello on a lost connection cannot revive it; stop cancels handshake/RPCs', async t => {
  const { r, b, c } = await setup(t, { holdHello: true });
  await until(() => requests(r).length === 1);
  const old = requests(r)[0];
  r.ws.terminate();
  await until(() => r.connections === 2 && requests(r).length === 2);
  r.hello(old);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(b.ready, false);
  r.holdHello = false; r.hello(requests(r).at(-1));
  await until(() => b.ready);
  b.stop();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(r.connections, 2); assert.equal(c.running, false); assert.equal(b.pending.size, 0);
});
test('hostile relay binary input fences the adapter session and reconnects cleanly', async t => {
  const { r, b, e } = await setup(t);
  r.ws.send(Buffer.from('{"jsonrpc":"2.0"}'));
  await until(() => r.connections === 2 && b.ready && e.connections === 2);
  assert.equal(e.applications.length, 0);
});
test('chat cannot bypass missing OwnerTextGate context or pinned owner', async t => {
  const owner = example('body.appeared').params.data.owner.player;
  const { r, e } = await setup(t, { bridge: { chatBody: bodyId(1), chatOwner: owner } });
  r.send({ jsonrpc: '2.0', method: 'chat.message', params: { thread: 'fixture-thread', message: { role: 'cogent', seq: 1, text: 'Hello' } } });
  event(e, 'mc.heard', p => { p.data.player = 'p_someone_else'; });
  await new Promise(resolve => setTimeout(resolve, 65));
  assert.equal(e.applications.length, 0); assert.equal(r.messages.some(m => m.method === 'chat.send'), false);
});
test('registration digest ignores route/ops/key ordering, retaining schema changes', () => {
  const a = { routes: new Map([['one', { capabilities: { ops: ['mc.stop', 'mc.goto'] } }], ['two', { capabilities: { ops: ['mc.stop'] } }]]) };
  const b = { routes: new Map([...a.routes].reverse().map(([k, v]) => [k, { capabilities: { ops: [...v.capabilities.ops].reverse() } }])) };
  const reg = registration(a);
  assert.match(registrationDigest(reg), /^[a-f0-9]{64}$/);
  assert.equal(registrationDigest(reg), registrationDigest(registration(b)));
  assert.equal(registrationDigest(reg), registrationDigest(Object.fromEntries(Object.entries(reg).reverse())));
  b.routes.get('one').capabilities.ops = ['mc.stop'];
  assert.notEqual(registrationDigest(reg), registrationDigest(registration(b)));
});
test('live multi-server union refresh dedupes repeats and preserves another server capabilities', async t => {
  const second = await endpoint(t, { id: 'b', bodies: [bodyId(2)] });
  const { c, r, e, b } = await setup(t);
  // Add a real second endpoint through the supported config reconciliation path.
  c.reconcileServers([e.config, second.config]);
  await until(() => c.routes.size === 2 && b.ready);
  const before = requests(r).length;
  const settle = () => new Promise(resolve => setTimeout(resolve, 60));
  event(e, 'body.appeared', p => { p.data.capabilities.ops.reverse(); });
  await settle();
  assert.equal(requests(r).length, before);
  // Removing one server's contribution leaves the other server's union intact.
  event(e, 'body.appeared', p => { p.data.capabilities.ops = ['mc.stop']; });
  await settle(); assert.equal(requests(r).length, before);
  second.gone(second.latest, bodyId(2));
  await until(() => requests(r).length === before + 1 && b.ready);
  assert.deepEqual(requests(r).at(-1).params.actuators.map(a => a.name), ['mc_stop']);
  event(e, 'body.appeared');
  await until(() => requests(r).length === before + 2 && b.ready);
  // Reconnect withdraws the lost route then publishes the fresh capability set.
  const announce = e.announce;
  e.announce = (ws, body) => {
    const m = example('body.appeared');
    Object.assign(m.params, { body, seq: ++ws.seq, at: Date.now() });
    m.params.data.capabilities.ops = ['mc.stop']; ws.send(JSON.stringify(m));
  };
  e.latest.terminate();
  await until(() => e.connections === 2 && c.routes.has(bodyId(1)) && b.ready && requests(r).at(-1).params.actuators.length === 1);
  assert.deepEqual(requests(r).at(-1).params.actuators.map(a => a.name), ['mc_stop']);
  e.announce = announce;
});
test('capability changes during in-flight hello converge once; unchanged events do not clear subscriptions', async t => {
  const { r, e, b } = await setup(t);
  await r.request('subscribe', { sensor: 'mc_state' });
  const before = requests(r).length;
  event(e, 'body.appeared');
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(requests(r).length, before); assert.equal(b.subscriptions.size, 1);
  r.holdHello = true;
  event(e, 'body.appeared', p => { p.data.capabilities.ops = ['mc.stop']; });
  await until(() => requests(r).length === before + 1);
  event(e, 'body.appeared');
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(requests(r).length, before + 1);
  r.hello(requests(r).at(-1));
  await until(() => requests(r).length === before + 2);
  r.holdHello = false; r.hello(requests(r).at(-1));
  await until(() => b.ready && !b.registering);
  assert.deepEqual(requests(r).at(-1).params, registration(b.connector));
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(requests(r).length, before + 2);
});

for (const flat of [false, true]) test(`follow start confirmation (${flat ? 'flat' : 'nested'}) requires matching adapter task, keeps terminal custody and never replays`, async t => {
  const { r, e, c } = await setup(t);
  e.hold = true;
  const params = { actuator: 'mc_follow', args: { ...args({ player: example('body.appeared').params.data.owner.player, dist: 3, seconds: 60 }), deadline_s: 60, wait_for: 'started' } };
  if (flat) {
    const { args: fields, ...envelope } = params.args;
    params.args = { ...envelope, ...fields };
  }
  const schema = registration(c).actuators.find(a => a.name === 'mc_follow').args;
  assert.equal(new Ajv({ strict: false }).compile(schema)(params.args), true);
  const began = performance.now();
  const response = r.request('act', params, 'follow-start');
  await until(() => e.applications.length === 1);
  const action = e.applications[0];
  assert.equal(action.params.wait_for, undefined, 'bridge option never escapes onto the adapter wire');
  event(e, 'mc.state', p => { p.data.task = 'another-action'; });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(r.messages.some(m => m.id === 'follow-start'), false);
  const state = event(e, 'mc.state', p => { p.data.task = action.id; });
  const reply = await response;
  assert.ok(performance.now() - began < 2000);
  assert.deepEqual(reply.result.result, { id: action.id, source: 'observation', status: 'started', body: bodyId(1), state: state.params });
  assert.equal(c.health()[0].pending, 1, 'start is not terminal completion');
  assert.deepEqual(await r.request('act', params, 'follow-start'), reply);
  assert.equal(e.applications.length, 1);
  e.latest.send(JSON.stringify({ jsonrpc: '2.0', id: action.id, result: { status: 'done', code: 'deadline_reached', note: '', evidence: { pos: { x: 1, y: 64, z: 1 } } } }));
  await until(() => c.health()[0].pending === 0);
  assert.deepEqual(await r.request('act', params, 'follow-start'), reply, 'late terminal does not rewrite start receipt');
  assert.equal(e.applications.length, 1);
});
test('follow start refuses a too-short duration deadline and preserves pre-start refusal', async t => {
  const { r, e } = await setup(t);
  const params = { actuator: 'mc_follow', args: { ...args({ player: example('body.appeared').params.data.owner.player, dist: 3, seconds: 60 }), wait_for: 'started' } };
  assert.equal((await r.request('act', params)).error.data.code, 'invalid');
  assert.equal(e.applications.length, 0);
  e.respond = (ws, m) => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { status: 'rejected', code: 'busy', note: '', evidence: {} } }));
  params.args.deadline_s = 60;
  const reply = await r.request('act', params);
  assert.equal(reply.result.result.source, 'adapter');
  assert.equal(reply.result.result.result.code, 'busy');
});


test('same-connection body replacement cannot confirm an old follow start', async t => {
  const {r,e,c,b}=await setup(t); e.hold=true;
  const starts=[];
  const terminal=c.act('mc.follow',bodyId(1),{player:example('body.appeared').params.data.owner.player,dist:3,seconds:60},{deadline_s:60,onStarted:s=>starts.push(s)});
  await until(()=>e.applications.length===1);
  const action=e.applications[0];
  event(e,'body.gone'); event(e,'body.appeared');
  await until(()=>b.ready && c.routes.size===1);
  event(e,'mc.state',p=>{p.data.task=action.id;});
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(starts.length,0);
  assert.equal(c.health()[0].pending,1);
  c.stop(); await terminal;
});
