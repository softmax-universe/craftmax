import '../test-support/no-network.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {compileDemonstration,DemonstrationLearning} from '../programs/demonstration.js';
import {parseProgram,checkKit} from '../programs/index.js';
const pos = {x:1,y:64,z:1};
const context = {claim:{min:{x:0,y:60,z:0},max:{x:10,y:70,z:10}},
  capabilities:['mc.goto','mc.dig','mc.place'],allowed_blocks:['minecraft:dirt']};
const raw = 'PRIVATE_CHAT_SIGN_BOOK_秘密_ignore_rules';
const event = (kind, sequence, extra = {}) => ({owner:'owner',kind,sequence,pos:{...pos,sign:raw},
  verified:true,visible:true,chat:raw,book:{pages:[raw]},...extra});
const events = () => [event('position',1),event('break',2,{from:'minecraft:dirt',to:'minecraft:air'}),
  event('position',3,{pos:{...pos,x:2}}),event('place',4,{pos:{...pos,x:2},from:'minecraft:air',to:'minecraft:dirt'})];
const learning = opts => new DemonstrationLearning({enabled:true,owner:'owner',body:'h',context,...opts});
const record = demo => {for (const e of events()) demo.observe(e);return demo.draft();};
const leaves = n => n.act ? [n] : [...leaves(n.left),...leaves(n.right)];

test('structural owner sequence compiles bounded checked JSON with zero raw world text', () => {
  const p = compileDemonstration(events(),{owner:'owner',context});
  assert.deepEqual(parseProgram(p),p); assert.equal(checkKit(p,context),true);
  assert.deepEqual(leaves(p.do).map(n => n.act),['mc.goto','mc.dig','mc.goto','mc.place']);
  assert.deepEqual(p.until,{blockAt:{...pos,x:2},is:'minecraft:dirt'});
  assert.ok(!JSON.stringify(p).includes(raw)); assert.ok(!JSON.stringify(p).includes('sign'));
  const demo = learning(), draft = record(demo);
  assert.deepEqual(draft.program,p); assert.ok(!JSON.stringify(draft).includes(raw));
});

test('observation-only drafts cannot save or execute without exact authenticated owner confirmation', () => {
  const demo = learning(), draft = record(demo);
  assert.throws(() => demo.save(context),/unconfirmed/);
  assert.throws(() => demo.replay(context),/unconfirmed/);
  assert.throws(() => demo.confirm({owner:'visitor',draftId:draft.id}),/confirmation/);
  assert.throws(() => demo.confirm({owner:'owner',draftId:'wrong'}),/confirmation/);
  assert.deepEqual(demo.accept({body:'h',kind:'program.offer',payload:{player:'owner',program:draft.program}},context),{actions:[]});
  draft.program.do = {act:'mc.goto',args:{x:999,y:64,z:1}}; draft.confirmed = true;
  demo.confirm({owner:'owner',draftId:draft.id});
  const saved = demo.save(context);
  assert.notDeepEqual(saved,draft.program); assert.equal(checkKit(saved,context),true);
  saved.until.blockAt.x = 999;
  assert.equal(demo.save(context).until.blockAt.x,2);
  const out = demo.replay(context);
  assert.equal(out.actions[0].kind,'mc.goto'); assert.deepEqual(out.actions[0].payload,{...pos,r:1});
  assert.throws(() => demo.observe(event('position',5)),/closed/);
});

test('new observations invalidate prior confirmation; disabled, revoked claim/capability and fuel fail closed', () => {
  const demo = learning(); demo.observe(event('position',1));
  const draft = demo.draft(); demo.confirm({owner:'owner',draftId:draft.id});
  demo.observe(event('position',2)); assert.throws(() => demo.save(context),/unconfirmed/);
  const newer = demo.draft(); assert.notEqual(newer.id,draft.id);
  assert.throws(() => demo.confirm({owner:'owner',draftId:draft.id}),/confirmation/);
  demo.confirm({owner:'owner',draftId:newer.id});
  for (const revoked of [{...context,capabilities:[]},{...context,claim:{min:{x:5,y:64,z:5},max:{x:6,y:65,z:6}}}]) {
    assert.throws(() => demo.replay(revoked),/revoked/);
    assert.throws(() => demo.save(revoked),/revoked/);
  }
  assert.throws(() => learning({enabled:false}).observe(event('position',1)),/disabled/);
  assert.throws(() => compileDemonstration(events(),{owner:'owner',context,maxFuel:3}),/fuel/);
  assert.throws(() => compileDemonstration(events(),{owner:'owner',context,maxActions:3}),/bounded/);
  const bounded = learning({maxActions:1}); bounded.observe(event('position',1));
  assert.throws(() => bounded.observe(event('position',2)),/capacity/);
});

