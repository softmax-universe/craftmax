// Arrangement only: the elevated mine spawn is not supported ground. Restore
// the caller's physics policy before any job action or physical observation.
import {until} from '../../driver/conformance/fixture.mjs';
export async function atSpawnPosition({o,r,ownerName},position,spawn) {
  const physics=o.bot.physicsEnabled;
  o.bot.physicsEnabled=false;
  try {
    await r.run(`tp ${ownerName} ${position.x} ${position.y} ${position.z}`);
    await until(()=>['x','y','z'].every(k=>Math.abs(o.bot.entity.position[k]-position[k])<.2));
    return await spawn();
  } finally {o.bot.physicsEnabled=physics;}
}
