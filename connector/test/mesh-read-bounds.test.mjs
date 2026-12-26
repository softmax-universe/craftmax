import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { MeshDiscovery } from '../mesh.mjs';

const MAX_BYTES = 65536;
const snapshot = JSON.stringify({ version: 1, servers: [{ id: 'a', socketPath: 'adapter.sock' }] });

async function fixture(t) {
  const root = await fs.mkdtemp(join(tmpdir(), 'mesh-bounds-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = join(root, 'membership.json');
  await fs.writeFile(source, snapshot);
  const applied = [], errors = [];
  const discovery = new MeshDiscovery({ reconcileServers: s => applied.push(s) }, {
    source, secretRoot: root, onError: e => errors.push(e),
  });
  return { root, source, applied, errors, discovery };
}

// Keep real descriptors and real I/O; interpose only at deterministic race/fault points.
function observe(t, source, { afterStat, readLimit, failRead = false } = {}) {
  const realOpen = fs.open;
  const handles = [], reads = [];
  let readFiles = 0, closes = 0;
  t.mock.method(fs, 'open', async (path, flags, ...args) => {
    const f = await realOpen(path, flags, ...args);
    if (path !== source) return f;
    assert.equal(flags, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
    handles.push(f);
    const stat = f.stat.bind(f), read = f.read.bind(f), close = f.close.bind(f);
    const readFile = f.readFile.bind(f);
    f.stat = async () => {
      const s = await stat();
      await afterStat?.(s);
      return s;
    };
    f.read = async (buffer, offset, length, position) => {
      reads.push({ capacity: buffer.length, offset, length, position });
      if (failRead) throw new Error('private read failure');
      return read(buffer, offset, Math.min(length, readLimit ?? length), position);
    };
    f.readFile = async (...args) => { readFiles++; return readFile(...args); };
    f.close = async () => { closes++; return close(); };
    return f;
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  return {
    reads,
    assertClosed() {
      assert.ok(handles.length > 0);
      assert.equal(closes, handles.length);
      assert.ok(handles.every(f => f.fd === -1));
      assert.equal(readFiles, 0, 'never allocate through unbounded descriptor readFile');
    },
  };
}

function assertLastGood(f) {
  assert.equal(f.applied.length, 1, 'failed snapshot must not reconcile membership');
  assert.deepEqual(f.applied[0], [{ id: 'a', socketPath: join(f.root, 'adapter.sock') }]);
  assert.deepEqual(f.errors, [{ code: 'discovery_failed' }]);
}

test('growth after descriptor stat stops at MAX_BYTES+1 and preserves last-good membership', async t => {
  const f = await fixture(t);
  assert.equal(await f.discovery.poll(), true);
  const io = observe(t, f.source, { afterStat: async s => {
    assert.ok(s.size <= MAX_BYTES);
    await fs.appendFile(f.source, ' '.repeat(MAX_BYTES * 4));
  } });
  assert.equal(await f.discovery.poll(), false);
  assertLastGood(f);
  io.assertClosed();
  assert.equal(io.reads.reduce((n, r) => n + r.length, 0), MAX_BYTES + 1);
  assert.ok(io.reads.every(r => r.capacity === MAX_BYTES + 1));
});

test('exact byte limit and partial descriptor reads accept complete membership', async t => {
  const f = await fixture(t);
  await fs.writeFile(f.source, snapshot.padEnd(MAX_BYTES));
  const io = observe(t, f.source, { readLimit: 997 });
  assert.equal(await f.discovery.poll(), true);
  assert.deepEqual(f.errors, []);
  assert.equal(f.applied.length, 1);
  assert.ok(io.reads.length > 2, 'exercise partial reads and EOF');
  assert.equal(io.reads.at(-1).position, MAX_BYTES);
  assert.ok(io.reads.every(r => r.capacity === MAX_BYTES + 1 && r.offset === r.position &&
    r.length === MAX_BYTES + 1 - r.offset));
  io.assertClosed();
});

for (const kind of ['oversize', 'directory', 'symlink', 'malformed', 'read failure']) {
  test(`${kind} membership fails generically without changing last-good membership`, async t => {
    const f = await fixture(t);
    assert.equal(await f.discovery.poll(), true);
    await fs.rm(f.source);
    if (kind === 'directory') await fs.mkdir(f.source);
    else if (kind === 'symlink') {
      const target = join(f.root, 'target');
      await fs.writeFile(target, snapshot);
      await fs.symlink(target, f.source);
    } else await fs.writeFile(f.source, kind === 'oversize' ? snapshot.padEnd(MAX_BYTES + 1) :
      kind === 'malformed' ? '{private malformed snapshot' : snapshot);
    const io = observe(t, f.source, { failRead: kind === 'read failure' });
    assert.equal(await f.discovery.poll(), false);
    assertLastGood(f);
    if (kind !== 'symlink') io.assertClosed(); // O_NOFOLLOW rejects before a handle exists.
    if (['oversize', 'directory', 'symlink'].includes(kind)) assert.deepEqual(io.reads, []);
  });
}
