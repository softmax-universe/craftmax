import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateParams, validateEvent, validateResult } from '../src/schema.mjs';

const point = { x: 1, y: 64, z: 2 };
const params = (args) => ({ body: 'h_pip', deadline_s: 20, args });
const accepts = (op, args) => assert.equal(validateParams(op, params(args)).ok, true, JSON.stringify(args));
const refuses = (op, args) => assert.equal(validateParams(op, params(args)).ok, false, JSON.stringify(args));

test('give has implicit owner, bounded required count, and positive actual evidence', () => {
  const args={item:'minecraft:dirt',count:64};
  accepts('mc.give',args);
  for(const bad of [{count:0},{count:65},{count:1.5},{count:'1'},{item:'dirt'},
      {recipient:'p_other'},{player:'p_owner'},{x:1}]) refuses('mc.give',{...args,...bad});
  refuses('mc.give',{item:'minecraft:dirt'}); refuses('mc.give',{count:1});
  const done=evidence=>({status:'done',code:'given',note:'',evidence});
  const evidence={item:'minecraft:dirt',given:1};
  assert.equal(validateResult('mc.give',done(evidence)).ok,true);
  assert.equal(validateResult('mc.give',done({...evidence,held:null})).ok,true);
  for(const bad of [{given:0},{given:65},{given:1.5},{item:'dirt'}])
    assert.equal(validateResult('mc.give',done({...evidence,...bad})).ok,false);
  assert.equal(validateResult('mc.give',done({item:'minecraft:dirt'})).ok,false);
  assert.equal(validateResult('mc.give',{...done(evidence),code:'stored'}).ok,false);
});

test('goto accepts complete coordinates or explicit/implicit owner target', () => {
  accepts('mc.goto', point);
  accepts('mc.goto', { player: 'p_owner', r: 2 });
  accepts('mc.goto', {});
  accepts('mc.goto', { r: 2 });
  for (const args of [{ x: 1, y: 64 }, { ...point, player: 'p_owner' },
    { player: 'p_owner', x: 1 }, { player: 'owner' }, { pos: point },
    { ...point, y: 64.5 }, { ...point, r: 0 }, { ...point, r: 9 }]) refuses('mc.goto', args);
});

test('dig uses flat coordinates and optional expectedBlock, rejecting old shapes', () => {
  accepts('mc.dig', point);
  accepts('mc.dig', { ...point, expectedBlock: 'minecraft:dirt' });
  for (const args of [{ pos: point }, { ...point, expect: 'minecraft:dirt' },
    { ...point, expectedBlock: 1 }, { x: 1, z: 2 }]) refuses('mc.dig', args);
});

test('place uses flat coordinates, block and optional named face', () => {
  const args = { ...point, block: 'minecraft:dirt' };
  accepts('mc.place', args);
  for (const face of ['top', 'bottom', 'north', 'south', 'east', 'west', 'side']) accepts('mc.place', { ...args, face });
  for (const face of ['up', 1, null]) refuses('mc.place', { ...args, face });
  refuses('mc.place', point);
  refuses('mc.place', { pos: point, block: 'minecraft:dirt' });
});

test('place accepts bounded state strings and query preserves canonical states beside plain IDs', () => {
  const args = { ...point, block: 'minecraft:oak_stairs' };
  for (const state of ['minecraft:oak_stairs[facing=north,half=top]', '[facing=east]', 'minecraft:oak_stairs'])
    accepts('mc.place', { ...args, state });
  for (const state of [null, 1, {}, '', 'x'.repeat(513)]) refuses('mc.place', { ...args, state });
  const block = { pos: point, block: args.block, state: 'minecraft:oak_stairs[facing=east,half=top]' };
  const result = { status: 'done', code: 'queried', note: '', evidence: { what: 'nearest_blocks', blocks: [block] } };
  assert.equal(validateResult('mc.query', result).ok, true);
  for (const state of [null, 1, {}, '', 'x'.repeat(513)]) {
    const bad = {...block, state};
    assert.equal(validateResult('mc.query', {...result, evidence:{what:'nearest_blocks',blocks:[bad]}}).ok, false);
  }
  assert.equal(validateResult('mc.place', { status: 'rejected', code: 'bad_args', note: '', evidence: {} }).ok, true);
});

