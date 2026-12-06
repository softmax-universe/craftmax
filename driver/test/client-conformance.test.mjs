import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const runner=fileURLToPath(new URL('../conformance/run.mjs',import.meta.url));
const config=fileURLToPath(new URL('../conformance/config.client.json',import.meta.url));
for(const suite of ['connection','results','movement','blocks','containers','reconnect']) {
  test(`real player ${suite} cannot fall back to an inherited reference endpoint`,()=>{
    const env={...process.env,CRAFTMAX_PROXY_URL:'ws://127.0.0.1:1',ADAPTER_TOKEN:'synthetic-test-only'};
    delete env.NODE_TEST_CONTEXT;
    delete env.CRAFTMAX_CLIENT_CONFORMANCE;
    delete env.CLIENT_UPSTREAM_DIRECTORY;
    const r=spawnSync(process.execPath,[runner,'--config',config,'--suite',suite],{env,encoding:'utf8',timeout:10000});
    assert.equal(r.error,undefined);
    assert.equal(r.status,2,r.stdout+r.stderr);
    assert.match(r.stderr,/reference endpoint fallback is forbidden/);
    assert.doesNotMatch(r.stdout,/TAP version|# pass/);
  });
}
test('plan-only remains available without a live player, tokens, or upstream',()=>{
  const env={...process.env};
  delete env.NODE_TEST_CONTEXT;
  delete env.CRAFTMAX_CLIENT_CONFORMANCE;
  delete env.CLIENT_UPSTREAM_DIRECTORY;
  const r=spawnSync(process.execPath,[runner,'--config',config,'--plan'],{env,encoding:'utf8',timeout:10000});
  assert.equal(r.status,0,r.stdout+r.stderr);
  assert.match(r.stdout,/PLAN ONLY - no suites executed; not acceptance evidence/);
  assert.match(r.stdout,/selected suites \(6\)/);
});
