import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {FakeAdapter,FakeOwner} from '../owner/fake.mjs';
import {PlayerOwner} from '../owner/player.mjs';
import {PERSONAS,personaScript} from '../personas.mjs';
import {scriptFromYaml,runScript} from '../runner.mjs';
const fixtures={blocks:{'0,76,0':'stone','1,76,0':'stone','1,77,1':'chest'}};
function owner(id='Owner',f=fixtures) { const adapter=new FakeAdapter(); return {adapter,client:new FakeOwner(adapter,id,f)}; }
test('T-SIM-owner: same YAML covers all currently available player verbs',async()=>{
  const {adapter,client}=owner();
  const observer=new FakeOwner(adapter,'Observer');await observer.logOn();
  const script=scriptFromYaml(await readFile(new URL('../scripts/owner-verbs.yaml',import.meta.url),'utf8'));
  const a=await runScript(client,script);
  assert.equal(a.length,9); assert.equal(adapter.state('Owner').containers['1,77,1'].dirt,8);
  assert.equal(adapter.state('Owner').inventory.dirt,56);
  assert.deepEqual(a[6].observed.position,{x:0.5,y:77,z:4.5});
  const {client:again,adapter:next}=owner();await new FakeOwner(next,'Observer').logOn();
  assert.deepEqual(await runScript(again,script),a);
  assert.deepEqual(observer.observe().whispers,[{from:'Owner',text:'Private owner line.'}]);
});
test('observations are isolated copies; helper responses are explicit recorded actions',async()=>{
  const {adapter,client}=owner(); await client.logOn();
  assert.deepEqual(adapter.act('Owner','mc.query',{what:'inventory'}).evidence.inventory,{stick:1,dirt:64});
  adapter.act('Owner','mc.reply',{text:'On it.'});
  const snapshot=client.observe(); snapshot.whispers[0].text='mutated';
  assert.equal(client.observe().whispers[0].text,'On it.');
  await client.logOff(); assert.equal(adapter.act('Owner','mc.reply',{text:'No leak'}).status,'rejected');
});
test('clickHelper and chooseMenu interfaces drive fake-backed helper UI',async()=>{
  const {adapter,client}=owner(); await client.logOn();
  await client.clickHelper({helper:adapter.state('Owner').helper});
  adapter.act('Owner','menu.open',{jobs:['build','haul']});
  await runScript(client,scriptFromYaml(`steps:
  - do: chooseMenu
    args: {job: build, parameters: {height: 3}}
    expect: {menus: []}
`));
  assert.deepEqual(adapter.events.map(e=>e.method),['mc.clicked','menu.chosen']);
  assert.deepEqual(adapter.events[1].params.data.parameters,{height:3});
  await assert.rejects(client.chooseMenu({job:'build'}),/unavailable/);
  await assert.rejects(client.clickHelper({helper:'h_00000000'}),/not owner/);
});
test('PlayerOwner real UI seam is explicit, injectable and tested against fake',async()=>{
  const {client,adapter}=owner(); await client.logOn();
  const unavailable=new PlayerOwner({port:1});
  await assert.rejects(unavailable.clickHelper({helper:adapter.state('Owner').helper}),/requires explicit helperUI configuration/);
  await assert.rejects(unavailable.chooseMenu({job:'build'}),/requires explicit helperUI configuration/);
  const p=new PlayerOwner({port:1},{helperUI:{clickHelper:(_p,a,o)=>client.clickHelper(a,o),chooseMenu:(_p,a,o)=>client.chooseMenu(a,o)}});
  await p.clickHelper({helper:adapter.state('Owner').helper});
  client.adapter.act('Owner','menu.open',{jobs:['haul']}); await p.chooseMenu({job:'haul'});
  assert.equal(client.adapter.events.at(-1).method,'menu.chosen');
});
for(const name of Object.keys(PERSONAS)) test(`persona ${name}: deterministic synthetic owner events`,async()=>{
  const {adapter,client}=owner(name,PERSONAS[name]);
  await runScript(client,personaScript(name));
  assert.deepEqual(adapter.events.map(e=>e.params.data.text),PERSONAS[name].lines);
  assert.ok(adapter.events.every(e=>e.params.data.data_class===PERSONAS[name].dataClass));
});
test('offline, malformed input, missing stock and missing stick refuse without mutations',async()=>{
  const {client,adapter}=owner();
  await assert.rejects(client.say({text:'Pip'}),/offline/); await client.logOn();
  for(const args of [{text:'/op Owner'},{text:'hello\ncommand'}])await assert.rejects(client.say(args));
  await assert.rejects(client.whisper({to:'bad name',text:'hi'}));
  await assert.rejects(client.walkTo({x:NaN,y:0,z:0}));
  await assert.rejects(client.stock({at:{x:1,y:77,z:1},item:'dirt',count:65}),/insufficient/);
  assert.equal(adapter.state('Owner').inventory.dirt,64);
  adapter.state('Owner').inventory.stick=0;
  await assert.rejects(client.markRegion({from:{x:0,y:76,z:0},to:{x:1,y:76,z:0}}),/stick/);
});
test('owner sessions cannot share inventories or private replies',async()=>{
  const adapter=new FakeAdapter(),a=new FakeOwner(adapter,'a'),b=new FakeOwner(adapter,'b');
  await a.logOn();await b.logOn();adapter.act('a','mc.reply',{text:'private'});
  assert.deepEqual(b.observe().whispers,[]);a.observe().inventory[0].count=0;
  assert.equal(a.observe().inventory.find(i=>i.name==='stick').count,1);
});
test('fake whispers route to a player, never become a helper instruction',async()=>{
  const adapter=new FakeAdapter(),a=new FakeOwner(adapter,'Alice'),b=new FakeOwner(adapter,'Bob');
  await a.logOn();await b.logOn();await a.whisper({to:'Bob',text:'Private.'});
  assert.deepEqual(b.observe().whispers,[{from:'Alice',text:'Private.'}]);
  assert.deepEqual(a.observe().whispers,[]);assert.equal(adapter.seq,0);
  await assert.rejects(a.whisper({to:'Offline',text:'hello'}),/offline/);
});
test('inventory aggregates stacks identically and full chest refuses atomically',async()=>{
  const adapter=new FakeAdapter(),client=new FakeOwner(adapter,'Owner',{...fixtures,inventory:{dirt:1800}});
  await client.logOn();await client.stock({at:{x:1,y:77,z:1},item:'dirt',count:1728});
  await assert.rejects(client.stock({at:{x:1,y:77,z:1},item:'dirt',count:1}),/full/);
  assert.deepEqual(client.observe().inventory,[{name:'dirt',count:72}]);
  const player=new PlayerOwner({port:1});
  player.client={bot:{entity:{position:{x:0,y:77,z:0}},inventory:{items:()=>[{name:'dirt',count:64},{name:'dirt',count:8}]}}};
  assert.deepEqual((await player.observe()).inventory,client.observe().inventory);
  player.region={from:{x:0,y:76,z:0},to:{x:1,y:76,z:0}};
  (await player.observe()).region.from.x=999;
  assert.equal((await player.observe()).region.from.x,0);
});
test('abort during awaited look never enables movement or activates a corner',async()=>{
  for(const verb of ['walkTo','markRegion']) {
    const controller=new AbortController();let moves=0,clicks=0,cleared=false;
    const p=new PlayerOwner({port:1});
    class V { constructor(x,y,z){Object.assign(this,{x,y,z});} distanceTo(){return 1;} offset(){return this;} }
    p.client={bot:{entity:{position:new V(0,77,0),height:1.8},
      inventory:{items:()=>[{name:'stick'}]},equip:async()=>{},
      blockAt:()=>({name:'stone',position:new V(0,76,0)}),
      lookAt:async()=>controller.abort(new Error('cancelled mid-look')),
      activateBlock:async()=>{clicks++;},setControlState:()=>{moves++;},clearControlStates:()=>{cleared=true;}}};
    const args=verb==='walkTo'?{x:3,y:77,z:0}:{from:{x:0,y:76,z:0},to:{x:1,y:76,z:0}};
    await assert.rejects(p[verb](args,{signal:controller.signal}),/cancelled mid-look/);
    assert.equal(clicks,0);assert.equal(moves,0);assert.equal(p.region,null);
    if(verb==='walkTo')assert.equal(cleared,true);
  }
});
test('fake mc.heard and mc.clicked events validate against checked-in wire schemas',async()=>{
  const {createRequire}=await import('node:module');
  const require=createRequire(import.meta.resolve('craftmax-driver/package.json'));
  const Ajv=require('ajv/dist/2020.js').default;
  const ajv=new Ajv({strict:true,allErrors:true});
  ajv.addSchema(JSON.parse(await readFile(new URL('../../spec/v0.1/defs.json',import.meta.url),'utf8')));
  const {adapter,client}=owner();await client.logOn();
  await client.say({text:'Pip, build here.'});await client.whisper({to:'Pip',text:'Build here privately.'});
  await client.clickHelper({helper:adapter.state('Owner').helper});
  for(const event of adapter.events) {
    const schema=JSON.parse(await readFile(new URL(`../../spec/v0.1/events/${event.method}.json`,import.meta.url),'utf8'));
    const validate=ajv.getSchema(schema.$id)??ajv.compile(schema);
    assert.ok(validate(event.params),JSON.stringify(validate.errors));
    assert.deepEqual(event.params.data.owner_pos,{x:0,y:77,z:0});
    assert.equal(event.params.data.looking_at,null);
    assert.equal(event.jsonrpc,'2.0');assert.equal(Object.hasOwn(event,'id'),false);
  }
  const n=adapter.seq;await client.say({text:'Hello, neighbours.'});assert.equal(adapter.seq,n);
});
