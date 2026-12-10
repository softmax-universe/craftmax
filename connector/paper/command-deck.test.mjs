// Owned local Paper + actual neutral v4/Speaker; recorded Pi decisions, no live model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { fixture, until, serverPos, agree, distance, sleep } from '../../driver/conformance/fixture.mjs';
import { setHand, blockViews, handViews } from '../../driver/conformance/blocks-fixture.mjs';
import { endpointConfig } from '../../driver/src/client.mjs';
import { launch } from '../../examples/aide-command-deck/run.mjs';

const harness = process.env.AIDE2_HARNESS_V4;
test('neutral harness + CraftMax deck: Pip follow/goto/stop/build on Paper', { skip:!harness, timeout:120000 }, async t => {
  const f = await fixture(t);
  const { workspace } = await import(pathToFileURL(join(resolve(harness), 'controller/test/workspace.mjs')));
  const directory = workspace(['message-router', 'memory', 'speaker']);
  t.after(() => rmSync(directory, {recursive:true, force:true}));
  const privateDir = mkdtempSync(join(tmpdir(), 'deck-recorded-'));
  t.after(() => rmSync(privateDir, {recursive:true, force:true}));
  const tokenFile = join(privateDir, 'adapter.token'), tapeFile = join(privateDir, 'tape.json');
  const endpoint = endpointConfig(); writeFileSync(tokenFile, endpoint.token, {mode:0o600});
  const request = 'Build the two-block dirt floor.';
  const build = { x:3, y:78, z:0, x2:3, y2:78, z2:1, block:'minecraft:dirt' };
  writeFileSync(tapeFile, JSON.stringify({requests:{[request]:[
    {name:'aide_capabilities', args:{}},
    {name:'aide_pull', args:{app_id:'craftmax', sensor:'mc_bodies', args:{}}},
    {name:'aide_act', args:{app_id:'craftmax', actuator:'mc_fill_area', args:{body:f.body, deadline_s:20, args:build}}},
  ]}}));
  const config = join(privateDir, 'model.json'); writeFileSync(config, '{}');
  const registryFile = join(directory, 'registry.json'), registry = JSON.parse(readFileSync(registryFile));
  registry.speaker.environment.push('NODE_OPTIONS', 'DECK_RECORDED_TAPE');
  writeFileSync(registryFile, JSON.stringify(registry));
  const settings = {NODE_OPTIONS:'--import='+fileURLToPath(new URL('./deck-recorded-pi.mjs', import.meta.url)),
    DECK_RECORDED_TAPE:tapeFile, AIDE_SPEAKER_MODEL_CONFIG:config};
  const before = Object.fromEntries(Object.keys(settings).map(k => [k, process.env[k]]));
  Object.assign(process.env, settings);
  t.after(() => {for(const [k,v] of Object.entries(before)) v===undefined?delete process.env[k]:process.env[k]=v;});
  f.c.close(); await f.c.whenClosed(); // Fixture transport is setup/observation only.
  const runtime = await launch({AIDE2_HARNESS_V4:resolve(harness), AIDE_WORKSPACE:directory,
    AIDE_SPEAKER_MODEL_CONFIG:config, AIDE_BUILDER_MODEL_CONFIG:config,
    CRAFTMAX_BODY:f.body, CRAFTMAX_OWNER:f.data.owner.player,
    ADAPTER_TOKEN_FILE:tokenFile, ADAPTER_URL:endpoint.url, COMMAND_DECK_PORT:'0'});
  t.after(() => runtime.close());
  await until(() => runtime.bridge.ready && runtime.bridge.bodies.has(f.body) && runtime.bridge.states.has(f.body), 20000);
  const post = async (path, body) => {
    const response = await fetch(runtime.origin + path, {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    assert.equal(response.status, 200, await response.clone().text());
    const answer = await response.json(); assert.equal(answer.accepted,true); return answer;
  };
  const readyForAction = () => {
    const server = runtime.bridge.connector.servers.get('paper');
    return sleep(Math.max(server.connectionGap,server.bodyGap) + 20);
  };
  const action = async (op,args) => {
    await readyForAction(); // Fixture pacing before admission, never retry a refused/uncertain action.
    const admitted = await post('/api/action',{op,args});
    return until(() => runtime.sidecar.snapshot().recent_events.find(e => e.type==='action.result' && e.data.id===admitted.id && e.data.phase==='terminal')?.data, 15000);
  };
  const start = await serverPos(f);
  const follow = await post('/api/action',{op:'mc.follow',args:{player:f.data.owner.player,dist:3,seconds:20}});
  await until(() => typeof runtime.bridge.states.get(f.body)?.data.task === 'string');
  await f.r.run('tp Owner 10.5 78 0.5');
  await until(async () => distance(await serverPos(f), start)>2 && distance(await serverPos(f),f.o.bot.entity.position)<=3.6);
  await until(() => distance(f.o.entityByUuid(f.e.uuid).position,f.o.bot.entity.position)<=3.6);
  const stopped = await action('mc.stop',{});
  assert.equal(stopped.receipt.source,'adapter'); assert.equal(stopped.receipt.result.code,'stopped');
  const followed = (await until(() => runtime.sidecar.snapshot().recent_events.find(e => e.type==='action.result' && e.data.id===follow.id && e.data.phase==='terminal'))).data.receipt;
  assert.equal(followed.source,'adapter'); assert.equal(followed.result.status,'cancelled'); assert.equal(followed.result.code,'stopped');
  const still = await serverPos(f); await sleep(400); await agree(f,still,0.2);
  await f.r.run('tp Owner 0.5 78 0.5');
  await sleep(150);
  await action('mc.query',{what:'inventory'}); // Query triggers a fresh adapter state after owner teleport.
  await until(() => distance(runtime.bridge.states.get(f.body)?.data.owner.pos ?? {x:999,y:999,z:999},{x:0,y:78,z:0})<0.2);
  const pos = runtime.bridge.states.get(f.body).data.owner.pos;
  const arrived = await action('mc.goto',{...pos,r:1});
  assert.equal(arrived.receipt.source,'adapter'); assert.equal(arrived.receipt.result.code,'arrived');
  await agree(f,pos,1.1);
  await setHand(f,'minecraft:dirt',2);
  await blockViews(f,{x:3,y:78,z:0},'minecraft:air');
  await blockViews(f,{x:3,y:78,z:1},'minecraft:air');
  await readyForAction();
  await post('/api/chat',{text:request});
  await until(() => {try {return readFileSync(tapeFile+'.results','utf8').trim().split('\n').length>=3;}catch{return false;}},30000);
  const results = readFileSync(tapeFile+'.results','utf8').trim().split('\n').map(s=>JSON.parse(JSON.parse(s).value));
  const delivered = JSON.parse(results.at(-1).result);
  const final = delivered.result.result; // answered -> AIDE act result -> Connector receipt.
  assert.equal(final.source,'adapter'); assert.equal(final.result.status,'done');
  assert.equal(final.result.evidence.changed.length,2);
  assert.deepEqual(final.result.evidence.skipped,[]);
  await blockViews(f,{x:3,y:78,z:0},'minecraft:dirt'); await blockViews(f,{x:3,y:78,z:1},'minecraft:dirt');
  await handViews(f,null);
  console.log(JSON.stringify({proof:'actual neutral v4 + Speaker + deck + Paper',decisions:'recorded fixture, not model grounding',body:f.body,
    follow:followed,stop:stopped.receipt,goto:arrived.receipt,build:final,world:'independent owner/RCON positions and both blocks, empty hand'}));
});
