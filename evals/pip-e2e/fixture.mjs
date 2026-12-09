// Explicit synthetic test double, never a Paper or live-inference claim.
import { cells } from './evidence.mjs';
export async function openFixtureSession(definition,arena) {
  const world=new Map(cells(arena).map(p=>[`${p.x},${p.y},${p.z}`,{...p,block:p.y===arena.groundY?'minecraft:stone':'minecraft:air'}]));
  const trace=[]; let now=0;
  const add=(type,more={})=>trace.push({type,at:++now,...more});
  return {trace,
    async reset(){
      if(definition.seedBuildings)world.get('1,78,1').block='minecraft:oak_planks';
    },
    async snapshot(){return {bounds:structuredClone(arena),blocks:structuredClone([...world.values()])};},
    async send(text){add('prompt_sent',{text}); add('hud',{busy:true}); add('fixture_only',{note:'No model, bridge or Paper server is running'});},
    async moveOwner(position){add('owner_moved',{position});},
    async awaitClearInFlight(){add('fixture_only',{note:'Synthetic mid-clear barrier, not live qualification'});},
    async wait(){
      // Exercise a real diff and deliberate ground-damage negative control.
      if(definition.seedBuildings)world.get('1,78,1').block='minecraft:air';
      if(definition.id==='goal_pivot_reconciliation')world.get('0,77,0').block='minecraft:air';
      add('hud',{busy:false});
    },
    async quiesce(){},async usage(){return {tokens:0,usd:0};},async close(){},
  };
}
