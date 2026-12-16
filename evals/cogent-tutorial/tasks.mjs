// Tutorial subset ported from coworld-minecraft-api/evals/tasks.mjs.
// Reference CraftMax flat fixture: stone surface y=77; feet y=78.
export const ARENA = Object.freeze({
  spawn: {x:0.5,y:78,z:0.5}, gold: {x:5,y:78,z:9},
  trees: [{x:-6,z:10},{x:-1,z:14},{x:-10,z:15}]
});
export const TASKS = Object.freeze([
  {id:'join', seconds:30, instruction:'Join the server as TutorialCogent.'},
  {id:'walk-to-marker', seconds:45, instruction:'Stand within two blocks of the gold block at 5,78,9.'},
  {id:'gather-logs', seconds:90, instruction:'Gather at least three oak logs from the three oak trees.'},
  {id:'craft-table', seconds:45, instruction:'Craft a crafting table and keep it in your inventory.'}
]);
export function arenaCommands() {
  const y=ARENA.spawn.y;
  return [
    'forceload add -32 -32 31 31', 'fill -24 77 -24 24 77 24 stone',
    'fill -24 78 -24 24 89 24 air', 'setworldspawn 0 78 0',
    'gamerule respawn_radius 0', 'gamerule advance_time false',
    'gamerule advance_weather false', 'gamerule spawn_mobs false',
    'time set noon', 'weather clear', 'setblock 5 78 9 minecraft:gold_block',
    ...ARENA.trees.flatMap(({x,z})=>[
      `fill ${x} ${y} ${z} ${x} ${y+4} ${z} minecraft:oak_log`,
      `fill ${x-2} ${y+3} ${z-2} ${x+2} ${y+4} ${z+2} minecraft:oak_leaves[persistent=true] keep`,
      `fill ${x-1} ${y+5} ${z-1} ${x+1} ${y+5} ${z+1} minecraft:oak_leaves[persistent=true] keep`
    ])
  ];
}
export function itemCount(reply) {
  if (/^Test failed\b/.test(reply)) return 0;
  const m=/^Test passed\. Count: (\d+)\s*$/.exec(reply);
  return m ? Number(m[1]) : null;
}
export async function checkTask(id, command, name='TutorialCogent') {
  if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) throw new Error('invalid cogent name');
  if (id==='join') {
    const reply=await command('list');
    const names=/players online:\s*(.*)$/s.exec(reply)?.[1].split(',').map(s=>s.trim()) ?? [];
    return {pass:names.includes(name), detail:names.includes(name)?'body is online':'body is absent'};
  }
  if (id==='walk-to-marker') {
    const reply=await command(`data get entity ${name} Pos`);
    const m=/\[(-?[\d.eE+]+)d,\s*(-?[\d.eE+]+)d,\s*(-?[\d.eE+]+)d\]/.exec(reply);
    const p=m?.slice(1).map(Number);
    const distance=p?.every(Number.isFinite)?Math.hypot(p[0]-5.5,p[1]-78.5,p[2]-9.5):null;
    return {pass:distance!==null && distance<=2, detail:distance===null?'position unavailable':`${distance.toFixed(2)} blocks away`, metrics:{blocks_away:distance}};
  }
  const item=id==='gather-logs'?'oak_log':id==='craft-table'?'crafting_table':null;
  if (!item) throw new Error('unknown task');
  const count=itemCount(await command(`execute if items entity ${name} container.* minecraft:${item}`));
  const wanted=id==='gather-logs'?3:1;
  return {pass:count!==null && count>=wanted, detail:count===null?'inventory unavailable':`holds ${count}/${wanted} ${item}`, metrics:{held:count}};
}
