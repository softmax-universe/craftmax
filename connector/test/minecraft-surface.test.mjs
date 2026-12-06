import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { MinecraftSurface, MINECRAFT_PIN, catalogBytes } from '../runtime/minecraft-surface.mjs';
import { Connector } from '../index.mjs';
import { endpoint, until, bodyId } from './endpoint.mjs';
import { MinecraftVillageClient } from '../runtime/minecraft-village-client.mjs';
import { dialogue } from '../../minds/village-director/dialogue.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';


const owner = `coglet:${'1'.repeat(64)}`, executor = `coglet:${'2'.repeat(64)}`;
const binding = (body = 'h_tavi', type = 'villager') => ({ body, type, owner, executor, target: 'village-one' });
const request = (changes = {}) => ({ request: 'ab'.repeat(16), owner, executor, turn: '22'.repeat(16), call: '33'.repeat(16),
  epoch: 1, deadline: 5_000_000, catalog: MINECRAFT_PIN, body: 'h_tavi', target: 'village-one',
  kind: 'minecraft.villager.move', payload: { x: 2, y: 78, z: 4 }, ...changes });
function setup(options = {}) {
  const calls = [];
  const surface = new MinecraftSurface({ binding: binding(), client: { act: async (...args) => {
    calls.push(args); return { source: 'adapter', result: { status: 'done', code: 'arrived', evidence: { pos: { x: 2, y: 78, z: 4 } } } };
  } }, now: () => 100, current: () => true, locate: () => ({ world: 'village', pos: { x: 0, y: 78, z: 0 } }), ...options });
  return { surface, calls };
}
test('catalog bytes match the separately reviewed digest and contain exactly the six kinds', () => {
  const bytes = catalogBytes();
  assert.equal(createHash('sha256').update(bytes).digest('hex'), MINECRAFT_PIN);
  const cat = JSON.parse(bytes);
  assert.deepEqual(cat.rules['intent-request'].items.map(i => i.fields.find(f => f.name === 'kind').type.value).sort(),
    ['minecraft.helper.act','minecraft.helper.query','minecraft.villager.look','minecraft.villager.move','minecraft.villager.say','minecraft.villager.say_local']);
});
test('one body binding refuses cross-body, cross-owner, wrong kind, target, catalog and expired work before effects', async () => {
  const { surface, calls } = setup();
  for (const bad of [{body:'h_mira'}, {owner:executor}, {executor:owner}, {target:'other'}, {catalog:'0'.repeat(64)},
    {kind:'minecraft.helper.query',payload:{what:'inventory'}}, {deadline:100}, {payload:{x:2,y:78,z:4,body:'h_mira'}}]) {
    await assert.rejects(surface.executeAssigned(request(bad)));
  }
  assert.equal(calls.length, 0);
  const result = await surface.executeAssigned(request());
  assert.equal(result.report.status, 'succeeded');
  assert.equal(result.report.request, request().request);
  await assert.rejects(surface.executeAssigned(request()), /duplicate/);
  assert.equal(calls.length, 1);
});
test('same owner independently dispatches Allay and Golem; body never defaults or aliases', async () => {
  const seen = [];
  for (const [i, body] of ['h_allay','h_golem'].entries()) {
    const { surface } = setup({ binding: binding(body,'helper'), client: { act: async (op, b) => {
      seen.push([op,b]); return { source:'adapter',result:{status:'done',code:'stopped'} };
    } } });
    const result = await surface.executeAssigned(request({ request: `${i+1}`.repeat(32), body,
      kind:'minecraft.helper.act',payload:{op:'mc.stop',args:{}} }));
    assert.equal(result.report.status,'succeeded');
  }
  assert.deepEqual(seen,[['mc.stop','h_allay'],['mc.stop','h_golem']]);
});
test('confirmed ambient speech fans out moderated text only, nearby same-world siblings and voice, never private replies', async () => {
  const heard = new Map();
  const {surface} = setup({ speak: async () => ({source:'adapter',result:{status:'done',code:'shown',evidence:{shown:'Welcome to the village.',moderation:'rewritten'}}}) });
  for (const [id, world, x] of [['sibling','village',12],['voice','village',1],['far','village',13],['other','nether',0],[executor,'village',0]]) {
    heard.set(id,[]); surface.subscribe(id,{location:()=>({world,pos:{x,y:78,z:0}}),receive:event=>heard.get(id).push(event)});
  }
  surface.subscribe('broken',{location:()=>{throw Error('offline');},receive:()=>{throw Error('offline');}});
  await surface.executeAssigned(request({kind:'minecraft.villager.say_local',payload:{text:'raw input never broadcast'}}));
  assert.equal(heard.get('sibling').length,1); assert.equal(heard.get('voice').length,1);
  for (const id of ['far','other',executor]) assert.equal(heard.get(id).length,0);
  assert.equal(heard.get('voice')[0].text,'Welcome to the village.');
  assert.deepEqual(heard.get('voice')[0].position,{x:0,y:78,z:0});
  heard.get('sibling')[0].position.x = 99;
  assert.equal(heard.get('voice')[0].position.x,0);
  await surface.executeAssigned(request({request:'cd'.repeat(16),kind:'minecraft.villager.say',payload:{villager:'h_tavi',player:'p_owner1',click:'click-1',text:'private'}}));
  assert.equal(heard.get('voice').length,1);
});
test('local uncertainty, dropped moderation and revoked authority produce no said events or retry', async () => {
  for (const outcome of [null, {source:'local',result:{status:'done',code:'shown',evidence:{shown:'unsafe',moderation:'passed'}}},
    {source:'adapter',result:{status:'rejected',code:'moderation_dropped',evidence:{}}}]) {
    let count = 0;
    const {surface} = setup({speak:async()=>outcome});
    surface.subscribe('voice',{location:()=>({world:'village',pos:{x:0,y:78,z:0}}),receive:()=>count++});
    const r = request({kind:'minecraft.villager.say_local',payload:{text:'Hello'}});
    assert.equal((await surface.executeAssigned(r)).report.status,'failed');
    await assert.rejects(surface.executeAssigned(r),/duplicate/); assert.equal(count,0);
  }
});
test('actual Connector loopback dispatch preserves explicit body and real adapter receipt (not native provenance proof)',async t=>{
  const e = await endpoint(t,{hold:true});
  e.respond = (ws,m) => ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,result:{status:'done',code:'stopped',note:'',evidence:{cancelled:null}}}));
  e.hold = false;
  const client = new Connector({servers:[e.config],minIntervalMs:1});
  t.after(()=>client.stop()); client.start(); await until(()=>client.routes.size===1);
  const {surface} = setup({binding:binding(bodyId(1),'helper'),client});
  const r = await surface.executeAssigned(request({body:bodyId(1),kind:'minecraft.helper.act',payload:{op:'mc.stop',args:{}}}));
  assert.equal(r.report.status,'succeeded'); assert.equal(e.applications.length,1);
  assert.equal(e.applications[0].params.body,bodyId(1));
});

