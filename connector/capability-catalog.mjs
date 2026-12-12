// App-owned capability schemas and guidance shared by native hosts. No relay transport.
import {AreaClears,clearActuator,clearSensor,supportsClear} from './area-clear.mjs';
import {CreativeBuilds,buildActuator,buildSensor,supportsBuild} from './creative-build.mjs';
import {previewApproval} from './creative-preview.mjs';
import { createHash } from 'node:crypto';
import { schemas, opNames, actionSchema, eventSchema, validateParams } from '../driver/src/schema.mjs';

import { recipeArgs, queryRecipe } from './recipes.mjs';
import {GroundingCommands,groundingActuator} from './owner-grounding.mjs';
import { ownerPreemptionGuide } from './owner-preemption.mjs';
import { workContinuationGuide } from './work-continuation.mjs';
import {classifyRequest} from '../skills/cogent/gap-classifier.mjs';
import {skillActuator} from './skill-controller.mjs';
import {skillBuildActuator} from './skill-build-profile.mjs';

export const factoryTicketActuator = {name:'factory_ticket',
  description:'When a requested task needs a missing Adapter primitive, call this instead of refusing or listing limitations. Supply the required mc.* operations (not guesses about tools). The host checks live capabilities and persists missing primitives in Factory. Reply concisely with the returned face_text only; never claim filing if this call fails. This does not implement or admit a builder.',
  args:{type:'object',additionalProperties:false,required:['body','required_ops'],properties:{
    body:{type:'string'},required_ops:{type:'array',minItems:1,maxItems:16,uniqueItems:true,items:{type:'string',pattern:'^mc\\.[a-z][a-z0-9_]{0,79}$'}}}}};
export function fileCapabilityGap({connector,bodies,body,owner,store}, input) {
  if(!object(input)||Object.keys(input).some(k=>!['body','required_ops'].includes(k))||input.body!==body||
    !Array.isArray(input.required_ops)||input.required_ops.length<1||input.required_ops.length>16||
    input.required_ops.some(op=>typeof op!=='string'||!/^mc\.[a-z][a-z0-9_]{0,79}$/.test(op))) throw refusal('invalid');
  const route=connector.routes.get(body);
  if(!route||bodies.get(body)?.owner?.player!==owner)throw refusal('closed');
  const gap=classifyRequest({request:{requiredOps:input.required_ops},advertisedOps:route.capabilities.ops});
  if(gap.kind!=='missing_capability')return {kind:gap.kind,filed:false,face_text:'Those operations are available; I need a verified strategy, not a new Adapter capability.'};
  const receipts=gap.missingOps.map(op=>store.record({owner,body,op,code:'not_advertised'}));
  return {kind:gap.kind,filed:true,tickets:receipts.map(r=>r.ticket),
    face_text:`I don't have ${gap.missingOps.join(', ')} yet — I filed a Factory ticket to add it.`};
}
import { playProfile, playProfiles, playProfileGuide } from './play-profile.mjs';
import {bindWorldMemory,buildLandmarkOutcome,remember,rememberActuator,memoryGuide,blackboardSchema,namedActionSchema,takeLandmark} from './world-memory-bridge.mjs';

export const toolName = name => name.replaceAll('.', '_');
const events = ['mc.heard', 'menu.chosen', 'villager.clicked', 'body.appeared', 'body.gone'];
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const refusal = code => Object.assign(new Error(code), { code });

