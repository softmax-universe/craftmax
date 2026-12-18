import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const root = new URL('../../', import.meta.url);
function invoke(t, args, extra={}) {
  const state=mkdtempSync(join(tmpdir(),'restart-profile-unit-'));
  t.after(()=>rmSync(state,{recursive:true,force:true}));
  return spawnSync('bash',['demo/restart-profile.sh',...args],{cwd:root,
    env:{...process.env,CRAFTMAX_RESTART_STATE:state,CRAFTMAX_RESTART_DISPOSABLE:'',...extra},encoding:'utf8',timeout:5000});
}
test('restart profile requires explicit disposable opt-in before starting anything',t=>{
  for (const cmd of ['up','restart-paper']) {
    const r=invoke(t,[cmd]); assert.notEqual(r.status,0); assert.match(r.stderr,/opt-in and disposable/);
  }
});
test('restart profile refuses non-loopback and invalid/overflow ports',t=>{
  for (const extra of [{BIND:'0.0.0.0'},{RESTART_BASE_PORT:'65500'},{RESTART_BASE_PORT:'wat'},{RESTART_BASE_PORT:'0'},{RESTART_BASE_PORT:'18446744073709551617'}]) {
    const r=invoke(t,['up'],{CRAFTMAX_RESTART_DISPOSABLE:'yes',...extra});assert.notEqual(r.status,0);
    assert.match(r.stderr,/loopback|BIND|RESTART_BASE_PORT/);
  }
});
test('missing fixture fails readiness without launching or hanging',t=>{
  const r=invoke(t,['restart-paper'],{CRAFTMAX_RESTART_DISPOSABLE:'yes'});
  assert.notEqual(r.status,0);assert.match(r.stderr,/no restart manifest/);assert.equal(r.signal,null);
});
test('cold status and teardown are bounded and idempotent',t=>{
  for(const cmd of ['status','down','down']){const r=invoke(t,[cmd]);assert.equal(r.status,0,r.stderr);assert.equal(r.signal,null);}
});
test('restart CLI is explicit opt-in and rejects endpoint overrides',()=>{
  const run=(args)=>spawnSync(process.execPath,['driver/conformance/run.mjs','--suite','restart',...args],
    {cwd:root,env:{...process.env,CRAFTMAX_RESTART_DISPOSABLE:''},encoding:'utf8',timeout:5000});
  const refused=run([]);assert.equal(refused.status,2);assert.match(refused.stderr,/CRAFTMAX_RESTART_DISPOSABLE=yes/);
  const override=run(['--proxy']);assert.equal(override.status,2);assert.match(override.stderr,/run it alone/);
  const plan=run(['--plan']);assert.equal(plan.status,0);assert.match(plan.stdout,/no suites executed/);
});
test('profile pins both downloads; readiness requires marker AND Paper ping; no replay hooks',()=>{
  const script=readFileSync(new URL('../../demo/restart-profile.sh',import.meta.url),'utf8');
  const plugin=readFileSync(new URL('../../demo/reconnect/src/main/java/com/craftmax/demo/ReconnectPlugin.java',import.meta.url),'utf8');
  assert.match(script,/VELOCITY_SHA=[a-f0-9]{64}/);assert.match(script,/PL_SHA=[a-f0-9]{64}/);
  assert.match(script,/checksum mismatch/);assert.match(script,/rm -f "\$READY"/);
  assert.match(plugin,/Files.isRegularFile\(readyFile\)/);assert.match(plugin,/paperPingable.get\(\)/);
  assert.doesNotMatch(plugin,/mc\.act|mc\.place|mc\.take|tick rate|tick freeze/);
});