test('follow defaults to owner but requires bounded dist and seconds', () => {
  const args = { player: 'p_owner', dist: 3, seconds: 10 };
  accepts('mc.follow', args);
  accepts('mc.follow', { dist: 3, seconds: 10 });
  for (const field of ['dist', 'seconds']) {
    const missing = { ...args }; delete missing[field]; refuses('mc.follow', missing);
  }
  for (const bad of [{ r: 3 }, { ...args, r: 3 }, { ...args, dist: 1 }, { ...args, seconds: 0 },
    { ...args, seconds: 61 }, { ...args, player: 'owner' }]) refuses('mc.follow', bad);
});

for (const [op, code] of [['mc.take', 'taken'], ['mc.store', 'stored'], ['mc.pickup', 'picked_up']]) {
  test(`${op} transfers report positive actual movement with strict held evidence`, () => {
    const evidence = { item: 'minecraft:dirt', count: 1, held: { item: 'minecraft:dirt', count: 64 } };
    const done = (e) => ({ status: 'done', code, note: '', evidence: e });
    assert.equal(validateResult(op, done(evidence)).ok, true);
    assert.equal(validateResult(op, done({ ...evidence, held: null })).ok, true);
    for (const field of Object.keys(evidence)) {
      const missing = { ...evidence }; delete missing[field];
      assert.equal(validateResult(op, done(missing)).ok, false, field);
    }
    for (const bad of [{ count: 0 }, { count: -1 }, { count: 1.5 }, { count: '1' },
      { item: 'dirt' }, { held: { item: 'minecraft:dirt', count: 0 } },
      { held: { item: 'minecraft:dirt', count: 65 } }, { items: [] }, { extra: true }]) {
      assert.equal(validateResult(op, done({ ...evidence, ...bad })).ok, false, JSON.stringify(bad));
    }
    assert.equal(validateResult(op, { ...done(evidence), code: 'placed' }).ok, false);
    assert.equal(validateResult(op, { status: 'rejected', code: 'no_item', note: '', evidence: {} }).ok, true);
  });
}

for (const op of ['mc.take', 'mc.store']) {
  test(`${op} requires flat coordinates, item and a positive requested count`, () => {
    const args = { ...point, item: 'minecraft:dirt', count: 100 };
    accepts(op, args); // Requests may exceed the hand; results report the partial count moved.
    for (const field of Object.keys(args)) {
      const missing = { ...args }; delete missing[field]; refuses(op, missing);
    }
    for (const bad of [{ count: 0 }, { count: -1 }, { count: 0.5 }, { count: '1' },
      { item: 'dirt' }, { x: 0.5 }, { y: 2048 }, { slot: 1 }]) refuses(op, { ...args, ...bad });
    refuses(op, { pos: point, item: 'minecraft:dirt', count: 1 });
  });
}

test('view_container returns only strict bounded slot entries; pickup takes no arguments', () => {
  accepts('mc.view_container', point);
  accepts('mc.pickup', {});
  for (const field of Object.keys(point)) {
    const missing = { ...point }; delete missing[field]; refuses('mc.view_container', missing);
  }
  for (const args of [{ pos: point }, { ...point, item: 'minecraft:dirt' }, { ...point, x: 1.5 }]) refuses('mc.view_container', args);
  for (const args of [point, { item: 'minecraft:dirt' }, { count: 1 }, { radius: 8 }]) refuses('mc.pickup', args);
  const entry = { slot: 0, item: 'minecraft:dirt', count: 64 };
  const done = (items) => ({ status: 'done', code: 'container_viewed', note: '', evidence: { items } });
  for (const items of [[], [entry], [{ ...entry, slot: 53 }]]) {
    assert.equal(validateResult('mc.view_container', done(items)).ok, true);
  }
  for (const bad of [{ slot: -1 }, { slot: 54 }, { slot: 0.5 }, { count: 0 }, { count: 65 },
    { item: 'dirt' }, { player: 'p_other' }]) {
    assert.equal(validateResult('mc.view_container', done([{ ...entry, ...bad }])).ok, false);
  }
  for (const field of Object.keys(entry)) {
    const missing = { ...entry }; delete missing[field];
    assert.equal(validateResult('mc.view_container', done([missing])).ok, false);
  }
  assert.equal(validateResult('mc.view_container', done(Array(55).fill(entry))).ok, false);
  assert.equal(validateResult('mc.view_container', done(null)).ok, false);
  assert.equal(validateResult('mc.view_container', { status: 'rejected', code: 'not_in_claim', note: '', evidence: {} }).ok, true);
});

