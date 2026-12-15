import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { EpisodicTimeline } from '../episodic-timeline.mjs';
import { NativeOwner } from '../native-owner.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const owner = 'p_legacy', world = 'legacy-world';
const pip = 'h_pip', dot = 'h_dot';

test('owner upgrade merges scoped legacy histories and preserves their files', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'deck-history-upgrade-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const root = join(directory, 'coworld', hash({ world, owner }));
  const original = new Map();
  function file(path, data, legacy = false) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data);
    if (legacy) original.set(path, data);
  }
  function initialized(body, scope = root) {
    for (const name of ['deployment.json', 'runtime.wal', 'guests/product.wal'])
      file(join(scope, body, name), 'fixture', true);
  }
  function requests(path, ids, status, legacy) {
    file(path, JSON.stringify({
      requests: ids.map(id => ({ id, text: id, status })), skills: ids.map(id => ({ id, status })),
    }), legacy);
  }
  function timeline(key, entries, legacy) {
    let time;
    const history = new EpisodicTimeline({ now: () => time });
    for (const [at, text] of entries) { time = at; history.observeChat('owner', text); }
    file(join(directory, 'episodic-timeline', key + '.json'), JSON.stringify({ version: 1, entries: history.entries }), legacy);
  }

  initialized(pip);
  initialized(dot);
  const otherRoot = join(directory, 'coworld', hash({ world: 'other', owner }));
  initialized('h_other', otherRoot);
  initialized('h_ambiguous', root);
  initialized('h_ambiguous', otherRoot);
  requests(join(root, pip, 'request-memory.json'), ['pip', 'shared'], 'active', true);
  requests(join(root, dot, 'request-memory.json'), ['dot', 'shared'], 'active', true);
  requests(join(root, 'h_partial', 'request-memory.json'), ['partial'], 'active', true);
  requests(join(root, 'owner', 'requests.json'), ['shared', 'current'], 'completed');
  timeline(hash({ owner, body: pip }), [[1, 'pip'], [3, 'duplicate']], true);
  timeline(hash({ owner, body: dot }), [[2, 'dot'], [3, 'duplicate']], true);
  timeline(hash({ owner, body: 'h_other' }), [[4, 'other world']], true);
  timeline(hash({ owner, body: 'h_ambiguous' }), [[4, 'ambiguous world']], true);
  timeline(hash({ world, owner }), [[3, 'duplicate'], [5, 'current']]);

  const open = () => new NativeOwner({ owner, directory, env: { CRAFTMAX_WORLD: world }, emit() {} });
  const brain = open();
  brain.adoptRetainedState();
  for (const rows of Object.values(brain.requestMemory.snapshot())) {
    assert.deepEqual(rows.map(row => [row.id, row.status]),
      [['dot', 'active'], ['pip', 'active'], ['shared', 'completed'], ['current', 'completed']]);
  }
  assert.deepEqual(brain.timeline.entries.map(({ id, data }) => [id, data.text]),
    [[1, 'pip'], [2, 'dot'], [3, 'duplicate'], [4, 'current']]);
  assert.equal(brain.timeline.observeChat('owner', 'after upgrade').id, 5);
  brain.requestMemory.start('new', 'after upgrade');
  await brain.close();

  const reopened = open();
  reopened.adoptRetainedState();
  assert.deepEqual(reopened.timeline.entries.map(e => e.id), [1, 2, 3, 4, 5]);
  assert.deepEqual(reopened.requestMemory.requests.map(r => r.id), ['dot', 'pip', 'shared', 'current', 'new']);
  await reopened.close();
  for (const [path, data] of original) assert.equal(readFileSync(path, 'utf8'), data);
});

test('fresh owner services still require explicit initialization approval', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'deck-fresh-owner-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const brain = new NativeOwner({ owner, directory, env: {}, emit() {} });
  await assert.rejects(brain.boot(), /initialize once with CRAFTMAX_INIT=1/);
  assert.equal(existsSync(brain.root), false);
  await brain.close();
});

test('owner upgrade retains all 100 legacy events, including compressed history', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'deck-history-compressed-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const root = join(directory, 'coworld', hash({ world, owner }));
  for (const name of ['deployment.json', 'runtime.wal', 'guests/product.wal']) {
    const path = join(root, pip, name);
    mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, 'fixture');
  }
  const entries = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, at: i + 1, until: i + 1,
    category: 'chat', count: 1, text: `legacy ${i}`, data: { role: 'owner', text: `legacy ${i}` } }));
  const path = join(directory, 'episodic-timeline', hash({ owner, body: pip }) + '.json');
  mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify({ version: 1, entries }));
  const brain = new NativeOwner({ owner, directory, env: { CRAFTMAX_WORLD: world }, emit() {} });
  brain.adoptRetainedState();
  assert.equal(brain.timeline.raw.size, 100);
  assert.equal(brain.timeline.temporal.totalEvents, 100);
  assert.equal(brain.timeline.raw.get(1).data.text, 'legacy 0');
  await brain.close();
  const reopened = new NativeOwner({ owner, directory, env: { CRAFTMAX_WORLD: world }, emit() {} });
  reopened.adoptRetainedState();
  assert.equal(reopened.timeline.raw.size, 100);
  await reopened.close();
});