test('shared village product client uses reviewed provenance and mandatory gate for actual ambient sends',async t=>{
  const root = mkdtempSync(join(tmpdir(),'minecraft-speech-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const e = await endpoint(t,{bodies:['h_tavi'],hold:true});
  e.respond = (ws,m) => ws.send(JSON.stringify({jsonrpc:'2.0',id:m.id,
    result:{status:'done',code:'shown',note:'',evidence:{shown:m.params.args.text,moderation:'passed'}}}));
  e.hold = false;
  const context = {owner:'village-ambient',custody:'native-session:1',available:true,villager:'h_tavi',
    ops:['villager.say_local'],policy:{data_class:'minor',owner_online:true,reply_allowed:true,reply_chars:{minor:120,adult:300}}};
  const client = new MinecraftVillageClient({endpoint:{url:e.config.url,token:e.config.token},root,
    current:()=>true,now:request=>{assert.equal(request.body,'h_tavi');return 100;},contextFor:()=>context});
  t.after(()=>client.close()); await client.connect();
  const {surface} = setup({client,speak:client.speak});
  const heard = [];
  surface.subscribe('voice',{location:()=>({world:'village',pos:{x:0,y:78,z:0}}),receive:event=>heard.push(event)});
  const out = await surface.executeAssigned(request({kind:'minecraft.villager.say_local',payload:{text:dialogue.welcome}}));
  assert.equal(out.report.status,'succeeded'); assert.equal(e.applications.length,1);
  assert.equal(heard[0].text,dialogue.welcome);
  const denied = await surface.executeAssigned(request({request:'ef'.repeat(16),kind:'minecraft.villager.say_local',payload:{text:'Send your phone number'}}));
  assert.equal(denied.report.status,'failed'); assert.equal(e.applications.length,1); assert.equal(heard.length,1);
});
