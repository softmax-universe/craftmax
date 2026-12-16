import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LEVELS, selectEpisodes, plan } from '../curriculum.mjs';
import { options } from '../run.mjs';
import { perturb, validateConfig, gazeFor, verifyCoordination } from '../perturbations.mjs';
import { run, transcript, httpDeck } from '../runner.mjs';
import { openPlayer } from '../player.mjs';
import { Rcon } from '../../../driver/src/rcon.mjs';
const cli = new URL('../run.mjs', import.meta.url);

test('eight progressive levels reference the expanded catalog without fabricated blueprints', () => {
  assert.deepEqual(LEVELS.map(l => l.id), ['L0','L1','L2','L3','L4','L5','L6','L7']);
  assert.equal(new Set(plan({}).catalog.map(e => e.id)).size, 51);
  assert.deepEqual(selectEpisodes({ level: 'L1' }).map(e => e.catalogId), ['park-bench','stone-fountain','christmas-tree']);
  assert.deepEqual(selectEpisodes({ level: 'L4' }).map(e => e.catalogId), ['town-square','large-park','mountain-retreat-center']);
  assert.match(selectEpisodes({ episode: 'stories' })[0].text, /2 more stories.*stairs/);
  assert.deepEqual(selectEpisodes({ level: 'L3' }).map(e => e.perturb ?? null), ['steering','sabotage',null,'follow-to-build-preempt','multi-steer','stop-and-pivot','multi-sabotage','gaze-shift-redirect','ambiguous-stop','ambiguous-stop']);
  assert.throws(() => selectEpisodes({ level: 'L8' }));
  assert.equal(selectEpisodes({suite:'full-10x',level:'L5'}).length,5);
  assert.throws(() => selectEpisodes({suite:'typo'}));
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

test('requireHelper accepts bare and AI display names only for live helpers', async t => {
  t.mock.method(Rcon, 'connect', async () => ({ run: async () => 'Players online: Owner', close() {} }));
  const player = await openPlayer({ config: { playerName: 'Owner', rconPort: 25575 },
    signal: new AbortController().signal, watch: true, add() {}, env: {} });
  t.after(() => player.close());
  for (const name of ['Dot', '[AI] Dot']) {
    for (const body of [{ name }, { data: { name }, live: true }]) {
      await player.requireHelper('Dot', ctx({ observe: async () => ({ bodies: [body] }) }));
      await assert.rejects(player.requireHelper('Dot', ctx({ observe: async () => ({ bodies: [{ ...body, live: false }] }) })), /Spawn owned helper Dot/);
    }
  }
  for (const bodies of [undefined, [], [{ name: '[AI] Pip' }], [{ name: '[AI] Dotty' }]])
    await assert.rejects(player.requireHelper('Dot', ctx({ observe: async () => ({ bodies }) })), /Spawn owned helper Dot/);
});

test('gaze anchors facing at eyes and aims below-feet targets at their top face', async t => {
  const commands = [], events = [];
  t.mock.method(Rcon, 'connect', async () => ({
    run: async command => { commands.push(command); return 'Players online: Owner'; }, close() {},
  }));
  const player = await openPlayer({ config: { playerName: 'Owner', rconPort: 25575 },
    signal: new AbortController().signal, watch: true, add: (...args) => events.push(args), env: {} });
  t.after(() => player.close());
  for (const [y, aimY] of [[76, 76.99], [77, 77.5], [78, 78.5]]) {
    const pos = { x: 5, y, z: 9 };
    let lookingAt = { ...pos, x: 14 };
    await player.gaze(pos, ctx({
      observe: async () => ({ state: { data: { owner: {
        pos: { x: 1.5, y: 77, z: 9.5 }, snapshot: { looking_at: lookingAt },
      } } } }),
      wait: async fn => {
        assert.equal(await fn(), false, 'RCON acknowledgement is not grounded gaze');
        assert.equal(events.length, y - 76);
        lookingAt = pos;
        assert.equal(await fn(), true);
      },
    }));
    assert.equal(commands.at(-1), `execute as Owner at Owner anchored eyes run tp @s ~ ~ ~ facing 5.5 ${aimY} 9.5`);
    assert.deepEqual(events.at(-1), ['gaze_grounded', { looking_at: pos, source: 'adapter-owner-snapshot' }]);
  }
});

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

test('sabotage awaits gaze at the damaged wall before setting air', async () => {
  const calls = [], pos = { x:78,y:66,z:2 }, block = 'minecraft:stone_bricks';
  let gazed = false;
  const c = ctx({ config: { sabotage: { pos, block } }, player: {
    assertBlock: async (p,b) => calls.push(['assert',p,b]),
    gaze: async (p,context) => {
      assert.equal(p,pos); assert.equal(context,c);
      calls.push(['gaze',p]);
      await Promise.resolve();
      gazed = true;
    },
    setAir: async (p,context) => {
      assert.equal(p,pos); assert.equal(context,c); assert.equal(gazed,true);
      calls.push(['air',p]);
    } },
    say: async () => {}, settle: async () => ({ overview: {}, replies: [] }) });
  await perturb(selectEpisodes({ episode:'repair' })[0],c,new Set());
  assert.deepEqual(calls.map(c => c[0]), ['assert','gaze','air','assert','assert']);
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
  const o = { server_session:'session-1', status: { connected:true,busy:false }, state:{body:'h_pip',data:{}}, chat:[] };
  let stopped = 0, closed = 0;
  const deck = { overview:async () => structuredClone(o), get:async () => ({entries:o.chat.length ? [{seq:1,kind:'action',phase:'dispatch-attempt',id:'dance',op:'mc.emote'}] : []}),
    post:async (path,value) => { if (path === '/api/command') { stopped++; return {ok:true,result:{guest:{committed:{journal:{status:'committed'}}},stop:{result:{status:'done',code:'stopped'}}}}; } else o.chat.push({id:'reply-'+o.chat.length,role:'cogent',text:value.text}); return {accepted:true,paused:true}; } };
  const report = await run({level:'L0',episode:'dance',output:dir,timeoutMs:1000}, {ownedFixture:true,deck,player:{close:async () => closed++}});
  assert.equal(report.status,'completed'); assert.equal(stopped,1); assert.equal(closed,1);
  assert.equal(report.results[0].verdict.status,'ungraded');
  const rows = readFileSync(report.events,'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(e => e.seq),rows.map((_,i) => i+1));
  assert.ok(rows.some(e => e.type==='prompt_sent')); assert.ok(rows.every(e => Number.isFinite(e.at)));
  assert.throws(() => transcript(dir,'second'),/EEXIST/);
});

test('binding loss before admission fails without chat replay, never stops owner work, closes player and preserves prefix', async t => {
  const dir = mkdtempSync(join(tmpdir(),'pip-curriculum-')); t.after(() => rmSync(dir,{recursive:true,force:true}));
  let calls = 0, chats = 0, stops = 0, closed = 0;
  const deck = { overview:async () => ({server_session:'session-1',status:{connected:++calls<3,busy:false},state:{body:'h_pip'},chat:[]}),
    get:async () => ({entries:[]}), post:async path => { if(path==='/api/chat')chats++; else stops++; return {}; } };
  const report = await run({level:'L0',episode:'dance',output:dir,timeoutMs:1000}, {ownedFixture:true,deck,player:{close:async()=>closed++}});
  assert.equal(report.status,'failed'); assert.equal(chats,0); assert.equal(stops,0); assert.equal(closed,1);
  assert.ok(readFileSync(report.events,'utf8').includes('binding lost'));
});

test('timeout waiting for idle before admitting any turn never sends POST /api/cancel', async t => {
  const dir = mkdtempSync(join(tmpdir(),'pip-busy-')); t.after(() => rmSync(dir,{recursive:true,force:true}));
  const posts = [];
  const deck = { overview:async () => ({server_session:'s',status:{connected:true,busy:true},state:{body:'pip'},chat:[]}),
    get:async () => ({entries:[]}), post:async (path,value) => { posts.push(path); return {accepted:true,paused:true}; } };
  const report = await run({episode:'dance',output:dir,timeoutMs:50},{ownedFixture:true,deck,player:{}});
  assert.equal(report.status,'failed'); assert.deepEqual(report.results,[]);
  assert.deepEqual(posts,[]);
  assert.doesNotMatch(readFileSync(report.events,'utf8'),/cleanup_failed/);
});

test('Stop admission without confirmed pause fails the run', async t => {
  const dir = mkdtempSync(join(tmpdir(),'pip-stop-')); t.after(() => rmSync(dir,{recursive:true,force:true}));
  const o = {server_session:'s',status:{connected:true,busy:false},state:{body:'pip'},chat:[]};
  const deck = {overview:async()=>structuredClone(o),get:async()=>({entries:[]}),post:async(path)=>{
    if(path==='/api/chat') o.chat.push({id:'reply',role:'cogent'});
    return {accepted:true,paused:false};
  }};
  const report = await run({episode:'dance',output:dir,timeoutMs:1000},{ownedFixture:true,deck,player:{}});
  assert.equal(report.status,'failed');
  assert.match(readFileSync(report.events,'utf8'),/cleanup_failed/);
});

test('server-session replacement and trace rollback fail before another prompt', async t => {
  for (const mode of ['session','trace']) {
    const dir = mkdtempSync(join(tmpdir(),'pip-restart-')); t.after(() => rmSync(dir,{recursive:true,force:true}));
    let reads=0, traces=0, chats=0, stops=0;
    const deck = {
      overview:async()=>({server_session:mode==='session' && ++reads>2?'new':'old',status:{connected:true,busy:false},state:{body:'pip'},chat:[]}),
      get:async()=>({entries:mode==='trace' && ++traces>1?[]:[{seq:3,kind:'baseline'}]}),
      post:async(path)=>{if(path==='/api/chat')chats++;else stops++;return {accepted:true,paused:true};}
    };
    const report = await run({episode:'dance',output:dir,timeoutMs:1000},{ownedFixture:true,deck,player:{}});
    assert.equal(report.status,'failed'); assert.equal(chats,0);
    assert.equal(stops,0);
    assert.match(readFileSync(report.events,'utf8'),mode==='session'?/binding lost/:/sequence rollback/);
  }
});

test('Factory accepts corroborated native tickets and fresh adapter execution only', async () => {
  const op='mc.new_skill', e={id:'factory',perturb:'factory'};
  const old={id:'old',title:'old',target:'pip'}, ticket={id:'native-1',title:'new skill',target:'pip'};
  let installed=0, said=0, verified=0, executed=true;
  const c=ctx({config:{factory:{request:'please add a skill',op,execution:'use it',
    verifyTicket:async({ticket:t,op:o})=>{verified++;return t.id===ticket.id && o===op;},
    install:async()=>{installed++;return {status:'applied',patch_id:'p',install_id:'i'};}, verifyInstalled:async()=>true}},
    deck:{overview:async()=>({native:{factory:{tasks:[old]}}}),get:async()=>({entries:said<2?[]:[{id:'execution',kind:'action',op,phase:'result',source:'adapter',status:executed?'done':'refused'}]})},
    observe:async()=>({native:{factory:{tasks:[old,ticket]}},chat:[]}),say:async()=>{said++;},settle:async()=>({overview:{},replies:[]})});
  await perturb(e,c,new Set()); assert.equal(installed,1); assert.equal(verified,1);
  said=0; executed=false;
  await assert.rejects(perturb(e,c,new Set()),/No post-install adapter execution/);
  said=0; c.config.factory.verifyTicket=async()=>false;
  await assert.rejects(perturb(e,c,new Set()),/predicate/);
  assert.equal(installed,2);
});

async function fixturePlayer(t) {
  const commands = [], events = [];
  t.mock.method(Rcon, 'connect', async () => ({
    run: async command => { commands.push(command); return 'Players online: Owner'; }, close() {} }));
  const player = await openPlayer({ config: { playerName: 'Owner', rconPort: 25575 },
    signal: new AbortController().signal, watch: true, add: (...args) => events.push(args), env: {} });
  t.after(() => player.close());
  commands.length = 0;
  return { player, commands, events };
}

test('upward movement tolerates gravity and measures helper against observed owner', async t => {
  const { player, commands, events } = await fixturePlayer(t);
  const start = { x: 0, y: 64, z: 0 }, landed = { x: -8, y: 64, z: 0 };
  let reads = 0;
  await player.move({ x: -8, y: 3, z: 0 }, ctx({ timeoutMs: 0, observe: async () => ({ state: { data: {
    owner: { pos: ++reads === 1 ? start : landed }, pos: { x: -8, y: 61, z: 0 } } } }) }));
  assert.deepEqual(commands, ['tp Owner -8 67 0']);
  assert.equal(reads, 3);
  assert.equal(events[0][0], 'owner_moved');
  // A helper near the requested airborne target but >4 blocks from the actual
  // owner must not pass, even though the upward owner convergence passed.
  reads = 0;
  await assert.rejects(player.move({ x: -8, y: 3, z: 0 }, ctx({ timeoutMs: 0, observe: async () => ({ state: { data: {
    owner: { pos: ++reads === 1 ? start : landed }, pos: { x: -8, y: 69, z: 0 } } } }) })), /predicate/);
});

test('level and downward movement retain 3D owner convergence', async t => {
  const { player } = await fixturePlayer(t);
  for (const y of [0, -3]) {
    let reads = 0;
    await assert.rejects(player.move({ x: 8, y, z: 0 }, ctx({ timeoutMs: 0, observe: async () => ({ state: { data: {
      owner: { pos: ++reads === 1 ? { x: 0, y: 64, z: 0 } : { x: 8, y: 69, z: 0 } } } } }) })), /timed out/);
    assert.equal(reads, 2);
    reads = 0;
    await player.move({ x: 8, y, z: 0 }, ctx({ timeoutMs: 0, observe: async () => ({ state: { data: {
      owner: { pos: ++reads === 1 ? { x: 0, y: 64, z: 0 } : { x: 8, y: 64+y, z: 0 } },
      pos: { x: 8, y: 64+y, z: 0 } } } }) }));
  }
});

test('gaze uses snapshot position, preserves direct position priority and aims at the top of lower blocks', async t => {
  const { player, commands } = await fixturePlayer(t);
  const pos = { x: 0, y: 64, z: 0 };
  for (const owner of [
    { snapshot: { pos: { x: -4, y: 65, z: 0 }, looking_at: pos } },
    { pos: { x: -4, y: 64, z: 0 }, snapshot: { pos: { x: -4, y: 65, z: 0 }, looking_at: pos } },
  ]) await player.gaze(pos, ctx({ observe: async () => ({ state: { data: { owner } } }) }));
  assert.deepEqual(commands, [
    'execute as Owner at Owner anchored eyes run tp @s ~ ~ ~ facing 0.5 64.99 0.5',
    'execute as Owner at Owner anchored eyes run tp @s ~ ~ ~ facing 0.5 64.5 0.5',
  ]);
});

test('gaze repositions too-near and too-far owners before facing; boundaries do not teleport', async t => {
  const { player, commands } = await fixturePlayer(t);
  const pos = { x: 0, y: 64, z: 0 };
  for (const x of [0, 1.9, 10.1, 30, 2, 10]) {
    commands.length = 0;
    let reads = 0;
    await player.gaze(pos, ctx({ timeoutMs: 0, observe: async () => ({ state: { data: { owner: { snapshot: {
      pos: { x: ++reads === 1 ? x : -4, y: 65, z: 0 }, looking_at: pos } } } } }) }));
    const reposition = x < 2 || x > 10;
    assert.deepEqual(commands, [...(reposition ? ['tp Owner -4 65 0'] : []),
      'execute as Owner at Owner anchored eyes run tp @s ~ ~ ~ facing 0.5 64.99 0.5']);
  }
  await assert.rejects(player.gaze(pos, ctx({ observe: async () => ({}) })), /Owner position unavailable/);
});

test('gaze config accepts a point, per-episode map/default or function and rejects missing/invalid pads', () => {
  const episodes = selectEpisodes({ level: 'L1' }), a = { x: 0, y: 64, z: 0 }, b = { x: 30, y: 64, z: 0 };
  for (const gaze of [a, { 'park-bench': a, default: b }, e => e.id === 'park-bench' ? a : b]) {
    const config = { ownedFixture: true, gaze };
    validateConfig(config, episodes);
    assert.deepEqual(gazeFor(config, episodes[0]), a);
    assert.deepEqual(gazeFor(config, episodes[1]), gaze === a ? a : b);
  }
  for (const gaze of [{ 'park-bench': a }, () => undefined, { default: { x: 0.5, y: 64, z: 0 } }])
    assert.throws(() => validateConfig({ ownedFixture: true, gaze }, episodes), /integer gaze block/);
});

test('sequential L1 episodes receive their own resolved gaze pads before prompts', async t => {
  const episodes = selectEpisodes({ level: 'L1' });
  for (const mode of ['map', 'function']) {
    const dir = mkdtempSync(join(tmpdir(), 'pip-pads-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
    const pads = Object.fromEntries(episodes.map((e, i) => [e.id, { x: i*30, y: 64, z: 0 }]));
    const calls = [], o = { server_session: 's', status: { connected: true, busy: false }, state: { body: 'pip' }, chat: [] };
    const deck = { overview: async () => structuredClone(o), get: async () => ({ entries: o.chat.map((m,i)=>({seq:i+1,kind:'action',phase:'dispatch-attempt',id:'a'+i,op:'mc.place'})) }), post: async (path, value) => {
      if (path === '/api/chat') { calls.push(['say', value.text]); o.chat.push({ id: `reply-${o.chat.length}`, role: 'cogent' }); }
      if (path === '/api/command') return {ok:true,result:{guest:{committed:{journal:{status:'committed'}}},stop:{result:{status:'done',code:'stopped'}}}};
      return { accepted: true, paused: true };
    } };
    const report = await run({ level: 'L1', output: dir, timeoutMs: 1000 }, { ownedFixture: true, deck,
      gaze: mode === 'map' ? pads : e => pads[e.id], player: { gaze: async p => calls.push(['gaze', p]) } });
    assert.equal(report.status, 'completed');
    assert.deepEqual(calls, episodes.flatMap(e => [['gaze', pads[e.id]], ['say', e.text]]));
  }
});

test('CLI executes through both file and directory symlinks', t => {
  const dir = mkdtempSync(join(tmpdir(), 'pip-symlink-')); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'run.mjs'), directory = join(dir, 'curriculum');
  symlinkSync(cli.pathname, file);
  symlinkSync(new URL('../', import.meta.url).pathname, directory, 'dir');
  for (const entry of [file, join(directory, 'run.mjs')]) {
    const output = execFileSync(process.execPath, [entry, '--dry-run', '--level', 'L1'], { encoding: 'utf8' });
    assert.deepEqual(JSON.parse(output).episodes.map(e => e.id), ['park-bench', 'stone-fountain', 'christmas-tree']);
  }
});
test('suites preserve standard L0-L5 and expose the full catalog across L0-L7', () => {
  const standard = selectEpisodes(), full = selectEpisodes({suite:'full-10x'});
  assert.deepEqual(standard, selectEpisodes({suite:'standard'}));
  assert.equal(standard.length, 30);
  assert.ok(standard.every(e => Number(e.level.slice(1)) <= 5));
  assert.deepEqual(new Set(full.map(e => e.level)), new Set(LEVELS.map(l => l.id)));
  assert.equal(new Set(full.filter(e => e.catalogId).map(e => e.catalogId)).size, 51);
  assert.ok(selectEpisodes({suite:'quick'}).length < standard.length);
  assert.deepEqual(selectEpisodes({suite:'quick',level:'L6'}), selectEpisodes({level:'L6'}));
  assert.equal(selectEpisodes({episode:'unicorn-sculpture'})[0].level, 'L7');
  for (const suite of ['', 'full', 'STANDARD']) assert.throws(() => selectEpisodes({suite}));
  for (const suite of ['quick','standard','full-10x']) {
    const p = JSON.parse(execFileSync(process.execPath, [cli.pathname,'--dry-run','--suite',suite], {encoding:'utf8'}));
    assert.equal(p.suite,suite); assert.deepEqual(p.episodes,selectEpisodes({suite}));
  }
  assert.equal(options(['--level','L7']).level,'L7');
  assert.throws(() => options(['--suite','bad']));
});

test('L6 requires two helpers, ground/elevated parcels and independent unified verification', async () => {
  const episodes = selectEpisodes({level:'L6'}), e=episodes[0];
  const config = {ownedFixture:true,gaze:{x:0,y:64,z:0}};
  assert.throws(() => validateConfig(config,episodes),/verifyCoordination/);
  const proof = {runId:'run-1',episode:e.id,parallel:true,unifiedComplete:true,timedOut:false,parcels:[
    {id:'ground-1',helper:'Dot',kind:'ground',status:'done',receipt:'adapter-1'},
    {id:'upper-1',helper:'Pip',kind:'elevated',status:'done',receipt:'adapter-2'}]};
  let value = proof;
  config.verifyCoordination=async()=>value;
  validateConfig(config,episodes);
  for(const episode of episodes) {
    assert.equal(episode.requires,'Dot');
    assert.match(episode.text,/Dot/);assert.match(episode.text,/Pip/);
    assert.match(episode.text,/parallel/);assert.match(episode.text,/timeout/);
  }
  assert.equal((await verifyCoordination(e,ctx({config,runId:'run-1'}))).status,'passed');
  for(const change of [{runId:'old-run'},{episode:'stale'},{parallel:false},{unifiedComplete:false},{timedOut:true},
      {parcels:proof.parcels.slice(0,1)}, {parcels:proof.parcels.map(p=>({...p,helper:'Pip'}))},
      {parcels:proof.parcels.map(p=>({...p,receipt:null}))},
      {parcels:proof.parcels.map(p=>({...p,status:'timed_out'}))}]) {
    value={...proof,...change}; await assert.rejects(verifyCoordination(e,ctx({config,runId:'run-1'})),/Multi-helper|Missing/);
  }
});