// App-owned operational context: consumers need no Minecraft standing prompt.
export const discoveryGuide = 'Never guess body or player IDs. Discover live bodies from mc_state / body_appeared, or pull mc_bodies only if advertised. Use the observed h_... body ID and its owner.player p_... ID from mc_state data.owner.player, body_appeared or mc_bodies, not display names or account UUIDs. mc_state supplies the authoritative owner player ID alongside owner presence/position. Ask for clarification if body or owner selection is ambiguous.';
export const stateGuide = 'Subscribe to mc_state for live state. Treat mc_state as subscribe-only unless this hello explicitly advertises pull; an advertised pull reads cached state, not a fresh world query. Use pull mc_query with {body, deadline_s, args: {what: "inventory"}} for an inventory query; mc_query is a pull sensor, not an actuator.';
export const clearGuide = 'For "clear the structures", preserve the ground, not all matching stone. First pull mc_query with {body, deadline_s: 10, args: {what: "ground"}} from an open ground column next to the structures. ground.pos.y is a local support block Y, not feet Y or a terrain classifier: a roof is a roof, and null means unknown. Confirm the surface against visible neighbouring floor cells. Never ask the player for numeric corner coordinates or numeric floor_y. Resolve the target from OwnerSnapshot pose/gaze, fly to the target area using advertised mc_goto within claim/reach limits, and use mc_query structure with the looked-at seed and confirmed floor_y to identify the full structure boundary, plus ground observations for the protected surface. If unknown, on a roof, or uneven, inspect adjacent open ground before clearing; if still uncertain, do not clear. If multiple structures remain plausible, ask in plain visual/spatial terms, for example "the stone cathedral or the wooden horse?", never for numbers. Set floor_y to that confirmed surface Y and the box bottom to surface+1. Keep that floor fixed throughout all chunks of the same clearing job; never lower it as the helper descends. Example confirmed ground Y=76: {x:1,y:77,z:1,x2:3,y2:79,z2:3,floor_y:76}. Every cell at or below floor_y is excluded by the adapter, even if the box accidentally overlaps it. Use at most 96 cells in the original box per action. Do not substitute mc_collect or unbounded mc_dig to clear structures; ground excavation requires explicit owner intent and a separately confirmed lower bound. Verify all structure cells are air and the floor unchanged; terminal receipts cover only eligible cells and are not proof about omitted cells.';
export const structureGuide = 'For "remove the roof", "demolish this building" or "make it bigger", first pull mc_query with {body, deadline_s: 10, args: {what: "structure", seed: {x, y, z}, floor_y}} using the command owner_snapshot.looking_at coordinates and a confirmed ground Y. This finds connected building bounds beyond the 16-block scan in one call, without flying around blindly. Omitted seed uses fresh owner pointing, then nearest solid; explicit seed preserves the command target. Omitted floor uses a terrain-material heuristic, not confirmed ground: inspect adjacent open ground and pass floor_y before destructive planning. Read found, bounds.min/max, block_count, materials, roof_y and truncated. If found is false or truncated is true, bounds are not a complete building: inspect the boundary or ask a visual clarification, never demolish an assumed whole box. roof_y is only the highest connected solid layer, not proof that every cell there is roof. Connected interiors and attached structures may be included; the summary grants no sight, reach, block allowlist or modification authority. Plan only the requested roof/building, preserve the confirmed floor and inspect actual action receipts.';
export const followGuide = 'mc_follow action args are {entity?, player?, dist, seconds}, not duration_s: choose at most one observed entity or player ID; omit both to follow this body\'s owner. mc_state entities and mc_query entities include entity IDs and custom name (for example [AI] Dot); use these names to recognize helpers, never invent IDs. mc_goto accepts coordinates or entity/player; omit all targets to come to the owner. r is arrival tolerance, not a travel-distance cap; use one long-range goto for an observed landmark in creative-sandbox. Host work, world and roam restrictions still apply. dist is 2..8 blocks, seconds is 1..60. Set deadline_s >= seconds (maximum 60); the default 30 is insufficient for longer follows. wait_for: "started" returns a matching task observation (source: "observation", status: "started"), not completion. The default wait_for: "completed" waits for the terminal Connector outcome; inspect source and result.status/code. Use mc_stop with args: {} to stop, not another follow or a replay.';
export const buildGuide = 'mc_fill_area, mc_blueprint and mc_clear_area each act on one axis-aligned box of at most 96 cells; there is no shape or likeness primitive. Before building a requested figure (an animal, statue or object), write a part plan in world coordinates: name each part, its box corners and block, and check the parts read as the figure. A four-legged animal is longer than it is tall along x or z: a horizontal body box raised on four one-block legs at its corners, with a smaller head box at one end of the body, offset forward and at or above body height. Use different blocks for distinct features where the requested look needs them. Build parts bottom-up as separate actions. Any part whose receipt is not done, or which reports skipped cells, leaves the figure incomplete: report which parts were built and which failed from the receipts, and never describe the result as the requested figure unless every planned part succeeded.';
export const replyGuide = 'mc_reply action args are {text}: it speaks one line in Minecraft chat to the selected body\'s owner, distinct from host conversation messages. Host-pinned chat delivery may also render conversation messages to its pinned owner; do not duplicate a delivery via both paths. OwnerTextGate and moderation may suppress, drop or rewrite text; never bypass them. Report only the adapter receipt\'s result.evidence.shown and result.evidence.moderation (passed or rewritten), not the requested text as if shown. Local dispositions are not adapter receipts; uncertain actions or chat must not be replayed.';
export const groundingGuide = 'Ground every owner command using its adapter-captured context.owner_snapshot (version 1), not a guessed pose or a later cached mc_state.owner.snapshot. The snapshot has pos, yaw/pitch, look vector, looking_at {x,y,z,block,face,distance} or null, entity {id,type,distance} or null, and under_feet. Resolve this/that/it to the looked-at block or nearer entity as appropriate to the requested operation; if the kind or reference is ambiguous, ask one question instead of acting. Here means the owner position, or the looked-at ground when the owner is pointing there; there means the looked-at block. For placement on/top of that, use the face-adjacent cell (up y+1, down y-1, east x+1, west x-1, south z+1, north z-1); an explicitly requested top uses the up face, and ask if the observed face conflicts with the request. For clear this, resolve the structure containing the looked-at block above ground from OwnerSnapshot, fly to the target area and use mc_query structure with the looked-at seed and ground observations to determine its full extent and floor_y internally; never clear the ground or infer a whole claim box. Never ask the player for numeric (x, y, z) corner coordinates or numeric floor_y for any command. If multiple structures remain ambiguous, ask in plain visual/spatial terms (the stone cathedral or the wooden horse?), not numbers. When advertised, act mc_grounding with the current context.command_id and selection block, entity, owner, adjacent or ask to state the resolved target or ask through the intact text gate. This emits reviewed host wording from the authenticated snapshot, not arbitrary model prose or a success claim. Do not duplicate its shown line through mc_reply. If the selected entity makes a block reference ambiguous, use ask. Otherwise state the resolved target in your reply, including its block type and coordinates (for example the oak log at -112 77 -46), or entity type and observed distance; entity coordinates are not supplied and must not be invented, and contact-like entity IDs remain in tool context rather than chat, and distinguish planned work from receipt-proven success. If nothing is targeted for a target-dependent command, or the command-time snapshot is absent, ask instead of guessing; do not substitute a later gaze. mc_state.owner.snapshot is useful observation, not command-time evidence. Pull mc_query with {body,deadline_s:10,args:{what:"owner"}} only for a new explicit observation. Owner pose is private to this helper and is not a delegated capability. Ordinary claim, capability, material, reach, protection and receipt rules still apply.';
export const conciseReplyGuide = 'All Cogent replies, including typed chat, should be pithy by default. The Speaker FastLoop should use one short, natural sentence (about 10-25 words) for normal acknowledgements or updates, and at most two short sentences for necessary clarifications. Give a direct acknowledgement plus the action or clarification, without repeating the full plan. Drop boilerplate such as "I will report what succeeds or fails" and "Nothing is built yet". Never ask for numeric coordinates; use observed world/gaze context or a natural location clarification. Keep internal task IDs in tool context rather than user-facing prose. Report uncertainty, refusals and receipt-confirmed outcomes honestly; brevity never grants action authority or proves completion.';
export const companionReplyGuide = 'For every player chat turn, typed or voice, speak as their companion in first person: "I\'m here", not "Pip reached you". Use one short natural sentence (about 5-18 words) for normal acknowledgements or updates, at most two short sentences for necessary clarifications; give more detail only when asked. Keep job/task IDs (including hex IDs), adapter, receipt, goal, builder task, floor_y and raw (x, y, z) coordinates in tool context, never player-facing chat unless the player explicitly asks for coordinates or debug info. Never ask for numeric floor Y, a Y level or corner coordinates; use observed world/gaze context. Resolve targets internally: these chat rules override older guidance asking you to echo target coordinates. Describe targets visually; do not use coordinate-rendering mc_grounding selections unless the player explicitly requests coordinates or debug info. Silently preserve the ground: do not say "The ground stays untouched". Drop boilerplate such as "Nothing is built yet", "Nothing will resume unless you ask" and "I\'ll report what succeeds or fails". These player-facing rules also apply when tool guidance asks you to describe cancellation or report receipts: say what I did or could not do naturally, without narrating goal/task plumbing. For "this horse", "that tower" or another object, animal or building, consider block-built structures, especially recently built ones, not just living mobs. Use recent build context and visible observations; an empty mob query does not mean the structure is absent. If genuinely ambiguous, ask visually: "The grey horse or the brown one?" For clearing, a flying helper hovering above ground.pos.y is normal, not floor ambiguity. Only for the selected body with play_profile === "creative-sandbox" and confirmed capabilities.creative === true, trust mc_query {what: "ground"} on observed flat ground and start clearing above it immediately with one short acknowledgement; do not require a region/floor/filter confirmation questionnaire. Derive bounds and block filters from observed world/gaze and recent builds, never invent them. For an unknown surface, roof, uneven terrain or genuinely ambiguous raised platform, inspect first and, only if needed, ask naturally: "Clear down to the stone floor?" Keep the protected floor fixed across chunks and respect claim, reach, capability and cancellation guards. Be honest about uncertainty, refusals and confirmed outcomes: acknowledgement is not completion, and brevity never grants action authority or permits replay.';
export const creativeClearGuide = 'For survival and public-minor, retain the default ambiguity confirmation above; never use another helper\'s creative capabilities. Only the selected creative-sandbox body may use this override. For a whole-area excavation use mc_clear ONCE with explicit inclusive min/max, preserved floor and blocks allowlist, rather than guessing hundreds of mc_clear_area boxes. Discover the body first. Poll mc_clear_status by job_id: cells_done/total is receipt-confirmed progress, not estimated time. mc_stop preempts immediately; wait for its receipt. Only done:true means the region is finished. Transport recovery inspects current cells after Stop; never replay old child IDs. Derive region and block filters from observed world/gaze or recent builds. Only for the selected body with play_profile === "creative-sandbox" and confirmed capabilities.creative === true, trust mc_query {what: "ground"} on observed flat ground and start above ground.pos.y immediately; hovering above it is normal for a flying helper, not ambiguity. Do not require a region/floor/filter confirmation questionnaire. Keep the protected floor fixed across chunks. If the surface is unknown, a roof, uneven or a genuinely ambiguous raised platform, inspect and ask only what remains unclear in plain visual terms ("Clear down to the stone floor?"), never numeric floor Y, Y levels or corner coordinates. Preserve claim, reach and capability guards; creative mode does not authorize guessing bounds or excavation below the floor.';
export const voiceReplyGuide = 'For chat turns whose context.source is "voice", the Speaker FastLoop should use one short sentence for normal replies, at most 1-2 short, natural sentences for a necessary clarification: a direct acknowledgement plus the action or clarification. No long paragraphs, lists, numeric coordinates or spoken IDs; describe locations naturally. Keep receipt uncertainty and safety clarifications honest; brevity never grants action authority or proves completion. The default concise guidance also applies to typed chat.';
const blockerGuide = 'Explain a blocked request from the selected body\'s latest observed data.task, activity.operation and actual source/status/code receipt, not a guessed mode. A non-null data.task identifies active adapter work; activity.operation, when present, correlates that exact task ID to an issued operation (for example mc.clear_area means a clear job). Briefly name the observed job and offer to cancel it before coming/following, keeping its task ID in internal tool context. If the operation is unknown, say the job is unknown; do not invent its kind or speak its task ID. A cached observation is not proof the job is still running or has completed. away_work only governs work while the owner is offline: on permits bounded offline work, not a reason an online owner cannot be reached. Never invent a setting or claim an omitted setting was observed; missing presence or an unexplained refusal means the blocker is unknown. Distinguish busy from owner_away, away_cap and no_owner_online using actual receipts. Do not stop work for a status question; after the owner accepts cancellation, require a successful terminal mc_stop receipt before replacement work and never claim cancellation from intent alone.';

