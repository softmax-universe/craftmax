import {pathToFileURL} from 'node:url';

// Exact partition of the packaged suite catalog; parity is tested before CI.
export const SHARDS = {
  core: ['connection','bodies','results','movement','blocks','sight'],
  interaction: ['talk','kill','reconnect','containers','pointing','menu','villager'],
  policy: ['optional','limits','opening','away'],
  border: ['border'],
  golem: ['golem'],
  tools: ['faults','mcp','examples'],
};
export const VARIANTS = ['reference','version-check-disabled'];
export function selection(group, variant) {
  if (!Object.hasOwn(SHARDS,group) || !VARIANTS.includes(variant)) throw Error('unknown qualification shard');
  return SHARDS[group];
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(selection(process.argv[2],process.argv[3]).join('\n'));
}
