import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync, spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {buildCensus, snapshot, writeSnapshots} from '../test-support/send-site-census.mjs';

const modulePath = 'driver/src/client.mjs';
const toolPath = 'driver/test-support/review-send-site-census.mjs';
const shardPath = 'driver/test-support/send-site-census/';
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'census-cli-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  fs.mkdirSync(path.join(root, 'driver/src'), {recursive: true});
  fs.mkdirSync(path.join(root, 'driver/test-support'), {recursive: true});
  for (const name of ['review-send-site-census.mjs', 'send-site-census.mjs']) {
    fs.copyFileSync(new URL('../test-support/' + name, import.meta.url), path.join(root, 'driver/test-support', name));
  }
  fs.writeFileSync(path.join(root, modulePath), 'export const value = 1;\n');
  execFileSync('git', ['init', '-q', root]);
  // Only synthetic fixture identities; never refresh repository snapshots.
  writeSnapshots(snapshot(buildCensus(root)), pathToFileURL(path.join(root, shardPath)));
  return root;
}
function shards(root) {
  return Object.fromEntries(fs.readdirSync(path.join(root, shardPath)).sort()
    .map(name => [name, fs.readFileSync(path.join(root, shardPath, name))]));
}
function check(root, ...args) {
  return spawnSync(process.execPath, [path.join(root, toolPath), ...args], {cwd: os.tmpdir(), encoding: 'utf8'});
}

test('CLI --check accepts matching snapshots without writing', t => {
  const root = fixture(t), before = shards(root);
  const result = check(root, '--check');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).snapshotted, 2);
  assert.deepEqual(shards(root), before);
});

test('CLI --check names an existing-module executable mutation and preserves every shard byte', t => {
  const root = fixture(t), before = shards(root);
  fs.appendFileSync(path.join(root, modulePath), 'export const changed = socket => socket.send("changed");\n');
  const result = check(root, '--check');
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /unreviewed executable AST: driver\/src\/client\.mjs/);
  assert.match(result.stderr, /unreviewed calls: driver\/src\/client\.mjs/);
  assert.deepEqual(shards(root), before);
  // No-argument totals remain a read-only review aid, not implicit enforcement.
  assert.equal(check(root).status, 0);
  assert.deepEqual(shards(root), before);
});

test('CLI --check fails closed on source audit errors without writing', t => {
  const root = fixture(t), before = shards(root);
  fs.writeFileSync(path.join(root, modulePath), 'export const broken = ;');
  const result = check(root, '--check');
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /driver\/src\/client\.mjs: AST parse failed/);
  assert.deepEqual(shards(root), before);
});

test('CLI --check fails closed on snapshot loader errors without writing', t => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, shardPath, 'driver.json'), '{');
  const before = shards(root), result = check(root, '--check');
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /SyntaxError/);
  assert.deepEqual(shards(root), before);
});

test('CLI rejects combined check/write flags before changing snapshots', t => {
  const root = fixture(t), before = shards(root);
  for (const args of [['--check', '--write-reviewed-snapshot'], ['--write-reviewed-snapshot', '--check']]) {
    const result = check(root, ...args);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /expected --check/);
    assert.deepEqual(shards(root), before);
  }
});