export const recipeGuide = 'Pull mc_recipe with {item: "stone_bricks"} for exact vanilla 1.21.8 alternatives, yields, ingredient tags, grids and workstations; {item: "lantern", count: 12, mode: "plan"} returns a bounded from-scratch advisory chain via planCraftChain, base materials and fuel. Bare or minecraft: item IDs are accepted here only. recipe_choices maps output item to recipe ID; ingredient_choices maps tag name (without #) to one concrete member. Defaults are deterministic, not globally optimal. Query a dynamic recipe via {recipe: "armor_dye"}; component/remainder recipes cannot be plain-stack plans. No body is needed, no world query/action is sent, and server data packs may differ. Plans do not prove inventory, workstation access or execution; use fresh observations and only advertised actions, inspect real receipts, never replay uncertainty.';
export const paletteGuide = 'Building palette/material chains (survival): logs -> 4 matching planks; 6 spruce_planks -> 4 spruce_stairs; 6 oak_planks -> 3 oak_door; 4 oak_planks + 2 stick -> 3 oak_fence; 4 stone -> 4 stone_bricks (2x2); cobblestone smelts to stone, sand/red_sand smelts to glass, 6 glass -> 16 glass_pane; 8 iron_nugget + 1 torch -> 1 lantern. Tables, furnaces/fuel and stonecutters are prerequisites where the recipe says so; stonecutting often improves stair yield. Use stone_bricks for masonry, oak_planks for floors/walls, spruce_stairs for pitched roofs, glass_pane for windows, lantern for light, oak_door for entrances and oak_fence for rails. In confirmed creative mode with an advertised creative placement capability, place the final block/material directly; do not invent a survival craft prerequisite. Creative does not bypass claim, reach, capability or placement-state constraints. In survival, plan/acquire/craft then place; a recipe result is not permission or proof of a craft. Query mc_recipe rather than guess other materials or quantities.';

