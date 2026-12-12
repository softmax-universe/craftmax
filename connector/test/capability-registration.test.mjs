import test from 'node:test';
import assert from 'node:assert/strict';
import Ajv from '../../driver/node_modules/ajv/dist/2020.js';
import { registration, registrationDigest } from '../capability-catalog.mjs';
import { actionSchema, opNames, schemas } from '../../driver/src/schema.mjs';

const connector = (ops = opNames()) => ({ routes: new Map([['fixture', { capabilities: { ops } }]]) });
const sensor = (reg, name) => reg.sensors.find(s => s.name === name);
const actuator = (reg, name) => reg.actuators.find(a => a.name === name);
const contains = (text, fragments) => {
  for (const fragment of fragments) assert.ok(text.includes(fragment), `missing registration instruction: ${fragment}`);
};

test('blocker explanations are grounded in active tasks and receipts, not guessed settings', () => {
  const reg = registration(connector());
  for (const text of [reg.guide, sensor(reg, 'mc_state').description,
    actuator(reg, 'mc_follow').description, actuator(reg, 'mc_reply').description]) {
    contains(text, ['data.task', 'activity.operation', 'offer to cancel',
      'away_work only governs work while the owner is offline',
      'Never invent a setting', 'unknown', 'terminal mc_stop receipt']);
  }
  const fields = sensor(reg, 'mc_state').value.properties.bodies.items.properties;
  assert.equal(fields.activity.properties.operation.type, 'string');
  assert.ok(fields.activity.description.includes('not a terminal receipt'));
});

test('hello alone teaches generic consumers grounding, sensor access and receipt custody', () => {
  const reg = registration(connector());
  contains(reg.guide, ['Never guess body or player IDs', 'mc_state / body_appeared',
    'mc_bodies only if advertised', 'owner.player', 'not display names or account UUIDs',
    'Ask for clarification', 'subscribe-only unless this hello explicitly advertises pull',
    'cached state, not a fresh world query', '{body, deadline_s, args: {what: "inventory"}}',
    'mc_query is a pull sensor, not an actuator', 'no default deadline',
    'selected body must advertise the operation', 'source: "adapter"', 'result.status/code',
    'source: "local" or "protocol" is not world success', 'without replaying actions']);
  contains(sensor(reg, 'mc_state').description, ['Subscribe to mc_state', 'unless this hello explicitly advertises pull', 'authoritative owner player ID']);
  contains(sensor(reg, 'body_appeared').description, ['owner.player', 'Never guess', 'ambiguous']);
  contains(sensor(reg, 'mc_bodies').description, ['Pull {}', 'owner.player (p_...)', 'capabilities']);
  assert.equal(sensor(reg, 'mc_state').subscribe.reports, 'state');
  assert.ok(sensor(reg, 'mc_state').pull, 'preserve explicitly advertised cached pull compatibility');
  assert.equal(sensor(reg, 'body_appeared').pull, undefined);
  assert.equal(sensor(reg, 'mc_query').subscribe, undefined);
  assert.equal(actuator(reg, 'mc_query'), undefined);
  assert.deepEqual(actuator(reg, 'mc_preview').args.anyOf[0].properties.args.properties.op.enum,
    ['show','begin','append','commit','status'], 'model may draft/read; cleanup and lease operations stay trusted host only');
  contains(sensor(reg, 'mc_query').description, ['{body, deadline_s, args: {what: "inventory"}}']);
  for (const item of reg.actuators.filter(a=>a.name!=='mc_clear')) {
    if(item.name==='mc_grounding') {
      assert.deepEqual(item.args.required,['body','command_id','selection']);
      assert.equal(item.args.additionalProperties,false);
      assert.equal(item.args.properties.text,undefined);continue;
    }
    contains(item.description, ['discovered live body', 'advertises this operation', 'never guess IDs']);
    for (const branch of item.args.anyOf ?? [item.args]) {
      assert.equal(branch.properties.preview_lease, undefined, 'native lease metadata is trusted-host only');
      contains(branch.properties.body.description, ['h_...', 'Never guess', 'ambiguous']);
      contains(branch.properties.deadline_s.description, ['maximum 60', 'advertised limits']);
    }
  }
});