const answers = {
  nearest_blocks: { blocks: [{ pos: point, block: 'minecraft:dirt' }] },
  inventory: { inventory: [{ item: 'minecraft:dirt', count: 1 }] },
  entities: { entities: [{ kind: 'minecraft:player', pos: point, player: 'p_owner', data_class: 'adult' }] },
  clear_path: { clear: true },
};
const result = (evidence) => ({ status: 'done', code: 'queried', note: '', evidence });
test('query requires a supported question and returns its typed answer, not an event cursor', () => {
  for (const [what, answer] of Object.entries(answers)) {
    accepts('mc.query', { what });
    assert.equal(validateResult('mc.query', result({ what, ...answer })).ok, true);
    assert.equal(validateResult('mc.query', result({ what })).ok, false);
    assert.equal(validateResult('mc.query', result({ what, ...answer, extra: true })).ok, false);
  }
  for (const args of [{}, { radius: 8 }, { what: 'other' }, { what: 'inventory', radius: 8 }]) refuses('mc.query', args);
  for (const evidence of [{ scene_seq: 1 }, { what: 'inventory', blocks: [] },
    { what: 'inventory', inventory: [], entities: [] }, { what: 'clear_path', clear: 'yes' }]) {
    assert.equal(validateResult('mc.query', result(evidence)).ok, false);
  }
});

test('nearest_blocks alone accepts an opt-in for strict property-bearing query rows', () => {
  for (const include_state of [false, true]) accepts('mc.query', {what: 'nearest_blocks', include_state});
  for (const include_state of ['true', 1, null]) refuses('mc.query', {what: 'nearest_blocks', include_state});
  for (const what of ['inventory', 'entities', 'clear_path', 'ground', 'owner', 'structure']) {
    for (const include_state of [false, true]) refuses('mc.query', {what, include_state});
  }
  const row = {pos: point, block: 'minecraft:oak_log'};
  const query = block => validateResult('mc.query', result({what: 'nearest_blocks', blocks: [block]})).ok;
  assert.equal(query(row), true);
  assert.equal(query({...row, state: 'minecraft:oak_log[axis=x]'}), true);
  for (const state of [null, true, '', 'x'.repeat(513)]) assert.equal(query({...row, state}), false);
  assert.equal(query({...row, extra: true}), false);
  assert.equal(query({...row, block: 'minecraft:oak_log[axis=x]'}), false);
});

