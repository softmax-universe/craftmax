import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CogletHost, COGLET_REVISION } from '../coglet-host.mjs';

// No native execution: assert the transport deadline belongs to a process,
// not to the longer-lived facade that replaces it after explicit Stop.
test('explicit Stop replacement gives coworld its cold deadline again', async t => {
  const script = `let b='';process.stdin.on('data',c=>{b+=c;let n;while((n=b.indexOf('\\n'))>=0){const r=JSON.parse(b.slice(0,n));b=b.slice(n+1);process.stdout.write(JSON.stringify({id:r.id,ok:true,result:{revision:${JSON.stringify(COGLET_REVISION)},state:'ready'}})+'\\n');}});`;
  const host = new CogletHost({ stateRoot: '/unused', bin: process.execPath, args: ['-e', script] });
  t.after(() => host.close());
  await host.boot();
  host.coworldWarm = true;
  await host.resetProduct();
  let deadline;
  host.process.request = async (_command, timeoutMs) => {
    deadline = timeoutMs;
    return { revision: COGLET_REVISION, guest: 'coworld', committed: { journal: {
      status: 'committed', record_hash: 'a'.repeat(64), actions: [] } } };
  };
  await host.event('coworld', { kind: 'memory.command', seq: 1, logical_time: 1 });
  assert.ok(deadline >= 60000, 'new companion must not inherit the old process warm flag');
});
