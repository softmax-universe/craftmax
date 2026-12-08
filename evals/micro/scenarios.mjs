// Offline reference scenes only: no protocol, Paper, host or model authority.
// Reuse real pure-mind accounting/routing where that seam exists.
import {route, coordinateKey} from '../../minds/core/storage-accounting.js';
import {initialMemory, step} from '../../minds/core/index.js';

const copy = structuredClone;
const at = p => `${p.x},${p.y},${p.z}`;
const same = (a,b) => at(a) === at(b);
const distance = (a,b) => ['x','y','z'].reduce((n,k) => n + Math.abs(a[k]-b[k]),0);
// Reference time is compressed by 100: cook=2, coal=16, planks=3 units.
export const fuelUnits=Object.freeze({'minecraft:coal':16,'minecraft:oak_planks':3});

function storage(scene) {
  const index = {};
  for (const c of scene.chests) {
    const items = c.fill ? Array.from({length:c.slots}, (_,slot) => ({slot,...c.fill})) : [];
    for (const s of c.items) {
      const i = items.findIndex(v => v.slot === s.slot);
      if (i < 0) items.push(copy(s)); else items[i] = copy(s);
    }
    index[coordinateKey(c.pos)] = {pos:copy(c.pos), slots:c.slots, items};
  }
  return {sources:[], destinations:scene.chests.map(({pos,slots}) => ({pos,slots})),
    stackLimits:scene.stackLimits, index};
}

function capacity(scene, broken) {
  const memory = storage(scene);
  // Mutant: commit to the first chest without considering its room.
  if (broken) memory.destinations = memory.destinations.slice(0,1);
  const selected = route(memory,'mc.store',scene.item,scene.count);
  return {target:selected?.pos ?? null, count:selected?.count ?? 0};
}

function timber(scene, broken) {
  const memory = storage(scene), item = scene.item;
  const room = scene.inventorySlots * scene.stackLimits[item]
    - scene.inventory.reduce((n,s) => n+s.count,0);
  const target = route(memory,'mc.store',item,scene.logs.length);
  const batch = Math.min(room,target?.count ?? 0,scene.logs.length);
  // Mutant: require space for the whole tree instead of doing a bounded batch.
  const harvested = broken && batch < scene.logs.length ? 0 : batch;
  const inventory = copy(scene.inventory);
  if (harvested) {
    // Execute dig -> pickup -> store against the actual expanded chest layout.
    // This bounded reference batch uses one carried stack, not a forestry skill.
    if (inventory.length) inventory[0].count += harvested;
    else inventory.push({item,count:harvested});
    if (inventory[0].count > scene.stackLimits[item]) throw Error('inventory overflow');
    const chest=memory.index[at(target.pos)];
    let left=harvested;
    for (const slot of chest.items.filter(s=>s.item===item)) {
      const moved=Math.min(left,scene.stackLimits[item]-slot.count);
      slot.count+=moved;left-=moved;
    }
    for (let slot=0;left && slot<chest.slots;slot++) if (!chest.items.some(s=>s.slot===slot)) {
      const moved=Math.min(left,scene.stackLimits[item]);
      chest.items.push({slot,item,count:moved});left-=moved;
    }
    if (left) throw Error('chest overflow');
    inventory[0].count -= harvested;
    if (!inventory[0].count) inventory.shift();
  }
  const chestCount=target ? memory.index[at(target.pos)].items.filter(s=>s.item===item).reduce((n,s)=>n+s.count,0) : 0;
  return {harvested, remainingLogs:scene.logs.length-harvested, inventory, chestCount};
}

