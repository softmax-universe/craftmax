#!/usr/bin/env node
// The same wire-only program for walking players and flying helpers.
// Supply a ground-level dirt source and an empty supported destination.
import { withHelper, done } from '../src/agent-session.mjs';
const [source, destination] = process.argv.slice(2).map(JSON.parse);
if (!source || !destination) throw new Error('usage: fetch-a-block.mjs SOURCE_JSON DESTINATION_JSON');
await withHelper(async (session, helper) => {
  const block = 'minecraft:dirt';
  await done(session, helper, 'mc.goto', { ...source, r: 2 });
  await done(session, helper, 'mc.dig', { ...source, expectedBlock: block });
  // Some bodies collect while breaking, others leave vanilla drops. Observe the
  // inventory, not adapter identity, before requesting physical pickup.
  const inventory = await done(session, helper, 'mc.query', { what: 'inventory' });
  if (!inventory.evidence.inventory.some(s => s.item === block && s.count > 0)) {
    await done(session, helper, 'mc.pickup', {});
  }
  await done(session, helper, 'mc.goto', { ...destination, r: 2 });
  await done(session, helper, 'mc.place', { ...destination, block, face: 'top' });
});
