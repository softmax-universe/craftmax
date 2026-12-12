// Explicit snapshots for offline planner/controller/recording-endpoint tests.
export function snapshotsFor(cells,{ground=true,revision='v1',origin={x:0,y:78,z:0}}={}) {
  const map=new Map();
  for(const p of cells)for(const [x,y,z] of [[0,0,0],[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]) {
    const q={x:p.x+x,y:p.y+y,z:p.z+z};
    map.set(`${q.x},${q.y},${q.z}`,{...q,block:ground&&q.y===77?'minecraft:stone':'minecraft:air'});
  }
  return {design:{revision,origin},survey:{revision:'survey-1',fresh:true,cells:[...map.values()]},
    claim:{revision:'claim-1',fresh:true},stock:{revision:'stock-1',fresh:true,items:[{item:'minecraft:oak_planks',count:4096}]}};
}
