import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LEVELS, selectEpisodes, plan } from '../curriculum.mjs';
import { options } from '../run.mjs';
import { perturb, validateConfig } from '../perturbations.mjs';
import { run, transcript, httpDeck } from '../runner.mjs';
const cli = new URL('../run.mjs', import.meta.url);

test('six progressive levels reference the 30-entry catalog without fabricated blueprints', () => {
  assert.deepEqual(LEVELS.map(l => l.id), ['L0','L1','L2','L3','L4','L5']);
  assert.equal(new Set(plan({}).catalog.map(e => e.id)).size, 30);
  assert.deepEqual(selectEpisodes({ level: 'L1' }).map(e => e.catalogId), ['park-bench','stone-fountain','christmas-tree']);
  assert.deepEqual(selectEpisodes({ level: 'L4' }).map(e => e.catalogId), ['town-square','large-park','mountain-retreat-center']);
  assert.match(selectEpisodes({ episode: 'stories' })[0].text, /2 more stories.*stairs/);
  assert.deepEqual(selectEpisodes({ level: 'L3' }).map(e => e.perturb ?? null), ['steering','sabotage',null]);
  assert.throws(() => selectEpisodes({ level: 'L6' }));
  assert.throws(() => selectEpisodes({ level: 'L1', episode: 'dance' }));
});

test('dry-run CLI is credential-free, emits JSON, selects episodes and rejects malformed flags', () => {
  const output = execFileSync(process.execPath, [cli.pathname,'--dry-run','--watch','--level','L3','--episode','repair'], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  const p = JSON.parse(output);
  assert.equal(p.mode, 'dry-run'); assert.equal(p.watch, true);
  assert.deepEqual(p.episodes.map(e => e.id), ['repair']);
  assert.equal(p.episodes[0].perturb, 'sabotage');
  for (const args of [['--level','L9'],['--dry-run','--bogus'],['--timeout','NaN'],['--episode','../bad']])
    assert.notEqual(spawnSync(process.execPath, [cli.pathname,...args]).status, 0);
  assert.throws(() => options(['--level']));
});

const ctx = extra => ({ config: {}, add() {}, deck: {}, player: {},
  wait: async fn => { const v = await fn(); if (!v) throw Error('predicate not satisfied'); return v; }, ...extra });

test('steering waits for an in-flight mutation and requires steering admission', async () => {
  const calls = [], e = selectEpisodes({ episode: 'steering' })[0];
  const c = ctx({ observe: async () => ({ status: { busy: true } }),
    deck: { get: async () => ({ entries: [{ seq: 1, kind: 'action', phase: 'dispatch-attempt', id: 'a', op: 'mc.fill_area' }] }) },
    say: async (...args) => calls.push(args) });
  await perturb(e,c,new Set());
  assert.deepEqual(calls, [[e.adjustment,{ steering: true }]]);
  c.deck.get = async () => ({ entries: [{ seq: 1, kind: 'action', phase: 'dispatch-attempt', id: 'a', op: 'mc.fill_area' }, { seq: 2, kind: 'action', phase: 'result', id: 'a' }] });
  await assert.rejects(perturb(e,c,new Set()), /predicate/);
  assert.equal(calls.length,1);
});

test('sabotage is observed before request and repair is independently corroborated', async () => {
  const calls = [], pos = { x:1,y:66,z:2 }, block = 'minecraft:stone_bricks';
  const c = ctx({ config: { sabotage: { pos, block } }, player: {
    assertBlock: async (p,b) => calls.push(['assert',p,b]), setAir: async p => calls.push(['air',p]) },
    say: async t => calls.push(['say',t]), settle: async () => ({ overview: {}, replies: [] }) });
  await perturb(selectEpisodes({ episode:'repair' })[0],c,new Set());
  assert.deepEqual(calls.map(c => c[0]), ['assert','air','assert','say','assert']);
  assert.equal(calls[0][2],block); assert.equal(calls[2][2],'minecraft:air'); assert.equal(calls[4][2],block);
  c.player.assertBlock = async () => { throw Error('wrong wall'); };
  await assert.rejects(perturb(selectEpisodes({ episode:'repair' })[0],c,new Set()), /wrong wall/);
});

test('live validation refuses missing ownership, gaze, sabotage and unsupported Factory hooks', () => {
  for (const [config, episodes] of [[{},[]],[{ownedFixture:true},selectEpisodes({level:'L1'})],
    [{ownedFixture:true},selectEpisodes({episode:'repair'})],[{ownedFixture:true},selectEpisodes({level:'L5'})]])
    assert.throws(() => validateConfig(config,episodes));
  validateConfig({ownedFixture:true},selectEpisodes({level:'L0'}));
  assert.throws(() => httpDeck('https://example.com',new AbortController().signal));
});

test('diagnostic run writes monotonic observer events; completion is not a world verdict', async t => {
  const dir = mkdtempSync(join(tmpdir(),'pip-curriculum-')); t.after(() => rmSync(dir,{recursive:true,force:true}));
  const o = { status: { connected:true,busy:false }, state:{body:'h_pip',data:{}}, chat:[] };
  let stopped = 0, closed = 0;
  const deck = { overview:async () => structuredClone(o), get:async () => ({entries:[]}),
    post:async (path,value) => { if (path === '/api/cancel') stopped++; else o.chat.push({id:'reply-'+o.chat.length,role:'cogent',text:value.text}); return {accepted:true}; } };
  const report = await run({level:'L0',episode:'dance',output:dir,timeoutMs:1000}, {ownedFixture:true,deck,player:{close:async () => closed++}});
  assert.equal(report.status,'completed'); assert.equal(stopped,1); assert.equal(closed,1);
  assert.equal(report.results[0].verdict.status,'ungraded');
  const rows = readFileSync(report.events,'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(e => e.seq),rows.map((_,i) => i+1));
  assert.ok(rows.some(e => e.type==='prompt_sent')); assert.ok(rows.every(e => Number.isFinite(e.at)));
  assert.throws(() => transcript(dir,'second'),/EEXIST/);
});

test('binding loss fails without chat replay, cancels owned work, closes player and preserves prefix', async t => {
  const dir = mkdtempSync(join(tmpdir(),'pip-curriculum-')); t.after(() => rmSync(dir,{recursive:true,force:true}));
  let calls = 0, chats = 0, stops = 0, closed = 0;
  const deck = { overview:async () => ({status:{connected:++calls<3,busy:false},state:{body:'h_pip'},chat:[]}),
    get:async () => ({entries:[]}), post:async path => { if(path==='/api/chat')chats++; else stops++; return {}; } };
  const report = await run({level:'L0',episode:'dance',output:dir,timeoutMs:1000}, {ownedFixture:true,deck,player:{close:async()=>closed++}});
  assert.equal(report.status,'failed'); assert.equal(chats,0); assert.equal(stops,1); assert.equal(closed,1);
  assert.ok(readFileSync(report.events,'utf8').includes('binding lost'));
});
