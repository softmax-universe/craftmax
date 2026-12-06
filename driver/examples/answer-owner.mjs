#!/usr/bin/env node
// node driver/examples/answer-owner.mjs [wait_s=30]; address Pip from the owner client.
import { performance } from 'node:perf_hooks';
import { withHelper } from '../src/agent-session.mjs';
const wait_s = Number(process.argv[2] ?? 30);
if (!Number.isFinite(wait_s) || wait_s < 1 || wait_s > 60) throw new Error('wait_s must be 1..60');
await withHelper(async (session, helper) => {
  const end = performance.now() + wait_s * 1000;
  let cursor = 0;
  while (performance.now() < end) {
    const batch = await session.events({ cursor, op: 'mc.heard', wait_s: Math.max(0, (end - performance.now()) / 1000) });
    cursor = batch.cursor;
    if (!batch.events.some(e => e.params.body === helper.body)) continue;
    // Fixed reply, no model and no interpolation of untrusted world text.
    await session.acknowledgeOwner(helper.body).then(result=>console.log(JSON.stringify({op:'mc.reply',result})));
    return;
  }
  throw new Error('no owner chat received within wait_s');
});
