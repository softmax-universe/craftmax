import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { workspaceIdentity } from '../workspace.mjs';

function fixture(t, scopes) {
  const directory = mkdtempSync(join(tmpdir(), 'deck-scope-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'data/controller/relay.sqlite');
  if (scopes !== undefined) {
    mkdirSync(join(directory, 'data/controller'), { recursive: true });
    const db = new DatabaseSync(path);
    db.exec('CREATE TABLE scope (workspace TEXT PRIMARY KEY)');
    for (const scope of scopes) db.prepare('INSERT INTO scope VALUES (?)').run(scope);
    db.close();
  }
  return { directory, path };
}
const id = '11111111-1111-4111-8111-111111111111';

test('invalid Controller names fail closed before reading or creating scope', t => {
  const { directory } = fixture(t);
  for (const name of ['', '../controller', '/controller', 'a/b/c', 'a//b', null]) {
    assert.throws(() => workspaceIdentity(directory, name), /Invalid Controller name/);
  }
});

test('fresh workspace gets a UUID; retained custody is reused without changing any bytes', t => {
  const { directory, path } = fixture(t);
  assert.match(workspaceIdentity(directory), /^[0-9a-f-]{36}$/);
  mkdirSync(join(directory, 'data/controller'), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE scope (workspace TEXT PRIMARY KEY)');
  db.prepare('INSERT INTO scope VALUES (?)').run(id);
  // Read the committed WAL too, not a stale immutable view of the main DB.
  const before = readFileSync(path);
  const wal = readFileSync(path + '-wal');
  assert.equal(workspaceIdentity(directory), id);
  assert.equal(workspaceIdentity(directory), id);
  assert.deepEqual(readFileSync(path), before);
  assert.deepEqual(readFileSync(path + '-wal'), wal);
  db.close();
});

for (const scopes of [[], [id, '28ca3d9f-8d7c-4dbc-9c63-d98749eac869'], ['invalid'], [null]]) {
  test(`reject ambiguous/invalid existing scope ${JSON.stringify(scopes)} without mutation`, t => {
    const { directory, path } = fixture(t, scopes);
    const before = readFileSync(path);
    assert.throws(() => workspaceIdentity(directory), /refusing a new scope/);
    assert.deepEqual(readFileSync(path), before);
  });
}

test('missing custody in an existing workspace and corrupt custody fail closed', t => {
  const { directory, path } = fixture(t);
  mkdirSync(join(directory, 'data/speaker'), { recursive: true });
  assert.throws(() => workspaceIdentity(directory), /no relay custody identity/);
  mkdirSync(join(directory, 'data/controller'), { recursive: true });
  writeFileSync(path, 'not sqlite');
  assert.throws(() => workspaceIdentity(directory), /refusing a new scope/);
  assert.equal(readFileSync(path, 'utf8'), 'not sqlite');
});

test('scope reader never weakens the real Controller custody mismatch rejection', {
  skip: !process.env.AIDE2_HARNESS_V4
}, async t => {
  const { directory, path } = fixture(t, [id]);
  const { Custody } = await import(pathToFileURL(join(resolve(process.env.AIDE2_HARNESS_V4), 'controller/custody.ts')));
  assert.equal(workspaceIdentity(directory), id);
  assert.throws(() => new Custody(path, '28ca3d9f-8d7c-4dbc-9c63-d98749eac869'), /another workspace/);
  assert.equal(workspaceIdentity(directory), id);
});
