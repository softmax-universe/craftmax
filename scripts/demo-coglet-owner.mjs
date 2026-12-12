// Match the adapters' offline UUID and existing keyed pseudonym, never overwrite keys.
import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
export function demoOwner(player, key, adapter) {
  if (!/^[A-Za-z0-9_]{1,16}$/.test(player) || key.length !== 32) throw Error('Invalid local fixture owner');
  const hash = createHash('md5').update(`OfflinePlayer:${player}`).digest();
  hash[6] = (hash[6] & 15) | 48; hash[8] = (hash[8] & 63) | 128;
  const hex = hash.toString('hex');
  const uuid = `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  const digest = createHmac('sha256', key).update(uuid).digest('hex');
  return 'p_' + (adapter === 'fabric' ? digest.slice(0,32) : digest);
}
if (process.argv[1]?.endsWith('/demo-coglet-owner.mjs')) {
  const adapter = process.env.CRAFTMAX_SERVER_ADAPTER ?? 'fabric';
  const config = adapter === 'fabric' ? 'fabric/config/craftmax' : 'paper/plugins/CraftmaxAdapter';
  console.log(demoOwner(process.env.CRAFTMAX_PLAYER, readFileSync(join(process.env.CRAFTMAX_STATE, config, 'player-key')), adapter));
}