export const typedClearGuide = 'For a whole-area excavation use mc_clear ONCE with explicit inclusive min/max, preserved floor and blocks allowlist, rather than guessing hundreds of mc_clear_area boxes. Discover the body first. Poll mc_clear_status by job_id: cells_done/total is receipt-confirmed progress, not estimated time. mc_stop preempts immediately; wait for its receipt. Only done:true means the region is finished. Transport recovery inspects current cells after Stop; never replay old child IDs. Confirm ambiguous region/floor/filter with the owner before starting destructive work.';

export const typedBuildGuide = 'mc_build is a local typed controller job, not a server capability. Plan a figure as a voxel design. For the selected creative-sandbox body, call mc_build directly without approval or a source chest; preview/critique is optional and should be used when explicitly requested by the owner. For survival or public-minor, obtain trusted exact owner approval first; survival also requires a source chest. Pull mc_build_status with the returned job_id; only done:true verifies all cells. skipped means observed already correct, not failed placement. Report placed/skipped/refused/missing materials honestly. mc_stop cancels the job. Never infer approval or creative authority from another body.';

export const cogentGuides = Object.freeze(['CraftMax owns this hello guide and schemas; no app-specific standing instructions are required. Names replace wire dots with underscores (mc_goto = mc.goto).',
      discoveryGuide, playProfileGuide, stateGuide, groundingGuide, blockerGuide,
      'Act accepts {body, deadline_s, args} or unambiguous {body, ...actionArgs}; deadline_s defaults to 30 seconds. mc_query pull requires the full {body, deadline_s, args} envelope with no default deadline. Normalized requests must pass the strict CraftMax spec and advertised limits. Only live advertised actuators exist, and the selected body must advertise the operation.',
      followGuide, replyGuide, conciseReplyGuide, voiceReplyGuide, buildGuide, clearGuide, structureGuide, workContinuationGuide, recipeGuide, paletteGuide, ownerPreemptionGuide,
      'Chat is pinned by the host to one body and owner, never inferred from model text. Inspect source/status/code: source: "adapter" with result.status/code is a terminal adapter receipt; source: "local" or "protocol" is not world success. Reconcile uncertainty from fresh observations without replaying actions.']);

