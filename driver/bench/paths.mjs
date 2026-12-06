#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadWorlds, generate, compare, referenceFile } from './reference.mjs';
export function main(args) {
  const worlds=loadWorlds();
  if(args.length===3 && args[0]==='--compare') {
    const world=worlds.find(w=>w.id===args[1]);
    if(!world) throw new Error(`unknown world ${args[1]}`);
    console.log(JSON.stringify(compare(world,JSON.parse(readFileSync(args[2],'utf8'))),null,2));return;
  }
  if(args.length!==1 || !['--check','--write'].includes(args[0])) throw new Error('usage: paths.mjs --check | --write | --compare WORLD candidate.json');
  const write=args[0]==='--write';
  if(write) mkdirSync(new URL('./references/',import.meta.url),{recursive:true});
  else {
    const actual=readdirSync(new URL('./references/',import.meta.url)).filter(n=>n.endsWith('.json')).sort();
    const expected=worlds.map(w=>w.id+'.json').sort();
    if(JSON.stringify(actual)!==JSON.stringify(expected)) throw new Error('reference file set differs from saved world set');
  }
  for(const world of worlds) {
    const reference=generate(world),text=JSON.stringify(reference,null,2)+'\n';
    if(write) writeFileSync(referenceFile(world),text);
    else if(readFileSync(referenceFile(world),'utf8')!==text) throw new Error(`${world.id}: reference differs (review fixture/policy changes before --write)`);
    const replay=compare(world,reference);
    if(Math.abs(replay.costRatio-1)>1e-12) throw new Error(`${world.id}: reference edge replay cost mismatch`);
    console.log(`${world.id}: ${reference.path.length} steps, cost ${reference.cost}, dig=${reference.needsDigging}, place=${reference.needsPlacing} ${write?'written':'MATCH'}`);
  }
  console.log(`${write?'WROTE':'PASS'} ${worlds.length}/${worlds.length} reference paths; all replayed under the pinned movement policy`);
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch(e) {console.error(e.message);process.exitCode=1;}
}
