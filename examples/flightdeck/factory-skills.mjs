// Thin Minecraft target adapter. Synthesis, validation, repair and trial are Coglet's.
import { createHash } from 'node:crypto';
import { synthesizeTargetSkill, trialSkill } from '../coglet-companion/.source/coglet/sdk/factory-runtime/index.mjs';
export const canonical = v => JSON.stringify(v, (_, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k,x[k]])) : x);
export const hash = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
export async function generateSkill(port, ticket, details, catalog, grounding = {}) {
  const targetProfile = minecraftTarget();
  const skill_name = String(details.requested_capability ?? 'minecraft_skill').toLowerCase()
    .replace(/[^a-z_]/g,'_').replace(/^learned_/, '').slice(0,40) || 'minecraft_skill';
  const result = await synthesizeTargetSkill({port,ticket,targetProfile,
    request:{ticket,skill_name,goal:JSON.stringify({request:details,grounding}).slice(0,1024),expires_at:86_400_000_000},
    trial:artifact => trialSkill(artifact,{primitives:targetProfile.primitives,
      initialState:minecraftState(grounding.observation_wire_json ?? grounding,grounding.play_profile),
      maxActs:artifact.max_trial_steps,timeoutMs:100,params:{}})});
  return result.patch;
}
// Minecraft-specific documentation only. Synthesis, validation and execution belong to coglet.
const xyz = { x: { type: 'integer' }, y: { type: 'integer' }, z: { type: 'integer' } };
const schema = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, ...(required.length ? {required} : {}) });
const int = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const area = { ...xyz, x2: { type: 'integer' }, y2: { type: 'integer' }, z2: { type: 'integer' } };
const docs = {
  'mc.follow': ['Follow owner or visible entity in <=5s slices; loop with live state until abort. Never resume after preemption.', schema({ dist: int(2, 8), seconds: int(1, 5), entity: { type: 'string' } }, ['dist', 'seconds'])],
  'mc.goto': ['Move to grounded coordinates/entity. Compose Allay jumps/dances/orbits from live pos, never invented origin. For vertical bounces use r:1 and fixed low/high waypoints at least 4 blocks apart (e.g. grounded y to y+4), giving >=2 blocks of real vertical travel after arrival tolerance. Keep x/z fixed during each bounce, alternate high then low once per cycle, and verify live pos/receipt evidence after every leg. Arrival spheres must not overlap: separation must exceed the sum of radii; y+2/y with r:1 can both arrive without moving. Ground the low waypoint above confirmed floor; never target inside terrain.', schema({ ...xyz, r: int(1, 8), entity: { type: 'string' } })],
  'mc.place': ['Place a block at an integer cell; adapter checks reach/support/stock/claim.', schema({ ...xyz, block: { type: 'string' }, face: { type: 'string' } }, ['x', 'y', 'z', 'block'])],
  'mc.fill_area': ['Fill inclusive bounds; optional hollow. Respect body caps/stock.', schema({ ...area, block: { type: 'string' }, hollow: { type: 'boolean' } }, [...Object.keys(area), 'block'])],
  'mc.clear_area': ['Clear above confirmed floor_y; query ground, preserve terrain. Optional material filter blocks.', schema({ ...area, blocks: { type: 'array', items: { type: 'string' } }, floor_y: { type: 'integer' } }, [...Object.keys(area), 'floor_y'])],
  'mc.dig': ['Dig visible claimed cell; expectedBlock guards stale state. Never dig support/foreign cells.', schema({ ...xyz, expectedBlock: { type: 'string' } }, Object.keys(xyz))],
  'mc.query': ['Read authorized nearby state; inspect receipts. Ground/structure grants no modification authority.', schema({ what: { type: 'string', enum: ['inventory', 'nearest_blocks', 'entities', 'clear_path', 'ground', 'owner'] } }, ['what'])],
  'mc.stop': ['Stop the helper. This terminates the current script; do not dispatch further work.', schema({})],
};
export function minecraftTarget(advertised = Object.keys(docs)) {
  return {
    runtime_target: 'js-sandbox-v1',
    target_docs: `async function run(ctx,params); await ctx.act(op,args) returns receipts; ctx.state() is live; ctx.signal cancels. No I/O/timers. Check receipts; never retry uncertainty. Adapter checks custody/claims/reach/visibility/stock/kill/presence each act. Integer cells, fractional pos. Query ground; clear from confirmed floor_y+1, never lower it. Memory grants no authority. New requests retire loops.`,
    state_schema: schema({
      pos: { description: 'Live fractional helper {x,y,z}, if known.' },
      owner: { description: 'Authenticated player/online/pos/stop_epoch/presence; absent=no authority.' },
      hp: { description: 'Current helper health, if advertised.' },
      inventory: { description: 'Observed inventory, not reservation.' },
      gaze: { description: 'Live owner pointing; no x-ray authority.' },
      playProfile: { type: 'string', description: 'Body play profile; creative is not survival stock.' },
    }),
    primitives: Object.fromEntries(Object.entries(docs).filter(([name]) => advertised.includes(name)).map(([name, [description, args_schema]]) => [name, { description, args_schema }])),
    limits: { max_code_bytes: 16384, max_trial_steps: 64 },
  };
}
export function minecraftState(wire, playProfile) {
  const parsed = typeof wire === 'string' ? JSON.parse(wire) : wire;
  const data = parsed?.params?.data ?? parsed ?? {};
  return structuredClone({ pos: data.pos, owner: data.owner, hp: data.hp,
    inventory: data.inventory, gaze: data.gaze ?? data.owner?.gaze, playProfile });
}
export function scriptMetadata(skill) {
  const {id,description,params_schema,target,digest} = skill;
  return {kind:'script',id,description,params_schema,target,digest};
}
// Predict installation only, not unobserved Minecraft world effects.
export function installationPrediction(skill) {
  return {policy_version:hash(skill),within_steps:1,max_surprise_rate:0,expect:[{
    id:'installed-recipe',start:'TryStart',when:[],within_steps:1,unless_changed:[],
    expect:[{reading:{field:'installed-recipe',pointer:'/files/~1data~1factory-install.json'},op:'Equals',
      value:Buffer.from(canonical(skill)).toString('hex')}]}]};
}
