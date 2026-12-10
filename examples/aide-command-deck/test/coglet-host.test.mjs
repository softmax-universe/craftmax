import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CogletProcess } from '../coglet-host.mjs';

const echo = `let b='';process.stdin.on('data', c=>{b+=c;let n;while((n=b.indexOf('\\n'))>=0){const r=JSON.parse(b.slice(0,n));b=b.slice(n+1);process.stdout.write(JSON.stringify({id:r.id,ok:r.op!=='refuse',result:r.op,error:'refused'})+'\\n');}});`;
function harness(t, script = echo, options = {}) {
  const p = new CogletProcess({ bin: process.execPath, args: ['-e', script], ...options });
  t.after(() => p.close());
  return p;
}
test('subprocess JSONL correlates replies and explicit refusals', async t => {
  const p = harness(t);
  assert.deepEqual(await Promise.all([p.request({ op: 'boot' }), p.request({ op: 'reopen' })]), ['boot', 'reopen']);
  await assert.rejects(p.request({ op: 'refuse' }), /refused/);
});
test('bounds outbound frames before dispatch', async t => {
  const p = harness(t);
  await assert.rejects(p.request({ op: 'x'.repeat(32768) }), /oversized/);
  assert.equal(await p.request({ op: 'boot' }), 'boot');
});
test('bounds malformed and oversized stdout; rejects pending requests', async t => {
  for (const output of ['not-json\n', 'x'.repeat(32768)]) {
    const p = harness(t, `process.stdin.once('data',()=>process.stdout.write(${JSON.stringify(output)}));`);
    await assert.rejects(p.request({ op: 'boot' }), /JSONL|oversized/);
    assert.equal(p.closed, true);
  }
});
test('deadline and process exit never replay uncertain commands', async t => {
  const p = harness(t, `process.stdin.resume()`, { timeoutMs: 100 });
  await assert.rejects(p.request({ op: 'command' }), /uncertain/);
  await assert.rejects(p.request({ op: 'command' }), /closed/);
  const q = harness(t, `process.exit(1)`);
  await assert.rejects(q.request({ op: 'boot' }), /exited/);
});
