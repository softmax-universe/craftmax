// Live pip-e2e helpers (voxel verification). The AIDE Harness V4 live session was removed.
import { until, blockDiff } from './evidence.mjs';

export async function stopLiveWriter({cancel,stop,settle}) {
  try { await cancel(); }
  finally { stop(); await settle(); }
}
// Paper status runs on the server thread after Endpoint close has cancelled its tasks.
// Unlike a fixed sleep, this witnesses the actual adapter writer being gone.
export async function awaitWriterIdle(rcon,timeoutMs=10000) {
  await until(async()=> /\bhelper: connected=false helpers=1 tasks=0 tickets=\d+\b/.test(await rcon.run('helper status')),timeoutMs);
}
export async function verifyVoxelDiff(rcon,diff) {
  const commands=diff.map(p=>{
    if(!['x','y','z'].every(k=>Number.isSafeInteger(p[k])) || !/^minecraft:[a-z0-9_]+$/.test(p.after)) throw Error('Invalid voxel predicate');
    const properties=p.afterProperties;
    if(!properties || typeof properties!=='object' || Array.isArray(properties)) throw Error('Missing voxel properties');
    const states=Object.entries(properties).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=>{
      if(!/^[a-z][a-z0-9_]*$/.test(key) || !['string','number','boolean'].includes(typeof value) || !/^[a-z0-9_]+$/.test(String(value))) throw Error('Invalid voxel property');
      return `${key}=${value}`;
    });
    return `execute if block ${p.x} ${p.y} ${p.z} ${p.after}${states.length?'['+states.join(',')+']':''}`;
  });
  for(const command of commands) if(!/Test passed/.test(await rcon.run(command))) throw Error('RCON voxel mismatch');
  return diff.length;
}
export async function verifyVoxelSnapshot(rcon,snapshot) {
  // Validate complete coverage and corroborate unchanged cells too: a delayed
  // client update must never hide a server-side change omitted from its diff.
  blockDiff(snapshot,snapshot);
  return verifyVoxelDiff(rcon,snapshot.blocks.map(p=>({...p,after:p.block,afterProperties:p.properties})));
}
export async function openLiveSession() {
  // The AIDE Harness V4 bridge this runner drove was removed; a native Coglet live session is follow-up work.
  throw Error('pip-e2e live mode requires a native Coglet host; the AIDE Harness V4 path was removed (use --fixture)');
}