function describedArgs(schema) {
  const value = inline(schema, schema.$id);
  // Lease custody belongs to the trusted build host, not model tool arguments.
  delete value.properties.preview_lease;
  value.properties.body.description = 'Live h_... helper ID discovered from mc_state / body_appeared or advertised mc_bodies. Never guess; ask if ambiguous.';
  value.properties.deadline_s.description = 'Action deadline in seconds, maximum 60 and subject to advertised limits. For mc_follow set deadline_s >= seconds.';
  value.properties.args.description = 'Operation-specific arguments; do not mix nested args with flat action fields.';
  if (schema === actionSchema('mc.follow')) {
    const fields = value.properties.args.properties;
    fields.player.description = 'Optional observed p_... player ID, never a name or guessed ID. Omit entity and player to follow the body owner.';
    fields.entity.description = 'Optional observed e_... entity ID from mc_state.entities or mc_query entities; use custom name to recognize helpers such as [AI] Dot. Do not combine with player.';
    fields.dist.description = 'Follow distance in blocks (2..8).';
    fields.seconds.description = 'Follow duration (1..60 seconds), not duration_s. Set deadline_s >= seconds.';
  }
  if (schema === actionSchema('mc.reply')) value.properties.args.properties.text.description = 'Requested owner-only Minecraft chat line; gates/moderation may suppress or rewrite it. Only receipt evidence.shown proves displayed text.';
  return value;
}

