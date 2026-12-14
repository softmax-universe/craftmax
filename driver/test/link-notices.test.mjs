import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectLinkNotices} from '../src/link-notices.mjs';

const binding = {player:'owner', server:'server', session:'join-1'};
const snapshot = (cogent = 'ready', version = 1, undelivered = 0, extra = {}) => ({
  binding:{...binding}, gateway:'reachable',
  status:{linked:true, helper:true, cogent, version, undelivered, ...extra},
});
const lines = {
  starting:'[Softmax] Your helper is waking up.',
  paused:'[Softmax] Your helper is paused.',
  gone:'[Softmax] Your helper is no longer available.',
  away:'[Softmax] Your helper is disconnected.',
  ready:'[Softmax] Your helper is back.',
};
const missed = "[Softmax] Your helper didn't take that.";
const states = ['ready','starting','paused','gone','away','connecting'];

test('every initial state is silent, including ready and pre-existing undelivered', () => {
  for (const name of states) {
    const first = projectLinkNotices(null, snapshot(name, 1, 42));
    assert.deepEqual(first.notices, []);
    assert.deepEqual(projectLinkNotices(first.state, snapshot(name, 2, 42)).notices, []);
  }
});

test('all pairwise transitions and repeats use only fixed text; connecting is silent', () => {
  for (const from of states) for (const to of states) {
    const first = projectLinkNotices(null, snapshot(from));
    const next = projectLinkNotices(first.state, snapshot(to, 2));
    assert.deepEqual(next.notices, from !== to && lines[to] ? [lines[to]] : [], `${from} -> ${to}`);
    assert.deepEqual(projectLinkNotices(next.state, snapshot(to, 3)).notices, []);
    assert.deepEqual(projectLinkNotices(next.state, snapshot(to, 2)).notices, []);
  }
});

test('undelivered rises once per accepted snapshot, independently of presence', () => {
  let {state} = projectLinkNotices(null, snapshot());
  let next = projectLinkNotices(state, snapshot('paused', 2, 8));
  assert.deepEqual(next.notices, [lines.paused, missed]);
  assert.deepEqual(projectLinkNotices(next.state, snapshot('paused', 3, 8)).notices, []);
  next = projectLinkNotices(next.state, snapshot('paused', 4, 0));
  assert.deepEqual(next.notices, []); // counter reset is not a delivery success
  assert.deepEqual(projectLinkNotices(next.state, snapshot('paused', 5, 1)).notices, [missed]);
});

test('stale or conflicting status versions cannot rewrite state or counters', () => {
  const {state} = projectLinkNotices(null, snapshot('away', 10, 5));
  for (const version of [0,9,10]) {
    const next = projectLinkNotices(state, snapshot('ready', version, 999));
    assert.strictEqual(next.state, state);
    assert.deepEqual(next.notices, []);
  }
  assert.deepEqual(projectLinkNotices(state, snapshot('ready', 11, 5)).notices, [lines.ready]);
});

test('player, server and session changes reset both notices and version fence', () => {
  const {state} = projectLinkNotices(null, snapshot('away', 100, 9));
  for (const key of Object.keys(binding)) {
    const input = snapshot('ready', 1, 99);
    input.binding[key] = 'new-value';
    const next = projectLinkNotices(state, input);
    assert.deepEqual(next.notices, []);
    assert.equal(next.state.version, 1);
    assert.deepEqual(projectLinkNotices(next.state, {...input, status:{...input.status,version:2}}).notices, []);
  }
});

test('unlink/helper absence clears presence and counter continuity, with no sign-in prompt', () => {
  const {state} = projectLinkNotices(null, snapshot('away', 1, 9));
  for (const extra of [{linked:false},{helper:false},{linked:false,helper:false}]) {
    const off = projectLinkNotices(state, snapshot('paused', 2, 100, extra));
    assert.deepEqual(off.notices, []);
    assert.deepEqual(projectLinkNotices(off.state, snapshot('ready', 3, 101)).notices, []);
  }
});

test('missing/unknown/unreachable gateway is silent and never implies back later', () => {
  const {state} = projectLinkNotices(null, snapshot('away', 10, 3));
  for (const gateway of [undefined,null,'unknown','unreachable',false,'timeout']) {
    const next = projectLinkNotices(state, {...snapshot('paused', 11, 99),gateway});
    assert.deepEqual(next.notices, []);
    assert.equal(next.state.cogent, null);
    assert.equal(next.state.version, 10);
    assert.deepEqual(projectLinkNotices(next.state, snapshot('ready', 11, 100)).notices, []);
    assert.deepEqual(projectLinkNotices(next.state, snapshot('ready', 9, 100)).notices, []);
  }
});

test('malformed snapshots fail silent and break continuity; invalid binding clears custody', () => {
  const {state} = projectLinkNotices(null, snapshot('away'));
  for (const bad of [null,undefined,[],false,'error',{}, {binding:null},
    ...['player','server','session'].flatMap(key => ['',null,3,'x'.repeat(257)].map(value =>
      ({...snapshot(),binding:{...binding,[key]:value}})))]) {
    assert.deepEqual(projectLinkNotices(state,bad), {state:null,notices:[]});
  }
  const statuses = [undefined,null,[],{},
    ...['linked','helper'].flatMap(key => [undefined,null,0,'true'].map(value => ({...snapshot().status,[key]:value}))),
    ...['version','undelivered'].flatMap(key => [undefined,null,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,'2'].map(value => ({...snapshot().status,[key]:value}))),
    ...[undefined,null,'unknown','READY',{},false].map(cogent => ({...snapshot().status,cogent}))];
  for (const status of statuses) {
    const next = projectLinkNotices(state,{...snapshot(),status});
    assert.deepEqual(next.notices, []);
    assert.equal(next.state.cogent,null);
    assert.deepEqual(projectLinkNotices(next.state,snapshot('ready',2,9)).notices,[]);
  }
});

test('projection never retains arbitrary fields or emits secrets, IDs, or error/model text', () => {
  const secret = 'PRIVATE_CANARY_TOKEN';
  const input = snapshot('away',1,0,{error:secret,undelivered_code:secret,model:secret});
  input.binding = {player:`player-${secret}`,server:`server-${secret}`,session:`session-${secret}`,token:secret};
  input.token = secret;
  const before = structuredClone(input);
  const first = projectLinkNotices(null,input);
  const next = projectLinkNotices(first.state,{...input,status:{...input.status,cogent:'ready',version:2,undelivered:9}});
  assert.deepEqual(next.notices,[lines.ready,missed]);
  assert.ok(next.notices.every(line => line.length <= 80 && line.startsWith('[Softmax] ')));
  assert.doesNotMatch(JSON.stringify(next.notices),/CANARY|player-|server-|session-/);
  assert.deepEqual(Object.keys(next.state).sort(),['binding','cogent','undelivered','version']);
  assert.deepEqual(Object.keys(next.state.binding).sort(),['player','server','session']);
  assert.deepEqual(input,before);
  assert.ok(Object.isFrozen(next.state) && Object.isFrozen(next.state.binding));
  assert.equal(first.state.cogent,'away');
});