test('box composites teach part plans for figures and honest partial-build reports', () => {
  const reg = registration(connector());
  for (const name of ['mc_fill_area', 'mc_blueprint', 'mc_clear_area']) {
    for (const text of [reg.guide, actuator(reg, name).description]) contains(text, [
      'one axis-aligned box of at most 96 cells', 'no shape or likeness primitive', 'part plan',
      'longer than it is tall', 'four one-block legs', 'head box at one end',
      'receipt is not done', 'skipped cells', 'never describe the result as the requested figure']);
  }
  assert.ok(!actuator(reg, 'mc_goto').description.includes('part plan'), 'build guidance stays on box composites');
});

test('structure clearing teaches observed and fixed protected floor in app-owned hello', () => {
  const reg=registration(connector());
  for(const text of [reg.guide,actuator(reg,'mc_clear_area').description,sensor(reg,'mc_query').description])
    contains(text,['what: "ground"','ground.pos.y','surface+1','floor_y','never lower it',
      'null means unknown','ask in plain visual/spatial terms','roof','Do not substitute mc_collect']);
  const ajv=new Ajv({strict:false});
  const clear=ajv.compile(actuator(reg,'mc_clear_area').args);
  assert.ok(clear({body:'h_1',x:1,y:77,z:1,x2:3,y2:79,z2:3,floor_y:76}));
  assert.ok(!clear({body:'h_1',x:1,y:77,z:1,x2:3,y2:79,z2:3,floor_y:76.5}));
});

test('follow and reply descriptions teach start versus completion and actual shown text', () => {
  const reg = registration(connector());
  const follow = actuator(reg, 'mc_follow'), reply = actuator(reg, 'mc_reply');
  for (const text of [reg.guide, follow.description]) contains(text, [
    '{entity?, player?, dist, seconds}', 'not duration_s', 'deadline_s >= seconds', 'maximum 60',
    'source: "observation", status: "started"', 'not completion',
    'wait_for: "completed"', 'terminal Connector outcome', 'mc_stop with args: {}', 'omit both', 'never invent IDs', 'at most one observed entity or player ID', '[AI] Dot', 'arrival tolerance, not a travel-distance cap']);
  for (const text of [reg.guide, reply.description]) contains(text, [
    '{text}', 'Minecraft chat', 'distinct from AIDE conversation send_message',
    'do not duplicate', 'OwnerTextGate and moderation', 'suppress, drop or rewrite',
    'result.evidence.shown', 'result.evidence.moderation', 'passed or rewritten',
    'uncertain actions or chat must not be replayed']);
  contains(actuator(reg, 'mc_stop').description, ['args: {}', 'terminal receipt']);
  for (const branch of follow.args.anyOf) {
    const fields = branch.properties.args?.properties ?? branch.properties;
    contains(fields.player.description, ['observed p_...', 'never a name or guessed ID']);
    contains(fields.entity.description, ['observed e_...', '[AI] Dot', 'Do not combine with player']);
    contains(fields.seconds.description, ['1..60', 'not duration_s', 'deadline_s >= seconds']);
    contains(fields.dist.description, ['2..8']);
    contains(branch.properties.wait_for.description, ['not completion', 'terminal outcome', 'Neither permits replay']);
  }
  for (const branch of reply.args.anyOf) {
    const fields = branch.properties.args?.properties ?? branch.properties;
    contains(fields.text.description, ['owner-only Minecraft chat', 'suppress or rewrite', 'evidence.shown']);
  }
});

