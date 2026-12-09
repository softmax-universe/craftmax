import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

for (const [phase, failing, expected] of [
  ['stop', [process.execPath, '-e', 'process.stdout.write("stop-output");process.stderr.write("stop-error");process.exit(7)'], /"status":7.*stop-output.*stop-error/],
  ['start', [process.execPath, '-e', 'process.kill(process.pid,"SIGTERM")'], /"signal":"SIGTERM"/],
  ['start', ['/nonexistent/craftmax-restart-command'], /ENOENT/],
]) test(`restart reports ${phase} phase and child failure diagnostics`, t => {
  const dir = mkdtempSync(join(tmpdir(), 'restart-diagnostic-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const config = join(dir, 'config.json');
  const ok = [process.execPath, '-e', 'process.exit(0)'];
  writeFileSync(config, JSON.stringify({restart:{stop:phase === 'stop' ? failing : ok, start:phase === 'start' ? failing : ok}}));
  const fixture = new URL('../conformance/fixture.mjs', import.meta.url).href;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import {restart} from ${JSON.stringify(fixture)};
    let closed=0;
    const f={c:{close(){closed++;}},o:{quit(){closed++;}},r:{close(){closed++;}}};
    try {await restart(f);process.exitCode=1;} catch(error) {console.log(error.message);}
    assert.equal(closed,3);
  `], {encoding:'utf8', timeout:10000, env:{...process.env, CRAFTMAX_CONFIG:config}});
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, new RegExp(`restart ${phase} failed after [0-9]+ms`));
  assert.match(result.stdout, expected);
});
