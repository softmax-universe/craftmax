// Host configuration only. Model text and helper positions never choose a world/file.
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import {WorldMemory} from '../../connector/world-memory.mjs';
export function configuredWorldMemory(env,directory,owner) {
  if(!env.CRAFTMAX_WORLD) {
    if(env.CRAFTMAX_WORLD_MEMORY_DIR)throw Error('CRAFTMAX_WORLD required with CRAFTMAX_WORLD_MEMORY_DIR');
    return undefined;
  }
  const world=env.CRAFTMAX_WORLD;
  const key=createHash('sha256').update(JSON.stringify({world,owner})).digest('hex');
  const root=resolve(env.CRAFTMAX_WORLD_MEMORY_DIR??join(directory,'world-memory'));
  return new WorldMemory({world,owner,file:join(root,`${key}.json`)});
}