test('descriptive schemas retain strict nested/flat validation and query envelope requirements', () => {
  const reg = registration(connector()), ajv = new Ajv({ strict: false });
  const body = 'h_00000001', player = 'p_00000001';
  const follow = ajv.compile(actuator(reg, 'mc_follow').args);
  for (const args of [{ player, dist: 3, seconds: 60 }, { player, dist: 2, seconds: 1 }, { dist: 3, seconds: 1 }]) {
    assert.equal(follow({ body, deadline_s: 60, args }), true);
    assert.equal(follow({ body, deadline_s: 60, ...args, wait_for: 'started' }), true);
  }
  for (const args of [
    { body, player, dist: 3, duration_s: 10 }, { body, player, dist: 1, seconds: 10 },
    { body, player, dist: 3, seconds: 61 }, { body, player, dist: 3, seconds: 10, deadline_s: 61 },
    { body, player, dist: 3, seconds: 10, wait_for: 'accepted' },
    { body, args: { player, dist: 3, seconds: 10 }, seconds: 10 },
  ]) assert.equal(follow(args), false, JSON.stringify(args));
  const query = ajv.compile(sensor(reg, 'mc_query').pull.args);
  const full = { body, deadline_s: 10, args: { what: 'inventory' } };
  assert.equal(query(full), true);
  for (const args of [{ body, args: full.args }, { body, deadline_s: 10, what: 'inventory' },
    { ...full, args: { what: 'xray' } }]) assert.equal(query(args), false);
  const reply = ajv.compile(actuator(reg, 'mc_reply').args);
  assert.equal(reply({ body, text: 'Hello' }), true);
  assert.equal(reply({ body, args: { text: 'Hello' } }), true);
  assert.equal(reply({ body, text: '' }), false);
  assert.equal(reply({ body, text: 'Hello', player }), false);
});

test('preview advertised flat and nested forms validate every authoring branch, not custody',()=>{
 const body='h_00000001',p={x:0,y:78,z:0},source={x:-6,y:78,z:7},upload='12345678-1234-1234-1234-123456789012';
 const validate=new Ajv({strict:false}).compile(actuator(registration(connector()),'mc_preview').args);
 for(const args of [{op:'show',source,revision:'v1',placements:[{...p,block:'minecraft:stone'}]},
  {op:'begin',source,revision:'v1',count:1},{op:'append',upload,offset:0,placements:[{...p,block:'minecraft:stone'}]},
  {op:'commit',upload},{op:'status',cursor:0}]) {
  assert.equal(validate({body,deadline_s:10,...args}),true,JSON.stringify(validate.errors));
  assert.equal(validate({body,deadline_s:10,args}),true,JSON.stringify(validate.errors));
  assert.equal(validate({body,...args,unexpected:true}),false);
 }
 for(const op of ['consume','check','cancel'])assert.equal(validate({body,op}),false);
 assert.equal(validate({body,op:'append',upload,offset:0,placements:[]}),false);
});

test('registration is deterministic, isolated from caller mutation and free of internal runtime names', () => {
  const before = JSON.stringify([...schemas]);
  const first = registration(connector());
  const reordered = { routes: new Map([
    ['other', { capabilities: { ops: ['mc.stop', 'mc.follow'] } }],
    ['fixture', { capabilities: { ops: [...opNames()].reverse() } }],
  ]) };
  assert.deepEqual(registration(reordered), first);
  assert.equal(registrationDigest(registration(reordered)), registrationDigest(first));
  const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).reverse().map(([k, val]) => [k, sorted(val)])) : v;
  assert.equal(registrationDigest(sorted(first)), registrationDigest(first));
  first.guide = 'mutated'; actuator(first, 'mc_follow').args.anyOf[0].properties.args.properties.seconds.maximum = 999;
  assert.deepEqual(registration(connector()), registration(reordered));
  assert.equal(JSON.stringify([...schemas]), before, 'descriptions never mutate the shared wire schemas');
  assert.equal(actionSchema('mc.follow').properties.args.properties.seconds.maximum, 60);
  const encoded = JSON.stringify(registration(connector()));
  assert.doesNotMatch(encoded, /aide-harness|coglet|coworld|softmax|speaker\/workspace|registration\.changed/i);
  assert.doesNotMatch(encoded, /"\$ref"/);
  const offline = registration({ routes: new Map() });
  assert.deepEqual(offline.actuators, []);
  assert.doesNotMatch(offline.guide,/mc_clear ONCE/);
  assert.match(registration(connector()).guide,/mc_clear ONCE/);
  assert.ok(sensor(offline, 'mc_query').pull);
});
