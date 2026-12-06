#!/usr/bin/env node
// node driver/examples/follow-owner.mjs [seconds=2]
import { withHelper, done } from '../src/agent-session.mjs';
const seconds = Number(process.argv[2] ?? 2);
if (!Number.isInteger(seconds) || seconds < 1 || seconds > 59) throw new Error('seconds must be 1..59');
await withHelper(async (session, helper) => {
  await done(session, helper, 'mc.follow', { player: helper.owner.player, dist: 3, seconds }, seconds + 1);
  await session.sayFollowDone(helper.body).then(result=>console.log(JSON.stringify({op:'mc.reply',result})));
});
