// Haul's independent owner view must wait for each new teleport, even at the
// same coordinates. Paper ignores block interactions while teleport ACK is pending.
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { until } from './fixture.mjs';

export async function ownerChest(f, p, expected, timeoutMs=10000) {
  const bot=f.o.bot, controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(new Error('owner teleport was not acknowledged')),timeoutMs);
  // Mineflayer emits forcedMove after sending teleport_confirm. Register before
  // RCON; a position predicate alone can accept the previous teleport's position.
  try {
    await Promise.all([
      once(bot,'forcedMove',{signal:controller.signal}),
      f.r.run(`tp ${f.ownerName??'Owner'} ${p.x} 78 ${p.z-2}`),
    ]);
  } finally {clearTimeout(timer);controller.abort();}
  await until(()=>Math.abs(bot.entity.position.x-p.x)<1 && Math.abs(bot.entity.position.y-78)<1 && Math.abs(bot.entity.position.z-(p.z-2))<1);
  const Vec=bot.entity.position.constructor;
  const win=await bot.openContainer(bot.blockAt(new Vec(p.x,p.y,p.z)));
  const actual=()=>win.containerItems().map(i=>({slot:i.slot,item:`minecraft:${i.name}`,count:i.count})).sort((a,b)=>a.slot-b.slot);
  try {await until(()=>isDeepStrictEqual(actual(),expected));assert.deepEqual(actual(),expected);} finally {await win.close();}
}