// Self-contained schemas: the remote harness cannot resolve repository-relative refs.
function inline(value, base) {
  if (Array.isArray(value)) return value.map(v => inline(v, base));
  if (!object(value)) return value;
  if (value.$ref) {
    const url = new URL(value.$ref, base), id = url.href.split('#')[0];
    const document = [...schemas.values()].find(s => s.$id === id);
    if (!document) throw Error('unresolved schema');
    const target = url.hash.slice(1).split('/').slice(1).reduce((v, k) => v[decodeURIComponent(k).replaceAll('~1', '/').replaceAll('~0', '~')], document);
    const { $ref, ...siblings } = value;
    return { ...inline(target, id), ...inline(siblings, base) };
  }
  return Object.fromEntries(Object.entries(value).filter(([k]) => !['$id', '$schema', '$defs'].includes(k)).map(([k, v]) => [k, inline(v, base)]));
}
// Adapt only at the native host catalog boundary; the wire validator remains unchanged.
function actArgs(schema, startConfirmation = false) {
  const nested = describedArgs(schema);
  nested.required = nested.required.filter(k => k !== 'deadline_s');
  nested.properties.deadline_s.default = 30;
  if (startConfirmation) nested.properties.wait_for = { type: 'string', enum: ['started', 'completed'], default: 'completed',
    description: 'started returns a matching task observation, not completion; completed waits for the terminal outcome. Neither permits replay.' };
  const fields = nested.properties.args;
  // An action whose own fields collide with the envelope cannot be flattened.
  if (['body', 'deadline_s', 'args', 'wait_for'].some(k => k in (fields.properties ?? {}))) return nested;
  const envelope = {body:nested.properties.body, deadline_s:nested.properties.deadline_s,
    ...(startConfirmation ? {wait_for:nested.properties.wait_for} : {})};
  // Closed discriminated branches must accept the same envelope as their root.
  const flatten = value => ({...value, properties:{...value.properties,...envelope},
    ...(value.oneOf ? {oneOf:value.oneOf.map(flatten)} : {})});
  return { anyOf: [nested, {...flatten(fields), required:['body',...(fields.required??[])]}] };
}
function normalizeAct(p) {
  if (!object(p)) return p;
  const { body, deadline_s = 30, ...rest } = p;
  return Object.hasOwn(p, 'args') ? { ...p, deadline_s }
    : { body, deadline_s, args: rest };
}
export function registration(connector, app = { id: 'craftmax', name: 'CraftMax', version: '0.1', kind: 'minecraft' }, {builds = false, buildConsentGuide, grounding = false, factoryTickets = false, liveSkills = false, worldMemory = false, routes = connector.routes} = {}) {
  const supported = new Set([...routes.values()].flatMap(r => r.capabilities.ops));
  const sensors = ['mc.state', ...events].map(op => {
    const schema = eventSchema(op);
    const value = inline(schema, schema.$id);
    value.properties.server = { type: 'string' };
    if (op === 'mc.state' || op === 'body.appeared') value.properties.play_profile = {
      type: 'string', enum: [...playProfiles], description: playProfileGuide,
    };
    value.required = [...value.required, 'server'];
    if (op === 'mc.state') value.properties.activity = {
      description:'App-only correlation of the latest observed task, not a terminal receipt or a freshness guarantee. Omitted for idle state; operation omitted when no matching current-session pending action is known.',
      type:'object',additionalProperties:false,required:['task_id'],properties:{
        task_id:{type:'string',minLength:1,maxLength:128},
        operation:{type:'string',enum:opNames()},
      },
    };
    if(op === 'mc.state' && worldMemory)value.properties.data.properties.blackboard=structuredClone(blackboardSchema);
    const context = op === 'mc.state' ? ` ${discoveryGuide} ${stateGuide} ${groundingGuide} ${blockerGuide}`
      : op === 'body.appeared' ? ` ${discoveryGuide}`
      : op === 'body.gone' ? ' This body is no longer live; rediscover before new actions.' : op === 'mc.heard' ? ` ${groundingGuide}` : '';
    return { name: toolName(op), description: `${op}: ${schema.description}${context}`,
      subscribe: { reports: op === 'mc.state' ? 'state' : 'events', min_interval_ms: 50 },
      ...(op === 'mc.state' ? { pull: { args: { type: 'object', additionalProperties: false, properties: { body: inline(actionSchema('mc.stop'), actionSchema('mc.stop').$id).properties.body } } } } : {}),
      value: op === 'mc.state' ? { type: 'object', required: ['bodies'], additionalProperties: false,
        properties: { bodies: { type: 'array', maxItems: 256, items: value } } } : value };
  });
  sensors.push({
    name: 'mc_bodies',
    description: `Pull {} to list live CraftMax helper bodies with body ID (h_...), display name, kind, owner.player (p_...), capabilities and per-body play_profile. ${discoveryGuide} ${playProfileGuide}`,
    pull: { args: { type: 'object', additionalProperties: false, properties: {} } },
  });
  const query = actionSchema('mc.query');
  // Keep the read-only query registered even while disconnected; dispatch fails closed.
  sensors.push({ name: 'mc_query', description: `${query.description} ${stateGuide} ${groundingGuide} ${clearGuide} ${structureGuide} ${workContinuationGuide}`, pull: { args: describedArgs(query) } });
  if(builds)sensors.push(structuredClone(buildSensor));
  sensors.push(structuredClone(clearSensor));
  const localClear = [...routes.values()].some(supportsClear) ? [{...structuredClone(clearActuator), description: `${clearActuator.description} ${workContinuationGuide}`}] : [];
  const localBuild = builds && [...routes.values()].some(supportsBuild) ? [{...structuredClone(buildActuator),args:worldMemory?namedActionSchema(buildActuator.args):structuredClone(buildActuator.args)}] : [];
  if(localBuild.length && buildConsentGuide) {
    localBuild[0].description=buildConsentGuide;
    localBuild[0].args.allOf=[...(localBuild[0].args.allOf??[]),{if:{properties:{dry:{const:true}},required:['dry']},then:{},else:{required:['approval']}}];
    localBuild[0].args.properties.approval.description=buildConsentGuide;
  }
  sensors.push({ name: 'mc_recipe', description: recipeGuide, pull: { args: structuredClone(recipeArgs) } });
  return { app: structuredClone(app),
    guide: [...cogentGuides.slice(0, -1),
      ...(liveSkills ? ['For a missing fixed movement composition, use mc_learn_route with explicit discovered waypoints; it synthesizes or reuses Skill-Memory and verifies live Adapter receipts plus fresh state. For non-route creative goto/place skills use mc_learn_composition after exact owner preview approval; only bounded typed objectives qualify, never arbitrary prose/craft goals. Missing Adapter primitives use factory_ticket. Report the returned face_text, never label a failed trial learned.'] : []),
      ...(localClear.length ? [typedClearGuide] : []),
      ...(builds ? [buildConsentGuide ?? typedBuildGuide] : []), ...(worldMemory ? [memoryGuide] : []), cogentGuides.at(-1)].join('\n\n'),
    sensors, actuators: [...(liveSkills ? [structuredClone(skillActuator),structuredClone(skillBuildActuator)] : []), ...(factoryTickets ? [structuredClone(factoryTicketActuator)] : []), ...(grounding && (grounding.stable || connector.canGround?.(grounding.body,grounding.owner))?[structuredClone(groundingActuator)]:[]), ...localClear, ...localBuild, ...(worldMemory ? [structuredClone(rememberActuator)] : []), ...opNames().filter(op => op !== 'mc.query' && supported.has(op)).map(op => {
      const s = ['mc.preview','mc.stop'].includes(op) ? structuredClone(actionSchema(op)) : actionSchema(op);
      // Cancellation scope is trusted host custody, not a model-selectable tool
      // argument. Owner-requested Stop remains bare and unconditional.
      if(op === 'mc.stop')delete s.properties.args.properties.owner_stop_epoch;

      if(op === 'mc.preview')s.properties.args.properties.op.enum=['show','begin','append','commit','status'];
      const context = op === 'mc.follow' ? `${followGuide} ${blockerGuide}` : op === 'mc.reply' ? `${replyGuide} ${blockerGuide}`
        : op === 'mc.clear_area' ? `${buildGuide} ${clearGuide} ${workContinuationGuide}`
        : ['mc.fill_area', 'mc.blueprint'].includes(op) ? buildGuide
        : op === 'mc.stop' ? `Stop the selected live body with args: {}; inspect the terminal receipt, not a follow-start observation. ${ownerPreemptionGuide}` : '';
      return { name: toolName(op), description: `${op}: ${s.description} ${context} Use only a discovered live body that advertises this operation; never guess IDs.`, args: worldMemory&&['mc.blueprint','mc.fill_area','mc.clear_area'].includes(op) ? namedActionSchema(actArgs(s)) : actArgs(s, op === 'mc.follow') };
    })] };
}
// Sort object keys, preserving schema array order. Route/ops insertion order never
// changes registration's spec-ordered capability union.
export function registrationDigest(value) {
  const canonical = v => Array.isArray(v) ? v.map(canonical) : object(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}
