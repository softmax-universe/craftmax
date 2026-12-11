import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
const root=new URL('../../',import.meta.url).pathname;
const {Connector}=await import(`${root}/connector/index.mjs`);
const {Aide2Bridge,registration}=await import(`${root}/connector/aide2.mjs`);
const {WorldMemory}=await import(`${root}/connector/world-memory.mjs`);
const {configuredWorldMemory}=await import(`${root}/examples/aide-command-deck/world-memory.mjs`);
const {CreativeBuilds}=await import(`${root}/connector/creative-build.mjs`);
const {BUILD_OPS}=await import(`${root}/driver/src/creative-build-job.mjs`);
const {world,placements,source,body,contextFor}=await import(`${root}/driver/test-support/creative-build-fixture.mjs`);
const {endpoint,until}=await import(`${root}/connector/test/endpoint.mjs`);
const {WebSocketServer}=await import(`${root}/connector/node_modules/ws/wrapper.mjs`);
const {default:Ajv}=await import(`${root}/driver/node_modules/ajv/dist/2020.js`);
const scratch=process.env.TMPDIR??(await import('node:os')).tmpdir();
const example=op=>JSON.parse(readFileSync(`${root}/spec/v0.1/examples/valid/event.${op}.json`)).message;
test('opt-in deck configuration persists by world and owner, not body',t=>{
  const dir=mkdtempSync(join(scratch,'world-memory-config-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  assert.equal(configuredWorldMemory({},dir,'p_owner1'),undefined);
  assert.throws(()=>configuredWorldMemory({CRAFTMAX_WORLD_MEMORY_DIR:dir},dir,'p_owner1'));
  const env={CRAFTMAX_WORLD:'test-world'};
  const m=configuredWorldMemory(env,dir,'p_owner1');m.remember({name:'plaza',fact:'meet here'});
  assert.equal(configuredWorldMemory(env,dir,'p_owner1').pinned.length,1);
  assert.equal(configuredWorldMemory({CRAFTMAX_WORLD:'another'},dir,'p_owner1').pinned.length,0);
  assert.equal(configuredWorldMemory(env,dir,'p_other').pinned.length,0);
});
test('typed build aggregate publishes confirmed cells once for complete and partial jobs',async()=>{
  for(const partial of [false,true]) {
    const w=world(),route={server:'fixture',capabilities:{ops:[...BUILD_OPS]}};
    let n=0;const events=[];
    const connector={routes:new Map([[body,route]]),servers:new Map([['fixture',{lastSend:0,connectionGap:0,bodyNext:new Map()}]]),options:{now:()=>performance.now()},act:async(op,b,args,options)=>{
      if(partial&&op==='mc.place'&&++n===4)return {source:'local'};
      return w.deliver({kind:op,body:b,payload:args},options.admit);
    }};
    const builds=new CreativeBuilds(connector,()=>({valid:()=>true,context:contextFor(placements)}),{onOutcome:e=>events.push(e)});
    const first=await builds.start({body,source,placements,approval:'owner-approved'},{landmark:{name:'horse'}});
    await until(()=>events.length===1);
    assert.equal(events[0].id,first.job_id);assert.equal(events[0].complete,!partial);
    assert.equal(events[0].cells.length,partial?3:24);assert.equal(events[0].landmark.name,'horse');
    assert.equal(events[0].route,route);builds.close();
  }
});
test('optional public AIDE tools strip metadata, pin memory and project native owner plus Blackboard',async t=>{
  const dir=mkdtempSync(join(scratch,'world-memory-bridge-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const w=world();
  const e=await endpoint(t,{ops:[...new Set([...BUILD_OPS,'mc.fill_area','mc.clear_area'])],limits:{actions_per_s_body:1000,actions_per_s_connection:1000}});
  e.respond=async(ws,m)=>{
    assert.equal(Object.hasOwn(m.params,'landmark'),false);assert.equal(Object.hasOwn(m.params.args,'landmark'),false);
    if(BUILD_OPS.includes(m.method)){const r=await w.deliver({kind:m.method,body:m.params.body,payload:m.params.args});ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:r.result}));return;}
    const a=m.params.args,isClear=m.method==='mc.clear_area';
    ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:isClear?'area_cleared':'area_filled',note:'',evidence:{completed:1,changed:[{pos:{x:a.x,y:a.y,z:a.z},from:isClear?'minecraft:stone':'minecraft:air',to:isClear?'minecraft:air':a.block}],skipped:[]}}}));
  };
  const wss=new WebSocketServer({host:'127.0.0.1',port:0});await once(wss,'listening');
  t.after(async()=>{for(const ws of wss.clients)ws.terminate();await new Promise(r=>wss.close(r));});
  const answers=new Map();let ws,hello;
  wss.on('connection',socket=>{ws=socket;socket.once('message',()=>{socket.send(JSON.stringify({binding:{version:'2',max_message_bytes:1048576}}));socket.on('message',data=>{
    const m=JSON.parse(data);if(m.method==='hello'){hello=m.params;socket.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{chat:{thread:'memory'}}}));}else if(!m.method)answers.set(m.id,m);
  });});});
  const c=new Connector({servers:[e.config],minIntervalMs:1,textSafety:{root:join(dir,'text'),context:()=>({owner:'p_owner1',available:true,policy:{data_class:'minor',owner_online:true,reply_allowed:true}})}});
  const memory=new WorldMemory({world:'world',owner:'p_owner1',file:join(dir,'memory.json')});
  const b=new Aide2Bridge({connector:c,platformURL:`http://127.0.0.1:${wss.address().port}`,workspaceId:'memory',token:'fixture',chatBody:body,chatOwner:'p_owner1',worldMemory:memory,buildApproval:()=>({valid:()=>true,context:contextFor(placements)})});
  t.after(()=>b.stop());b.start();await until(()=>b.ready&&c.routes.has(body));
  const request=async(method,params,id=randomUUID())=>{ws.send(JSON.stringify({jsonrpc:'2.0',id,method,params}));await until(()=>answers.has(id));return answers.get(id);};
  const state=example('mc.state');Object.assign(state.params,{body,seq:++e.latest.seq,at:Date.now()});
  Object.assign(state.params.data.owner,{player:'p_owner1',pos:{x:1,y:78,z:2},snapshot:{version:1,captured_at:Date.now(),pos:{x:1.7,y:78,z:2.2},yaw:0,pitch:0,look:{x:0,y:0,z:1},looking_at:{x:1,y:78,z:2,block:'minecraft:stone',face:'up',distance:1},entity:null,under_feet:null}});const {validateMessage}=await import(`${root}/driver/src/schema.mjs`);assert.equal(validateMessage('to_runtime',state).ok,true,JSON.stringify(validateMessage('to_runtime',state)));e.latest.send(JSON.stringify(state));
  // Learning the pinned owner changes its verified capability catalog; wait
  // for the refreshed hello before issuing public actuator requests.
  await until(()=>b.states.get(body)?.data.blackboard && b.ready);
  const before=e.applications.length;
  const remembered=await request('act',{actuator:'mc_remember',args:{body,name:'plaza',fact:'meet here',at:'here'}},'teaching');
  assert.equal(remembered.result.result.source,'local');assert.equal(memory.pinned[0].center.x,1);
  await request('act',{actuator:'mc_remember',args:{body,name:'different',fact:'ignored'}},'teaching');
  assert.equal(memory.pinned.length,1);assert.equal(e.applications.length,before);
  assert.ok((await request('act',{actuator:'mc_remember',args:{body:'h_00000002',name:'bad',fact:'bad'}})).error);
  const args={x:1,y:78,z:2,x2:1,y2:78,z2:2,block:'minecraft:stone'};
  const schema=hello.actuators.find(a=>a.name==='mc_fill_area').args,validate=new Ajv({strict:false}).compile(schema);
  for(const named of [{body,args,landmark:{name:'horse'}},{body,...args,landmark:{name:'horse'}}])assert.equal(validate(named),true,JSON.stringify(validate.errors));
  const filled=await request('act',{actuator:'mc_fill_area',args:{body,args,landmark:{name:'horse',kind:'statue'}}});
  assert.equal(filled.result.result.source,'adapter',JSON.stringify(filled));assert.equal(memory.recentBuilds.length,1);assert.equal(memory.recentBuilds[0].name,'horse');
  const pulled=await request('pull',{sensor:'mc_state',args:{body}});
  const projected=pulled.result.value.bodies[0];assert.equal(projected.data.owner.player,'p_owner1');assert.equal(projected.data.blackboard.recentBuilds.length,1);
  const stateValidate=new Ajv({strict:false}).compile(hello.sensors.find(s=>s.name==='mc_state').value);assert.equal(stateValidate(pulled.result.value),true,JSON.stringify(stateValidate.errors));
  const {block,...clear}=args;await request('act',{actuator:'mc_clear_area',args:{body,args:clear}});assert.equal(memory.recentBuilds.length,0);
  const count=e.applications.length;assert.ok((await request('act',{actuator:'mc_fill_area',args:{body,args,landmark:{name:'bad',extra:true}}})).error);assert.equal(e.applications.length,count);
  assert.equal(registration(c).actuators.some(a=>a.name==='mc_remember'),false);
  const job=await request('act',{actuator:'mc_build',args:{body,source,placements,approval:'owner-approved',landmark:{name:'typed horse',kind:'statue'}}});
  assert.equal(job.result.result.source,'controller');
  await until(()=>memory.recentBuilds.length===1);
  assert.equal(memory.recentBuilds[0].id,job.result.result.job_id);assert.equal(memory.recentBuilds[0].name,'typed horse');
  assert.equal(memory.recentBuilds[0].cells.length,24);assert.equal(memory.recentBuilds[0].complete,true);
});