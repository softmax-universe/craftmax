// Domain-specific regression oracles live here, never in the neutral harness.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const harness = process.env.AIDE2_HARNESS_V4;
test('harness boundary rejects every Minecraft identifier; frozen history is not a mutable exemption', {skip:!harness}, async t => {
  const root = resolve(harness), script = join(root, 'scripts/check-domain-boundary.mjs');
  assert.ok(existsSync(script), 'harness must enforce the domain boundary in CI');
  const { checkBoundary } = await import(pathToFileURL(script));
  assert.deepEqual(checkBoundary(root), [], 'actual integrated harness must be domain-neutral');
  const scratch = mkdtempSync(join(tmpdir(), 'craftmax-boundary-'));
  t.after(() => rmSync(scratch, {recursive:true, force:true}));
  const git = (...args) => execFileSync('git',args,{cwd:scratch});
  git('init','-q'); mkdirSync(join(scratch,'.ci'));
  const policy = readFileSync(join(root,'.ci/domain-boundary.json'));
  writeFileSync(join(scratch,'.ci/domain-boundary.json'),policy);
  const frozen = JSON.parse(policy).frozen;
  for(const file of Object.keys(frozen)) writeFileSync(join(scratch,file),readFileSync(join(root,file)));
  writeFileSync(join(scratch,'probe.mjs'),'export const neutral = true;');
  git('add','.');
  assert.deepEqual(checkBoundary(scratch),[]);
  for(const identifier of ['mc.stop','mc_follow','CraftMax','MINECRAFT','allay','Golem','villager']) {
    writeFileSync(join(scratch,'probe.mjs'),`// ${identifier}\n`);
    assert.deepEqual(checkBoundary(scratch),['probe.mjs:1: forbidden identifier'],identifier);
  }
  writeFileSync(join(scratch,'probe.mjs'),'// generic actuator');
  writeFileSync(join(scratch,'mc_stop.mjs'),'// neutral content');git('add','.');
  assert.ok(checkBoundary(scratch).includes('mc_stop.mjs: forbidden path'));
  git('rm','-f','mc_stop.mjs');
  const file = Object.keys(frozen)[0];
  writeFileSync(join(scratch,file),readFileSync(join(scratch,file),'utf8')+'<!-- Minecraft -->');
  assert.ok(checkBoundary(scratch).includes(`${file}: frozen document changed`));
});
