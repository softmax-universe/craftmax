import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {historicalSourceHashes, parseBatchHashes} from '../test-support/historical-source-hashes.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'historical-source-'));
  t.after(() => fs.rmSync(cwd, {recursive: true, force: true}));
  const git = (...args) => execFileSync('git', args, {cwd});
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'Test');
  const files = new Map([
    ['binary', Buffer.from([0, 255, 13, 10, 128, 0])],
    ['empty', Buffer.alloc(0)],
    ['space name', Buffer.from('header-looking blob 123\n\ntrailing\n')],
    ...Array.from({length: 65}, (_, i) => [`source-${i}`, Buffer.from(`file ${i}\n`)]),
  ]);
  for (const [name, bytes] of files) fs.writeFileSync(path.join(cwd, name), bytes);
  git('add', '.'); git('commit', '-qm', 'original');
  const revision = git('rev-parse', 'HEAD').toString().trim();
  return {cwd, git, files, revision};
}

test('batch hashes every real Git blob byte across bounded batches, not worktree or newer revision', t => {
  const {cwd, git, files, revision} = fixture(t);
  fs.writeFileSync(path.join(cwd, 'binary'), 'new revision');
  git('add', '.'); git('commit', '-qm', 'newer');
  fs.writeFileSync(path.join(cwd, 'binary'), 'dirty worktree');
  const hashes = historicalSourceHashes(cwd, revision, [...files.keys(), 'binary']);
  assert.equal(hashes.size, files.size);
  for (const [name, bytes] of files) {
    assert.equal(hashes.get(name), sha256(bytes), name);
    assert.equal(hashes.get(name), sha256(git('show', `${revision}:${name}`)), name);
  }
  assert.notEqual(historicalSourceHashes(cwd, 'HEAD', ['binary']).get('binary'), hashes.get('binary'));
  // Same comparison as each retained evidence row: an altered expected digest
  // must throw rather than being trusted, normalized or populated from evidence.
  assert.throws(() => assert.equal(hashes.get('binary'), '0'.repeat(64)), assert.AssertionError);
  assert.deepEqual(historicalSourceHashes(cwd, revision, []), new Map());
});

test('missing real Git path or revision cannot return a partial successful cache', t => {
  const {cwd, revision} = fixture(t);
  assert.throws(() => historicalSourceHashes(cwd, revision, ['binary', 'missing']), /missing cat-file blob/);
  assert.throws(() => historicalSourceHashes(cwd, '0'.repeat(40), ['binary']), /missing cat-file blob/);
  assert.throws(() => historicalSourceHashes(cwd, revision, ['binary\nHEAD:empty']), /Invalid cat-file request/);
});

test('real batch protocol rejects malformed, truncated, non-blob and surplus output', t => {
  const {cwd, git, revision, files} = fixture(t);
  const requests = [`${revision}:binary`, `${revision}:empty`];
  const output = execFileSync('git', ['cat-file', '--batch'], {cwd, input: requests.join('\n') + '\n'});
  assert.equal(parseBatchHashes(output, requests).get(requests[0]), sha256(files.get('binary')));
  // Every proper prefix of the actual output is truncated (header/body/newline).
  for (let length = 0; length < output.length; length++)
    assert.throws(() => parseBatchHashes(output.subarray(0, length), requests), /Truncated|Invalid/);
  for (const header of ['garbage', `${'a'.repeat(40)} tree 0`, `${'a'.repeat(40)} blob -1`,
    `${'a'.repeat(40)} blob 9007199254740992`])
    assert.throws(() => parseBatchHashes(Buffer.from(header + '\n\n'), ['x']), /Invalid|Truncated/);
  const highBitHeader = Buffer.from(output); highBitHeader[0] |= 128;
  assert.throws(() => parseBatchHashes(highBitHeader, requests), /Invalid/);
  const delimiter = output.indexOf(10) + 1 + files.get('binary').length;
  const broken = Buffer.from(output); broken[delimiter] = 0;
  assert.throws(() => parseBatchHashes(broken, requests), /delimiter/);
  assert.throws(() => parseBatchHashes(Buffer.concat([output, Buffer.from('\n')]), requests), /trailing/);
  const tree = execFileSync('git', ['cat-file', '--batch'], {cwd, input: `${revision}^{tree}\n`});
  assert.throws(() => parseBatchHashes(tree, ['tree']), /Invalid/);
  assert.ok(git('rev-parse', revision).length);
});
