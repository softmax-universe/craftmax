import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync,
  statSync, symlinkSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {createCapabilityTicketStore, capabilityTickets} from '../factory-tickets.mjs';
import {factorySnapshot} from '../factory.mjs';

const input = {owner:'owner-1', body:'body-1', op:'mc.smelt'};
const moduleURL = new URL('../factory-tickets.mjs', import.meta.url).href;
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'deck-tickets-'));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  return root;
}
const dir = root => join(root, 'data/factory/capability-tickets');
const path = (root, ticket) => join(dir(root), ticket.id + '.json');

// No Paper, SDK, providers, network, dependency installation or external programs.
test('durable receipt, restart dedupe and owner/body/op isolation', t => {
  const root = fixture(t), store = createCapabilityTicketStore(root);
  const first = store.record({...input, chat:'RAW CHAT PII', args:{secret:'PRIVATE'}, description:'PRIVATE'});
  assert.equal(first.created, true);
  assert.match(first.face_text, /^Factory request saved: mc\.smelt\.$/);
  assert.equal(first.ticket.status, 'requested');
  assert.equal(first.ticket.kind, 'missing_primitive');
  assert.equal(first.ticket.loop, undefined);
  const bytes = readFileSync(path(root, first.ticket), 'utf8');
  assert.deepEqual(JSON.parse(bytes), first.ticket);
  assert.doesNotMatch(bytes, /RAW CHAT|PRIVATE|secret|args/);
  assert.equal(statSync(path(root, first.ticket)).mode & 0o777, 0o600);
  const again = createCapabilityTicketStore(root).record({...input, code:'unsupported'});
  assert.equal(again.created, false);
  assert.deepEqual(again.ticket, first.ticket);
  assert.equal(readFileSync(path(root, first.ticket), 'utf8'), bytes);
  const distinct = [store.record({...input, owner:'owner-2'}),
    store.record({...input, body:'body-2'}), store.record({...input, op:'mc.craft'})];
  assert.equal(new Set([first, ...distinct].map(r => r.ticket.id)).size, 4);
  assert.equal(store.list().length, 4);
  assert.ok(readdirSync(dir(root)).every(f => /^cap-[a-f0-9]{64}\.json$/.test(f)));
});

test('optional escalation sees persisted request only; throw/reject/hang never loses receipt', async t => {
  const root = fixture(t), requests = [];
  const store = createCapabilityTicketStore(root, {escalate(request) {
    requests.push(request);
    assert.equal(readFileSync(join(dir(root), request.id + '.json'), 'utf8').includes(request.id), true);
    assert.deepEqual(Object.keys(request).sort(), ['code','id','kind','op','title']);
    return Promise.reject(new Error('offline'));
  }});
  const receipt = store.record({...input, text:'PRIVATE CHAT', ownerName:'PRIVATE NAME'});
  store.record(input);
  assert.equal(requests.length, 1);
  assert.equal(receipt.created, true);
  assert.doesNotMatch(JSON.stringify(requests), /PRIVATE|owner-1|body-1/);
  const throwing = createCapabilityTicketStore(root, {escalate() { throw Error('offline'); }});
  assert.equal(throwing.record({...input, op:'mc.craft'}).created, true);
  const hanging = createCapabilityTicketStore(root, {escalate:() => new Promise(() => {})});
  assert.equal(hanging.record({...input, op:'mc.enchant'}).created, true);
  await new Promise(resolve => setImmediate(resolve)); // Catch rejection, not unhandled rejection.
  assert.equal(capabilityTickets(root).length, 3);
});

test('persistence and validation failures produce no success receipt or escalation', t => {
  const root = fixture(t), requests = [];
  mkdirSync(join(root, 'data'), {recursive:true});
  writeFileSync(join(root, 'data/factory'), 'not a directory');
  const store = createCapabilityTicketStore(root, {escalate:r => requests.push(r)});
  assert.throws(() => store.record(input), /ENOTDIR|EEXIST/);
  assert.equal(requests.length, 0);
  for (const bad of [{...input, owner:''}, {...input, body:'../bad\nbody'},
    {...input, op:'mc.smelt; echo PRIVATE'}, {...input, code:'PRIVATE CHAT'}]) {
    assert.throws(() => createCapabilityTicketStore(root).record(bad), TypeError);
  }
});