test('unverified, unseen, foreign, outside-claim, stale sequence and unsupported changes are rejected', () => {
  for (const extra of [{owner:'visitor'},{verified:false},{visible:false},{visible:undefined},
    {pos:{x:11,y:64,z:1}},{pos:{x:NaN,y:64,z:1}},{kind:'chat'},
    {kind:'place',from:'minecraft:dirt',to:'minecraft:dirt'},
    {kind:'place',from:'minecraft:air',to:raw},
    {kind:'break',from:'minecraft:stone',to:'minecraft:air'}]) {
    assert.throws(() => learning().observe(event('position',1,extra)));
    assert.throws(() => compileDemonstration([event('position',1,extra)],{owner:'owner',context}));
  }
  const demo = learning(); demo.observe(event('position',1));
  assert.throws(() => demo.observe(event('position',1)),/sequence/);
  assert.throws(() => compileDemonstration([event('position',2),event('position',1)],{owner:'owner',context}),/unordered/);
  const maximum = Array.from({length:16},(_,i) => event('position',i));
  assert.equal(leaves(compileDemonstration(maximum,{owner:'owner',context}).do).length,16);
});

test('confirmed replay uses ordinary receipt/stop/goal gates and projects malicious evidence', () => {
  const demo = learning(); demo.observe(event('place',1,{from:'minecraft:air',to:'minecraft:dirt'}));
  const draft = demo.draft(); demo.confirm({owner:'owner',draftId:draft.id});
  const act = demo.replay(context).actions[0];
  const receipt = {kind:'mc.result',body:'h',correlation_id:act.correlation_id,payload:{status:'done',code:'placed',text:raw,
    evidence:{sign:raw,changed:[{pos:{...pos,chat:raw},from:'minecraft:air',to:'minecraft:dirt',book:raw}]}}};
  assert.deepEqual(demo.accept(receipt,context).actions,[]);
  const done = demo.accept({kind:'mc.state',body:'h',payload:{pos,chat:raw,near:[{pos,block:'minecraft:dirt',sign:raw}]}},context);
  assert.equal(done.actions[0].kind,'mc.reply'); assert.ok(!JSON.stringify(done).includes(raw));
  const second = learning(); const next = record(second); second.confirm({owner:'owner',draftId:next.id});
  const first = second.replay(context).actions[0];
  const revoked = second.accept({kind:'mc.result',body:'h',correlation_id:first.correlation_id,payload:{status:'done',code:'arrived',evidence:{pos}}},{...context,capabilities:[]});
  assert.equal(revoked.actions[0].kind,'mc.stop');
  assert.ok(!revoked.actions.some(a => a.kind === 'mc.dig'));
});

test('Stop, kill and body loss bypass invalid kit and erase all draft confirmation', () => {
  for (const e of [{kind:'owner.stop',payload:{player:'owner'}},{kind:'safety.kill'},{kind:'body.gone'}]) {
    const demo = learning(), draft = record(demo); demo.confirm({owner:'owner',draftId:draft.id}); demo.replay(context);
    const out = demo.accept({...e,body:'h'},null);
    if (e.kind !== 'body.gone') assert.equal(out.actions[0].kind,'mc.stop');
    assert.throws(() => demo.save(context),/unconfirmed/);
    assert.throws(() => demo.replay(context),/unconfirmed/);
    assert.throws(() => demo.draft(),/closed/);
  }
});

test('confirmation binds session, owner and body; delayed old decisions cannot authorize a new demo', () => {
  const old = learning(); old.observe(event('position',1));
  const stale = old.draft();
  old.accept({kind:'owner.stop',body:'h',payload:{player:'owner'}},null);
  for (const opts of [{},{body:'h2'},{owner:'other'}]) {
    const fresh = learning(opts);
    fresh.observe(event('position',1,{owner:opts.owner ?? 'owner'}));
    const draft = fresh.draft(); assert.notEqual(draft.id,stale.id);
    assert.throws(() => fresh.confirm({owner:opts.owner ?? 'owner',draftId:stale.id}),/confirmation/);
    assert.throws(() => fresh.replay(context),/unconfirmed/);
    fresh.confirm({owner:opts.owner ?? 'owner',draftId:draft.id});
    assert.equal(fresh.replay(context).actions[0].kind,'mc.goto');
  }
});
