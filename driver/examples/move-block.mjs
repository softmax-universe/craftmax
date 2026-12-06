#!/usr/bin/env node
// node driver/examples/move-block.mjs '{"x":4,"y":78,"z":0}' '{"x":4,"y":78,"z":2}'
import { withHelper, done } from '../src/agent-session.mjs';
const [source, destination] = process.argv.slice(2).map(JSON.parse);
if (!source || !destination) throw new Error('usage: move-block.mjs SOURCE_JSON DESTINATION_JSON');
await withHelper(async (session, helper) => {
  const block = 'minecraft:dirt';
  await done(session, helper, 'mc.goto', { ...source, y: source.y + 2 });
  await done(session, helper, 'mc.dig', { ...source, expectedBlock: block });
  await done(session, helper, 'mc.goto', { ...destination, y: destination.y + 2 });
  await done(session, helper, 'mc.place', { ...destination, block, face: 'top' });
});