test('invalid, oversized, symlink and temporary files do not surface as tickets', t => {
  const root = fixture(t), store = createCapabilityTicketStore(root);
  const receipt = store.record(input), file = path(root, receipt.ticket);
  writeFileSync(join(dir(root), '.pending.tmp'), '{partial');
  const other = store.record({...input, op:'mc.craft'});
  writeFileSync(path(root, other.ticket), '{partial');
  assert.equal(capabilityTickets(root).length, 1);
  assert.throws(() => store.record({...input, op:'mc.craft'}), SyntaxError);
  const outside = join(root, 'private.json');
  writeFileSync(outside, JSON.stringify(receipt.ticket));
  rmSync(file); symlinkSync(outside, file);
  assert.deepEqual(capabilityTickets(root), []);
  assert.throws(() => store.record(input), /ELOOP/);
  rmSync(file); writeFileSync(file, 'x'.repeat(8193));
  assert.deepEqual(capabilityTickets(root), []);
  assert.throws(() => store.record(input), /Invalid capability ticket file/);
  assert.throws(() => capabilityTickets(root, {limit:201}), RangeError);
  assert.deepEqual(capabilityTickets(root, {limit:0}), []);
});

test('parallel processes atomically publish exactly one complete immutable record', async t => {
  const root = fixture(t);
  const code = `import {createCapabilityTicketStore} from ${JSON.stringify(moduleURL)};
    console.log(JSON.stringify(createCapabilityTicketStore(process.argv[1]).record(${JSON.stringify(input)})));`;
  const child = () => new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', code, root]);
    let out = '', err = '';
    p.stdout.on('data', b => { out += b; }); p.stderr.on('data', b => { err += b; });
    p.once('error', reject);
    p.once('close', status => status === 0 ? resolve(JSON.parse(out)) : reject(Error(err)));
  });
  const receipts = await Promise.all(Array.from({length:4}, child));
  assert.equal(receipts.filter(r => r.created).length, 1);
  assert.equal(new Set(receipts.map(r => JSON.stringify(r.ticket))).size, 1);
  assert.deepEqual(capabilityTickets(root), [receipts[0].ticket]);
  assert.equal(readdirSync(dir(root)).length, 1);
});

test('factory snapshot works without SQLite and never creates orchestrator state', async t => {
  const root = fixture(t);
  assert.deepEqual(await factorySnapshot(root), {tasks:[], goals:[]});
  assert.equal(existsSync(join(root, 'data')), false);
  const {ticket} = createCapabilityTicketStore(root).record(input);
  assert.deepEqual(await factorySnapshot(root), {tasks:[ticket], goals:[]});
  assert.equal(existsSync(join(root, 'data/factory/orchestrator')), false);
});

test('snapshot combines local requests and read-only orchestrator jobs within 200-task bound', async t => {
  const root = fixture(t);
  const {ticket} = createCapabilityTicketStore(root).record(input);
  const externalDir = join(root, 'data/factory/orchestrator'); mkdirSync(externalDir);
  const dbPath = join(externalDir, 'orchestrator.sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec('CREATE TABLE tasks (id TEXT, title TEXT, status TEXT, created_at TEXT); CREATE TABLE goals (id TEXT, status TEXT)');
  const insert = db.prepare('INSERT INTO tasks VALUES (?, ?, ?, ?)');
  db.exec('BEGIN');
  for (let i = 0; i < 205; i++) insert.run(`job-${i}`, 'External job', 'running', '2020-01-01T00:00:00.000Z');
  db.exec("INSERT INTO goals VALUES ('goal-1', 'active'); COMMIT"); db.close();
  const bytes = readFileSync(dbPath), snap = await factorySnapshot(root);
  assert.equal(snap.tasks.length, 200);
  assert.deepEqual(snap.tasks[0], ticket);
  assert.equal(snap.tasks.filter(t => t.status === 'running').length, 199);
  assert.deepEqual(snap.goals.map(g => g.id), ['goal-1']);
  assert.deepEqual(readFileSync(dbPath), bytes);
  assert.equal(readdirSync(externalDir).length, 1);
});
