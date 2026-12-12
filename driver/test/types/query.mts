// Compile-only under --strict against both generated protocol declarations.
import type {OpArgsMap, OpDoneEvidenceMap} from '../../src/protocol.d.ts';

type Args = OpArgsMap['mc.query'];
type Evidence = OpDoneEvidenceMap['mc.query'];
const seed = {x: 1, y: 80, z: 2};
const inventory: Args = {what: 'inventory'};
const structure: Args = {what: 'structure', seed, floor_y: 79};
const inventoryEvidence: Evidence = {what: 'inventory', inventory: []};
const groundEvidence: Evidence = {what: 'ground', ground: null};
const structureEvidence: Evidence = {what: 'structure', found: false, bounds: null, block_count: 0, truncated: false, materials: [], roof_y: null};
const legacyScan: Args = {what: 'nearest_blocks'};
const propertyScan: Args = {what: 'nearest_blocks', include_state: true};
const propertyEvidence: Evidence = {what: 'nearest_blocks', blocks: [{pos: seed, block: 'minecraft:oak_log', state: 'minecraft:oak_log[axis=x]'}]};
void [inventory, structure, inventoryEvidence, groundEvidence, structureEvidence, legacyScan, propertyScan, propertyEvidence];

// @ts-expect-error include_state is only valid for nearest_blocks
const inventoryState: Args = {what: 'inventory', include_state: false};
// @ts-expect-error include_state is also forbidden on structure
const structureState: Args = {what: 'structure', seed, include_state: true};
// @ts-expect-error include_state must be boolean
const scanString: Args = {what: 'nearest_blocks', include_state: 'true'};

// @ts-expect-error seed is only valid for structure queries
const inventorySeed: Args = {what: 'inventory', seed};
// @ts-expect-error floor_y is only valid for structure queries
const inventoryFloor: Args = {what: 'inventory', floor_y: 79};
// @ts-expect-error non-structure variants also forbid seed
const groundSeed: Args = {what: 'ground', seed};
// @ts-expect-error non-structure variants also forbid floor_y
const ownerFloor: Args = {what: 'owner', floor_y: 79};
// @ts-expect-error inventory evidence cannot contain another variant's blocks
const inventoryBlocks: Evidence = {what: 'inventory', inventory: [], blocks: []};
// @ts-expect-error inventory evidence cannot contain structure fields
const inventoryStructure: Evidence = {what: 'inventory', inventory: [], found: false};
// @ts-expect-error structure evidence cannot contain inventory
const structureInventory: Evidence = {...structureEvidence, inventory: []};
// @ts-expect-error ground evidence cannot contain inventory
const groundInventory: Evidence = {what: 'ground', ground: null, inventory: []};