test('state requires the complete pushed observation with strict nested shapes', () => {
  const data = { pos: point, hp: 20, inventory: [], owner: { online: true, pos: point },
    near: answers.nearest_blocks.blocks, scan: [], entities: answers.entities.entities, task: null };
  const event = (d) => ({ seq: 1, at: 1, body: 'h_pip', data: d });
  assert.equal(validateEvent('mc.state', event(data)).ok, true);
  for (const key of ['near', 'scan']) {
    // State properties belong to the explicit nearest_blocks query, not pushed
    // observations: preserve legacy strict shape and historical prompt identity.
    const block = {pos:point, block:'minecraft:chest'};
    assert.equal(validateEvent('mc.state', event({...data,[key]:[block]})).ok, true);
    for (const state of ['minecraft:chest[facing=east]', null, 1, {}, '', 'x'.repeat(513)])
      assert.equal(validateEvent('mc.state', event({...data,[key]:[{...block,state}]})).ok, false);
    assert.equal(validateEvent('mc.state', event({...data,[key]:[{...block,extra:true}]})).ok, false);
  }
  for (const field of Object.keys(data)) {
    const missing = { ...data }; delete missing[field];
    assert.equal(validateEvent('mc.state', event(missing)).ok, false, field);
  }
  for (const bad of [{ ...data, hp: -1 }, { ...data, held: null }, { ...data, owner: { online: true, extra: true } },
    { ...data, inventory: [{ item: 'minecraft:dirt', count: 0 }] },
    { ...data, near: [{ pos: { ...point, x: 0.5 }, block: 'minecraft:dirt' }] }]) {
    assert.equal(validateEvent('mc.state', event(bad)).ok, false);
  }
});
// Optional survival contracts remain strict even on adapters that do not implement them.
const survival = {
  "craft": {
    "args": {
      "item": "minecraft:oak_planks",
      "count": 1
    },
    "evidence": {
      "item": "minecraft:oak_planks",
      "count": 4
    },
    "code": "crafted"
  },
  "smelt": {
    "args": {
      "item": "minecraft:raw_iron",
      "count": 1
    },
    "evidence": {
      "item": "minecraft:iron_ingot",
      "count": 1
    },
    "code": "smelted"
  },
  "torch": {
    "args": {},
    "evidence": {
      "placed": true,
      "pos": {
        "x": 1,
        "y": 64,
        "z": 2
      }
    },
    "code": "lit"
  },
  "harvest": {
    "args": {
      "crop": "wheat",
      "count": 1
    },
    "evidence": {
      "changed": 1,
      "replanted": 1
    },
    "code": "harvested"
  },
  "till_sow": {
    "args": {
      "x": 1,
      "y": 64,
      "z": 2,
      "seed": "minecraft:wheat_seeds"
    },
    "evidence": {
      "pos": {
        "x": 1,
        "y": 64,
        "z": 2
      },
      "seed": "minecraft:wheat_seeds"
    },
    "code": "sown"
  },
  "explore": {
    "args": {
      "dir": "north",
      "seconds": 10,
      "distance": 16
    },
    "evidence": {
      "pos": {
        "x": 1,
        "y": 64,
        "z": 2
      },
      "found": false
    },
    "code": "explored"
  },
  "attack": {
    "args": {
      "mob": "minecraft:zombie"
    },
    "evidence": {
      "mob": "minecraft:zombie",
      "killed": true
    },
    "code": "attacked"
  },
  "eat": {
    "args": {
      "item": "minecraft:bread"
    },
    "evidence": {
      "item": "minecraft:bread",
      "count": 1
    },
    "code": "eaten"
  },
  "sleep": {
    "args": {},
    "evidence": {
      "slept": true
    },
    "code": "slept"
  }
};
for (const [name, {args, evidence, code}] of Object.entries(survival)) {
  const op = `mc.${name}`;
  test(`${op}: strict arguments, evidence, and ordinary unsupported refusal`, () => {
    accepts(op, args);
    refuses(op, {...args, administrative: true});
    const done = e => ({status:'done',code,note:'',evidence:e});
    assert.equal(validateResult(op,done(evidence)).ok,true);
    assert.equal(validateResult(op,done({...evidence, extra:true})).ok,false);
    for(const key of Object.keys(evidence)) {
      if(name==='torch' && key==='pos') continue; // conditionally required only when placed
      const missing={...evidence};delete missing[key];
      assert.equal(validateResult(op,done(missing)).ok,false, key);
    }
    assert.equal(validateResult(op,{status:'rejected',code:'unsupported',note:'',evidence:{}}).ok,true);
    assert.equal(validateResult(op,{...done(evidence),code:'arrived'}).ok,false);
  });
}
test('survival ranges and aliases fail closed', () => {
  for(const op of ['mc.craft','mc.smelt']) {
    for(const count of [0,65,1.5,'1']) refuses(op,{item:'minecraft:stick',count});
    refuses(op,{item:'stick',count:1});
  }
  refuses('mc.harvest',{crop:'nether_wart',count:1});
  refuses('mc.harvest',{crop:'wheat',count:65});
  refuses('mc.torch',{force:1});
  refuses('mc.explore',{seconds:61});
  refuses('mc.explore',{seconds:1,dir:'down'});
  refuses('mc.explore',{seconds:1,distance:1000000});
  refuses('mc.attack',{mob:'player'});
  refuses('mc.sleep',{x:1});
  accepts('mc.sleep',point);
  assert.equal(validateResult('mc.torch',{status:'done',code:'lit',note:'',evidence:{placed:true}}).ok,false);
  assert.equal(validateResult('mc.torch',{status:'done',code:'lit',note:'',evidence:{placed:false}}).ok,true);
  assert.equal(validateResult('mc.harvest',{status:'done',code:'harvested',note:'',evidence:{changed:0,replanted:0}}).ok,false);
  assert.equal(validateResult('mc.sleep',{status:'done',code:'slept',note:'',evidence:{slept:false}}).ok,false);
});
