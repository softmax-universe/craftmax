import '../test-support/no-network.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {HelperRuntime, OwnerConsolidator, consolidateMemory} from '../memory/index.js';
import {initialMemory} from '../core/index.js';
import {projectReflections, reflectFailure} from '../memory/reflections.js';
const pos = {x:1,y:64,z:2};
const row = (scope, occurrences = 2) => ({pos,code:'no_path',occurrences,...(scope ? {scope} : {})});
const snapshot = () => ({core:initialMemory('h'),outbox:[],notes:[],reflections:[]});
const options = {enabled:true,now:100};

test('consolidation deduplicates within scope only, saturates counters and preserves safety identities', () => {
  const s = snapshot(); s.core.banned = ['safety']; s.core.seenJobs = ['dedupe'];
  s.reflections = [row(),row('owner_private',254),row('plot_shared',4),row('plot_shared',5)];
  s.notes = [{key:'material',value:'minecraft:dirt',scope:'owner_private'},
    {key:'reply-style',value:'brief',scope:'plot_shared',lowValue:true,expiresAt:100},
    {key:'reply-style',value:'normal',scope:'owner_private',lowValue:true,expiresAt:101},
    {key:'reply-style',value:'brief',scope:'owner_private',expiresAt:1}];
  const before = structuredClone(s), result = consolidateMemory(s,options);
  assert.equal(result.worked,8); assert.deepEqual(result.snapshot.core,s.core);
  assert.deepEqual(result.snapshot.reflections.map(r => [r.scope ?? 'owner_private',r.occurrences]),[['owner_private',255],['plot_shared',9]]);
  assert.deepEqual(result.snapshot.notes,[s.notes[0],s.notes[2],s.notes[3]]);
  assert.deepEqual(s,before);
  assert.deepEqual(consolidateMemory(result.snapshot,options).snapshot,result.snapshot);
});

test('reflection projection preserves scopes and private new failures never consume shared hints', () => {
  assert.deepEqual(projectReflections([row('village_public')]),[]);
  const shared = projectReflections([row('plot_shared',5)]);
  const reflected = reflectFailure(shared,{kind:'mc.stuck',correlation_id:'a'},
    {kind:'mc.goto',correlation_id:'a',payload:pos});
  assert.equal(reflected.length,2); assert.equal(reflected[0].scope,'plot_shared');
  assert.equal(reflected[0].occurrences,5); assert.equal(reflected[1].occurrences,1);
});

test('disabled, busy, offline without away mode and partial-budget passes do no work', () => {
  const s = snapshot(); s.reflections = [row(),row()];
  for (const o of [{now:100},{...options,ownerOnline:false},{...options,maxRows:1}]) {
    assert.equal(consolidateMemory(s,o).snapshot,s);
  }
  for (const mutate of [s => s.outbox.push({}),s => s.core.inFlight = {},s => s.core.stop = 'stop',
    s => s.core.model = {},s => s.core.job = {status:'running'},s => s.core.job = {status:'needs-help'},s => s.core.available = false]) {
    const busy = structuredClone(s); mutate(busy);
    assert.equal(consolidateMemory(busy,{...options,ownerOnline:false,awayMode:true}).worked,0);
  }
  assert.equal(consolidateMemory(s,{...options,ownerOnline:false,awayMode:true}).worked,2);
  assert.throws(() => consolidateMemory(s,{...options,now:NaN}),/clock/);
  assert.throws(() => consolidateMemory({...s,notes:Array(129).fill({})},options),/unbounded/);
});

test('one owner budget is shared across helpers, caps scans and cannot refill on a backwards clock', () => {
  const budget = new OwnerConsolidator('owner',{rowsPerDay:4});
  const s = snapshot(); s.reflections = [row(),row()];
  const run = now => budget.run(s,{...options,owner:'owner',now});
  assert.equal(run(86400100).worked,2); assert.equal(run(86400101).worked,2);
  assert.equal(run(100).worked,0); assert.equal(run(86400102).worked,0);
  assert.equal(run(172800100).worked,2);
  assert.throws(() => budget.run(s,{...options,owner:'foreign'}),/owner/);
  assert.equal(budget.run(s,{owner:'owner'}).worked,0);
});

test('runtime commits consolidated scoped hints/expiry through ordinary atomic memory and rejects in-flight drain', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'consolidation-')); t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  const rt = new HelperRuntime(root,'h'), budget = new OwnerConsolidator('owner');
  const s = rt.snapshot(); s.reflections = [row('plot_shared'),row('plot_shared'),row('owner_private')]; rt.store.save(s);
  rt.rememberPreference('reply-style','brief',{scope:'owner_private',expiresAt:50});
  rt.rememberPreference('material','minecraft:dirt',{scope:'plot_shared'});
  const saved = rt.consolidate(budget,{...options,owner:'owner'});
  assert.equal(saved.reflections.length,2); assert.equal(saved.notes.length,1);
  assert.deepEqual(new HelperRuntime(root,'h').snapshot(),saved);
  rt.draining = true;
  assert.throws(() => rt.consolidate(budget,{...options,owner:'owner'}),/in progress/);
  rt.draining = false;
  assert.throws(() => rt.rememberPreference('reply-style','brief',{scope:'village_public'}),/scope/);
});
