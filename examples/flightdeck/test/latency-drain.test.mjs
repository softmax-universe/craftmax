import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TurnLatency } from '../turn-latency.mjs';

test('latency drain waits for overlapping commands without retaining their results', async () => {
  const latency = new TurnLatency(), releases = [];
  latency.bind({ request: () => new Promise(resolve => releases.push(resolve)) });
  const first = latency.command({ op: 'stages', turn: 'first' });
  const second = latency.command({ op: 'stages', turn: 'second' });
  let drained = false;
  const drain = latency.tail.then(value => { drained = true; return value; });
  releases[1]({ turns: [] });
  await second;
  assert.equal(drained, false);
  releases[0]({ turns: [] });
  await first;
  assert.equal(await drain, undefined);
  latency.bind({ request: async () => ({ turns: [] }) });
  for (let i = 0; i < 1000; i++) await latency.command({ op: 'stages', turn: 't' });
  assert.equal(await latency.tail, undefined);
});