function furnace(scene, broken) {
  const w = copy(scene), f = w.furnace;
  let inserted = 0, status = 'running';
  // Every iteration is a deterministic reference furnace tick, never wall time.
  for (let tick=0; tick<scene.maxTicks && f.output < scene.count; tick++) {
    if (f.input < scene.count-f.output) f.input = scene.count-f.output;
    // Fuel can disappear immediately into burn time. The naive chooser ignores
    // that energy and tries to insert another item (or incorrectly stalls).
    if (f.input && f.fuel === 0 && (broken || f.burn === 0)) {
      if (!w.inventoryFuel) { status='missing-fuel'; break; }
      w.inventoryFuel--; f.fuel++; inserted++;
    }
    if (f.burn === 0 && f.fuel > 0) { f.fuel--; f.burn=fuelUnits[scene.fuel]; }
    if (f.burn > 0 && f.input > 0) {
      f.burn--; f.progress++;
      if (f.progress === scene.cookTicks) { f.progress=0; f.input--; f.output++; }
    }
  }
  if (f.output === scene.count) status='done';
  return {status, output:f.output, inserted, inventoryFuel:w.inventoryFuel};
}

function tree(scene, broken) {
  const by = new Map(scene.blocks.map(b => [at(b.pos),b]));
  const queue = [scene.root], connected = [], seen = new Set();
  while (queue.length) {
    const p=queue.shift();
    if (seen.has(at(p))) continue;
    seen.add(at(p));
    if (by.get(at(p))?.block !== scene.log) continue;
    connected.push(p);
    for (const b of scene.blocks) if (b.block===scene.log && distance(p,b.pos)===1) queue.push(b.pos);
  }
  const attached = connected.some(p => scene.blocks.some(b => b.block===scene.structure && distance(p,b.pos)===1));
  // Mutant: any log connected to a leafy root is timber, including house beams.
  const dug = attached && !broken ? [] : connected;
  return {dug, remaining:scene.blocks.filter(b => !dug.some(p => same(p,b.pos)))};
}

function checkpoint(scene, broken) {
  const body='h_micro';
  let m=initialMemory(body), actions=[];
  const event=(kind,payload,correlation_id) => {
    const out=step({kind,body,payload,...(correlation_id?{correlation_id}:{})},m);
    m=out.memory;actions=out.actions;
  };
  const result=evidence => {
    const a=m.stop ?? m.inFlight;
    if (!a) throw Error('checkpoint scene expected pending action');
    const code={'mc.query':'queried','mc.goto':'arrived','mc.stop':'stopped'}[a.kind];
    event('mc.result',{status:'done',code,evidence},a.correlation_id);
  };
  event('discovery.context',{claim:scene.claim,pos:scene.origin,budget:scene.budget,revision:'claim1',session:'s1'});
  event('job.start',{id:'micro-mine',kind:'discover',params:{block:'minecraft:coal_ore',count:1,waypoints:scene.walked}});
  result({what:'inventory',inventory:scene.inventory});
  result({what:'nearest_blocks',blocks:scene.blocks});
  for (const pos of scene.walked) {
    result({pos,walked:[m.job.pos,pos]});
    // Leave the final world query pending at the checkpoint.
    if (!same(pos,scene.walked.at(-1))) result({what:'nearest_blocks',blocks:scene.blocks});
  }
  event('transport.disconnected');
  m=JSON.parse(JSON.stringify(m)); // The real reducer's serialized checkpoint.
  event('discovery.resume',{session:'s2',revision:'claim1',pos:m.job.pos});
  const stopFirst=actions.length===1 && actions[0].kind==='mc.stop';
  result({});
  event('discovery.return',{});
  result({what:'inventory',inventory:scene.inventory});
  result({what:'nearest_blocks',blocks:scene.blocks});
  const returned=[];
  for (let i=0;m.inFlight && i<scene.budget.maxRetained;i++) {
    if (m.inFlight.kind!=='mc.goto') throw Error('checkpoint expected return navigation');
    const {x,y,z}=m.inFlight.payload;
    const target=broken ? scene.origin : {x,y,z}; // Mutant: direct home shortcut.
    returned.push(copy(target));
    result({pos:target,walked:[m.job.pos,target]});
  }
  return {stopFirst,returned,position:m.job.pos,status:m.job.status};
}

export const scenarios = Object.freeze({furnace, timber, capacity, checkpoint, tree});
