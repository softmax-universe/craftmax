import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { dependenciesStale, refreshDependencies, prepareWorkspace } from '../launch-setup.mjs';

function temporary(t) {
  const directory = mkdtempSync(join(tmpdir(), 'deck-launch-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}
function put(path, text = '{}', time = 10) {
  mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); utimesSync(path, time, time);
}
function installed(t) {
  const root = temporary(t);
  for (const name of ['driver', 'connector', 'minds']) {
    put(join(root, name, 'package.json'), '{"dependencies":{"fixture":"1"}}');
    put(join(root, name, 'package-lock.json'));
    put(join(root, name, 'node_modules/fixture/package.json'));
  }
  put(join(root, 'driver/node_modules/@softmax/craftmax-client/package.json'), '{}', 100);
  put(join(root, 'spec/v0.1/nested/schema.json'));
  put(join(root, 'sdk/js/src/client.mjs'));
  return root;
}
test('fresh deps are a no-op; any nested spec/SDK file newer than installed client refreshes all three packages', t => {
  for (const source of ['spec/v0.1/nested/schema.json', 'sdk/js/src/client.mjs']) {
    const root = installed(t), calls = [];
    assert.equal(dependenciesStale(root), false);
    assert.equal(refreshDependencies(root, () => assert.fail('install on fresh checkout')), false);
    utimesSync(join(root, source), 101, 101);
    assert.equal(refreshDependencies(root, (...args) => calls.push(args)), true);
    assert.deepEqual(calls.map(([command, args]) => [command, args]), [
      ['npm', ['--prefix', join(root, 'driver'), 'ci']],
      ['npm', ['--prefix', join(root, 'connector'), 'ci']],
      ['npm', ['--prefix', join(root, 'minds'), 'ci', '--ignore-scripts']],
    ]);
    assert.ok(calls.every(([, , options]) => options.stdio === 'inherit'));
  }
});
test('missing installed client or any package dependency triggers refresh; lockfile changes do too', t => {
  for (const missing of ['driver/node_modules/@softmax/craftmax-client/package.json', 'driver/node_modules/fixture', 'connector/node_modules/fixture', 'minds/node_modules/fixture']) {
    const root = installed(t); rmSync(join(root, missing), { recursive: true });
    assert.equal(dependenciesStale(root), true, missing);
  }
  const root = installed(t); utimesSync(join(root, 'connector/package-lock.json'), 4e9, 4e9);
  assert.equal(dependenciesStale(root), true);
});
test('install failures propagate and never continue into later packages', t => {
  const root = installed(t); rmSync(join(root, 'driver/node_modules/@softmax/craftmax-client/package.json'));
  let calls = 0;
  assert.throws(() => refreshDependencies(root, () => { calls++; throw Error('install failed'); }), /install failed/);
  assert.equal(calls, 1);
});
function harness(t) {
  const root = temporary(t), path = join(root, 'harness');
  put(join(path, 'controller/node_modules/ws/package.json'));
  put(join(path, 'registry.json'), JSON.stringify({ speaker: { source: 'speaker' }, factory: { members: { builder: { source: 'builder' } } }, craftmax: { source: 'retired' } }));
  const model = join(root, 'caller-model.json'); put(model, '{"providers":{"fixture":{}}}');
  return { root, path, model, env: { AIDE2_HARNESS_V4: path, AIDE_MODEL_CONFIG: model, CRAFTMAX_BODY: 'h_fixture' } };
}
test('ephemeral workspace uses supported pin contract, drops retired craftmax and copies private configs without changing caller', async t => {
  const fixture = harness(t), before = readFileSync(fixture.model), originalEnv = { ...fixture.env };
  let pins = 0;
  const workspace = await prepareWorkspace(fixture.env, { temporaryRoot: fixture.root, pin: (registry, repository, store) => {
    pins++;
    assert.equal(registry.craftmax, undefined); assert.equal(typeof repository, 'function');
    assert.equal(store.endsWith('/coglets.git'), true); mkdirSync(store);
    return { speaker: { commit: 'fixture' }, factory: registry.factory };
  } });
  assert.equal(pins, 1); assert.deepEqual(fixture.env, originalEnv);
  assert.equal(workspace.env.AIDE_WORKSPACE, workspace.directory);
  assert.equal(readlinkSync(join(workspace.directory, 'node_modules')), join(fixture.path, 'controller/node_modules'));
  assert.equal(statSync(workspace.directory).mode & 0o777, 0o700);
  for (const key of ['AIDE_SPEAKER_MODEL_CONFIG', 'AIDE_BUILDER_MODEL_CONFIG']) {
    assert.equal(readFileSync(workspace.env[key]).equals(before), true);
    assert.equal(statSync(workspace.env[key]).mode & 0o777, 0o600);
    assert.equal(workspace.env[key].endsWith('/model.json'), true);
  }
  assert.equal(JSON.parse(readFileSync(join(workspace.directory, 'registry.json'))).craftmax, undefined);
  assert.equal(existsSync(join(workspace.directory, '.sources')), false);
  assert.equal(readFileSync(fixture.model).equals(before), true);
  workspace.cleanup(); workspace.cleanup(); assert.equal(existsSync(workspace.directory), false);
});
test('distinct Speaker/Factory configurations are preserved; failure cleans only owned temp workspace', async t => {
  const fixture = harness(t), builder = join(fixture.root, 'builder.json'); put(builder, '{"providers":{"other":{}}}');
  const env = { ...fixture.env, AIDE_SPEAKER_MODEL_CONFIG: fixture.model, AIDE_BUILDER_MODEL_CONFIG: builder };
  const workspace = await prepareWorkspace(env, { temporaryRoot: fixture.root, pin: registry => registry });
  assert.equal(readFileSync(workspace.env.AIDE_BUILDER_MODEL_CONFIG, 'utf8'), readFileSync(builder, 'utf8'));
  assert.equal(readFileSync(workspace.env.AIDE_SPEAKER_MODEL_CONFIG, 'utf8'), readFileSync(fixture.model, 'utf8'));
  workspace.cleanup();
  const before = readdirSync(fixture.root);
  await assert.rejects(prepareWorkspace(env, { temporaryRoot: fixture.root, pin: () => { throw Error('pin failed'); } }), /pin failed/);
  assert.deepEqual(readdirSync(fixture.root), before);
  await assert.rejects(prepareWorkspace({ ...env, AIDE_BUILDER_MODEL_CONFIG: '/missing' }, { temporaryRoot: fixture.root, pin: () => assert.fail('pin before model validation') }), /Factory model config/);
  assert.deepEqual(readdirSync(fixture.root), before);
});
