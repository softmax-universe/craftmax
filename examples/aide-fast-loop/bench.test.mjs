import test from 'node:test';
import assert from 'node:assert/strict';
import { gates, p95, waitIdle } from './bench.mjs';
import { options } from './start.mjs';
const good = () => ({ count: 20, samples: ['follow', 'stop', 'dig'].flatMap(command => Array.from({length:20}, () => ({command}))),
  latency: { follow: {p95_ms:10}, stop:{p95_ms:10}, dig:{p95_ms:10} }, builder_wakes:0, registration_changed:0,
  disconnects:0, idle_elapsed_ms:300001, idle_required_ms:300000 });
test('nearest-rank p95 is numeric, strict and never drops missing samples', () => {
  assert.equal(p95(Array.from({length:20}, (_,i)=>20-i)),19);
  for(const values of [[], [NaN], [undefined], [-1]]) assert.throws(()=>p95(values));
  gates(good());
  for(const key of ['follow','stop','dig']) {const r=good();r.latency[key].p95_ms=1000;assert.throws(()=>gates(r));}
  const r=good();r.samples.pop();assert.throws(()=>gates(r));
});
test('wakes, flaps, disconnects and short idle cannot pass', () => {
  for(const key of ['builder_wakes','registration_changed','disconnects']) {const r=good();r[key]=1;assert.throws(()=>gates(r));}
  const r=good();r.idle_elapsed_ms=299999;assert.throws(()=>gates(r));
});
test('idle wait rechecks monotonic duration when a timer wakes fractionally early', async () => {
  let time = 0, calls = 0;
  const elapsed = await waitIdle(1200, { now: () => time, sleep: async ms => { calls++; time += ms - 0.5; } });
  assert(elapsed >= 1200);
  assert.equal(calls, 2);
});

test('launcher rejects unknown flags and underpowered sample counts', () => {
  for(const args of [['--samples','0'],['--samples','19'],['--samples','NaN'],['--bogus'],['--state']]) assert.throws(()=>options(args));
  assert.equal(options(['--samples','20','--attach']).attach,true);
});

test('endpoint configuration is complete, credential-free and encrypted off loopback', () => {
  for (const args of [
    ['--platform-url', 'http://127.0.0.1:8080'],
    ['--harness-dir', '/private'],
    ['--platform-url', 'http://example.com', '--workspace', 'test', '--token-file', '/token'],
    ['--platform-url', 'https://user:password@example.com', '--workspace', 'test', '--token-file', '/token'],
  ]) assert.throws(() => options(args));
  const opts = options(['--platform-url', 'https://example.com', '--workspace', 'test', '--token-file', '/token']);
  assert.equal(opts.workspace, 'test');
  assert.equal(opts.tokenFile, '/token');
});
