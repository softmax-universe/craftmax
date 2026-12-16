import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {checkMembership} from './check-send-site-membership.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'membership-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  execFileSync('git', ['init', '-q', root]);
  const put = (file, text = 'export const value = 1;') => {
    fs.mkdirSync(path.dirname(path.join(root, file)), {recursive: true});
    fs.writeFileSync(path.join(root, file), text);
  };
  put('snapshots/evals.json', '{}');
  const directory = pathToFileURL(path.join(root, 'snapshots') + path.sep);
  return {root, put, directory, check: () => checkMembership(root, directory)};
}

test('missing tracked and untracked replay modules fail with package guidance; reviewed entries pass', t => {
  const {root, put, check} = fixture(t);
  for (const file of ['evals/replay/action-audit.mjs', 'evals/replay/with space.js']) put(file);
  execFileSync('git', ['-C', root, 'add', 'evals/replay/action-audit.mjs']);
  const errors = check();
  assert.equal(errors.length, 2);
  for (const file of ['evals/replay/action-audit.mjs', 'evals/replay/with space.js']) {
    assert(errors.some(error => error.includes(file) && error.includes('send-site-census/evals.json')));
  }
  put('snapshots/evals.json', JSON.stringify({
    'evals/replay/action-audit.mjs': {}, 'evals/replay/with space.js': {},
  }));
  assert.deepEqual(check(), []);
  // Deliberately not an AST check: changed bytes must still face the full audit.
  put('evals/replay/action-audit.mjs', 'socket.send("changed");');
  assert.deepEqual(check(), []);
});

test('Git ignores build outputs, includes force-tracked ignored sources and tolerates unstaged deletion', t => {
  const {root, put, check} = fixture(t);
  put('.gitignore', 'evals/build/\n');
  put('evals/build/ignored.mjs');
  put('evals/data.json', '{}');
  put('scripts/not-census.mjs');
  put('evals/test/fixture.mjs');
  put('evals/replay/action-audit.test.mjs');
  put('driver/test-support/send-site-census.mjs');
  assert.deepEqual(check(), []);
  execFileSync('git', ['-C', root, 'add', '-f', 'evals/build/ignored.mjs']);
  assert.equal(check().length, 1);
  fs.unlinkSync(path.join(root, 'evals/build/ignored.mjs'));
  assert.deepEqual(check(), []);
});

test('malformed and misplaced snapshots fail instead of silently admitting modules', t => {
  const {put, check} = fixture(t);
  for (const text of ['{', 'null', '[]', '{"driver/src/a.mjs":{}}']) {
    put('snapshots/evals.json', text);
    assert.throws(check);
  }
});

test('source symlinks are refused, not followed', t => {
  const {root, put, check} = fixture(t);
  put('outside.mjs');
  fs.mkdirSync(path.join(root, 'evals'));
  fs.symlinkSync('../outside.mjs', path.join(root, 'evals/link.mjs'));
  assert.throws(check, /census refuses symlink/);
});
