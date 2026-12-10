// Pin the default-size physical scenes to the adapter's actual configured claim.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

export function defaultClaim(source, config) {
  assert.match(config,/^claim-radius:\s*8\s*$/m,'scene requires actual Paper claim-radius 8');
  assert.match(source,/int claimRadius\(\) \{ return Math.max\(8, Math.min\(WORLD_RADIUS, plugin.getConfig\(\).getInt\("claim-radius", WORLD_RADIUS\)\)\); \}/);
  assert.match(source,/int r = claimRadius\(\);\s*return new RegionSelection.Box\(new RegionSelection.Point\(x-r, w.getMinHeight\(\), z-r\),\s*new RegionSelection.Point\(x\+r-1, w.getMaxHeight\(\)-1, z\+r-1\)\)/);
  assert.match(source,/int r = claimRadius\(\);\s*return l.getBlockX\(\)>=x-r && l.getBlockX\(\)<x\+r && l.getBlockZ\(\)>=z-r && l.getBlockZ\(\)<z\+r/);
  return {min:{x:-8,y:-64,z:-8},max:{x:7,y:319,z:7}};
}

export async function fixtureClaim() {
  assert.ok(process.env.CRAFTMAX_STATE,'explicit owned fixture state required');
  const [source,config]=await Promise.all([
    readFile(new URL('../../adapter/src/main/java/com/softmax/craftmax/adapter/paper/HelperBodies.java',import.meta.url),'utf8'),
    readFile(join(process.env.CRAFTMAX_STATE,'paper/plugins/CraftmaxAdapter/config.yml'),'utf8'),
  ]);
  return defaultClaim(source,config);
}
