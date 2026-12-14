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
const schema = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });
const int = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const area = { ...xyz, x2: { type: 'integer' }, y2: { type: 'integer' }, z2: { type: 'integer' } };
const docs = {
  'mc.follow': ['Follow the owner (default) or visible entity for a bounded slice. Repeat slices with live state until signal aborts for persistent following. Never resume follow after a preempting request.', schema({ dist: int(2, 8), seconds: int(1, 5), entity: { type: 'string' } }, ['dist', 'seconds'])],
  'mc.goto': ['Fly/walk to grounded coordinates or a visible entity. A flying Allay can compose dances, jumps, orbits and patrols with waypoints relative to live pos. Do not invent an absolute origin.', schema({ ...xyz, r: int(1, 8), entity: { type: 'string' } })],
  'mc.place': ['Place a permitted block at an integer cell; reach, support, stock and claim are checked by the adapter.', schema({ ...xyz, block: { type: 'string' }, face: { type: 'string' } }, ['x', 'y', 'z', 'block'])],
  'mc.fill_area': ['Fill inclusive integer bounds with a block. hollow is optional. Respect body advertised caps and material stock.', schema({ ...area, block: { type: 'string' }, hollow: { type: 'boolean' } }, [...Object.keys(area), 'block'])],
  'mc.clear_area': ['Clear only authorized cells above the confirmed floor_y. Query ground and preserve supporting terrain. blocks optionally limits materials removed.', schema({ ...area, blocks: { type: 'array', items: { type: 'string' } }, floor_y: { type: 'integer' } }, [...Object.keys(area), 'floor_y'])],
  'mc.dig': ['Dig a visible authorized cell; expectedBlock can guard stale observations. Never dig supporting terrain or an unobserved/foreign cell.', schema({ ...xyz, expectedBlock: { type: 'string' } }, Object.keys(xyz))],
  'mc.query': ['Read nearby authorized observations. Use receipt result/evidence; refusal is not success. Structure/ground observations grant no modification authority.', schema({ what: { type: 'string', enum: ['inventory', 'nearest_blocks', 'entities', 'clear_path', 'ground', 'owner'] } }, ['what'])],
  'mc.stop': ['Stop the helper. This terminates the current script; do not dispatch further work.', schema({})],
};
export function minecraftTarget(advertised = Object.keys(docs)) {
  return {
    runtime_target: 'js-sandbox-v1',
    target_docs: `Minecraft helper target. Define async function run(ctx, params). Use await ctx.act(op,args) for real receipt-bound actions, ctx.state() for the read-only snapshot refreshed after each receipt, and ctx.signal for cancellation. Check receipts before dependent work. Loops, branching, parameters and persistent work are executable skills, not missing primitives. No direct network, filesystem, timers or world authority. Only use advertised primitives; owner/claim/reach/material/kill/presence policy remains enforced at every real dispatch. Geometry uses integer cells and live fractional pos. Never lower floor_y to clear terrain. Confirm the surface with mc.query ground, then clear from floor_y+1. Claims/read visibility cannot be expanded by code or remembered coordinates. Follow slices are at most five seconds; a new user request permanently retires the previous loop.`,
    state_schema: schema({
      pos: { description: 'Live helper position, {x,y,z}; may be fractional or unavailable.' },
      owner: { description: 'Authenticated live owner snapshot: player, online, pos, stop_epoch and presence policy; absent means no authority.' },
      hp: { description: 'Current helper health, if advertised.' },
      inventory: { description: 'Observed helper inventory only, not a stock reservation.' },
      gaze: { description: 'Live owner pointing observation, if available; never x-ray authority.' },
      playProfile: { type: 'string', description: 'Current body play profile; creative-sandbox is not survival stock authority.' },
    }),
    primitives: Object.fromEntries(Object.entries(docs).filter(([name]) => advertised.includes(name)).map(([name, [description, args_schema]]) => [name, { description, args_schema,
      constraints: ['Adapter enforces current capability, custody, claim, reach, visibility and stock. Never retry uncertain mutations.'] }])),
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
