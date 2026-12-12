// AIDE 2 app boundary. Adapter transport and all text authority stay in Connector.
// Contract: aide-sdk v0.6.0 PROTOCOL.md; aide-harness-v4 a95c881.
import { EventEmitter } from 'node:events';
import {AreaClears,clearActuator,clearSensor,supportsClear} from './area-clear.mjs';
import {CreativeBuilds,buildActuator,buildSensor,supportsBuild} from './creative-build.mjs';
import {previewApproval} from './creative-preview.mjs';
import { createHash, randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { parseEpisodeBinding } from '@softmax-universe/traces-sdk';
import { deriveOtelTraceId } from '@softmax-universe/traces-sdk/otel';
import { schemas, opNames, actionSchema, eventSchema, validateParams } from '../driver/src/schema.mjs';
import { parseFrame, IngressBudget, WIRE_LIMITS } from './security.mjs';

// A local composite can carry 4096 typed cells; adapter wire caps stay unchanged.
const AIDE_LIMITS=Object.freeze({...WIRE_LIMITS,bytes:1_048_576,nodes:32_768});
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

export const AIDE_VERSION = '2';
export const AIDE_SUBPROTOCOL = `aide.${AIDE_VERSION}`;
export const AIDE_PATH = `aide/${AIDE_VERSION}`;
export const aideName = name => name.replaceAll('.', '_');
const events = ['mc.heard', 'menu.chosen', 'villager.clicked', 'body.appeared', 'body.gone'];
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const refusal = code => Object.assign(new Error(code), { code });

// App-owned operational context: consumers need no Minecraft standing prompt.
export const discoveryGuide = 'Never guess body or player IDs. Discover live bodies from mc_state / body_appeared, or pull mc_bodies only if advertised. Use the observed h_... body ID and its owner.player p_... ID from mc_state data.owner.player, body_appeared or mc_bodies, not display names or account UUIDs. mc_state supplies the authoritative owner player ID alongside owner presence/position. Ask for clarification if body or owner selection is ambiguous.';
export const stateGuide = 'Subscribe to mc_state for live state. Treat mc_state as subscribe-only unless this hello explicitly advertises pull; an advertised pull reads cached state, not a fresh world query. Use pull mc_query with {body, deadline_s, args: {what: "inventory"}} for an inventory query; mc_query is a pull sensor, not an actuator.';
export const clearGuide = 'For "clear the structures", preserve the ground, not all matching stone. First pull mc_query with {body, deadline_s: 10, args: {what: "ground"}} from an open ground column next to the structures. ground.pos.y is a local support block Y, not feet Y or a terrain classifier: a roof is a roof, and null means unknown. Confirm the surface against visible neighbouring floor cells. Never ask the player for numeric corner coordinates or numeric floor_y. Resolve the target from OwnerSnapshot pose/gaze, fly to the target area using advertised mc_goto within claim/reach limits, and use mc_query structure with the looked-at seed and confirmed floor_y to identify the full structure boundary, plus ground observations for the protected surface. If unknown, on a roof, or uneven, inspect adjacent open ground before clearing; if still uncertain, do not clear. If multiple structures remain plausible, ask in plain visual/spatial terms, for example "the stone cathedral or the wooden horse?", never for numbers. Set floor_y to that confirmed surface Y and the box bottom to surface+1. Keep that floor fixed throughout all chunks of the same clearing job; never lower it as the helper descends. Example confirmed ground Y=76: {x:1,y:77,z:1,x2:3,y2:79,z2:3,floor_y:76}. Every cell at or below floor_y is excluded by the adapter, even if the box accidentally overlaps it. Use at most 96 cells in the original box per action. Do not substitute mc_collect or unbounded mc_dig to clear structures; ground excavation requires explicit owner intent and a separately confirmed lower bound. Verify all structure cells are air and the floor unchanged; terminal receipts cover only eligible cells and are not proof about omitted cells.';
export const structureGuide = 'For "remove the roof", "demolish this building" or "make it bigger", first pull mc_query with {body, deadline_s: 10, args: {what: "structure", seed: {x, y, z}, floor_y}} using the command owner_snapshot.looking_at coordinates and a confirmed ground Y. This finds connected building bounds beyond the 16-block scan in one call, without flying around blindly. Omitted seed uses fresh owner pointing, then nearest solid; explicit seed preserves the command target. Omitted floor uses a terrain-material heuristic, not confirmed ground: inspect adjacent open ground and pass floor_y before destructive planning. Read found, bounds.min/max, block_count, materials, roof_y and truncated. If found is false or truncated is true, bounds are not a complete building: inspect the boundary or ask a visual clarification, never demolish an assumed whole box. roof_y is only the highest connected solid layer, not proof that every cell there is roof. Connected interiors and attached structures may be included; the summary grants no sight, reach, block allowlist or modification authority. Plan only the requested roof/building, preserve the confirmed floor and inspect actual action receipts.';
export const followGuide = 'mc_follow action args are {player, dist, seconds}, not duration_s: player is optional and defaults to this body\'s owner; if supplied use observed mc_state data.owner.player, never invent IDs. For mc_goto omit both coordinates and player to come to the owner. A follow not_in_claim with note "supplied player ID is not this body\'s owner" means the target ID is wrong, not that the requester is not the owner. Other not_in_claim refusals (such as outside roam area) are not identity errors and must not trigger an identity retry. For user-originated owner chat, read mc_state and retry with its owner.player only after that explicit target-mismatch rejection; never tell the user they are not the owner. dist is 2..8 blocks, seconds is 1..60. Set deadline_s >= seconds (maximum 60); the default 30 is insufficient for longer follows. wait_for: "started" returns a matching task observation (source: "observation", status: "started"), not completion. The default wait_for: "completed" waits for the terminal Connector outcome; inspect source and result.status/code. Use mc_stop with args: {} to stop, not another follow or a replay.';
export const buildGuide = 'mc_fill_area, mc_blueprint and mc_clear_area each act on one axis-aligned box of at most 96 cells; there is no shape or likeness primitive. Before building a requested figure (an animal, statue or object), write a part plan in world coordinates: name each part, its box corners and block, and check the parts read as the figure. A four-legged animal is longer than it is tall along x or z: a horizontal body box raised on four one-block legs at its corners, with a smaller head box at one end of the body, offset forward and at or above body height. Use different blocks for distinct features where the requested look needs them. Build parts bottom-up as separate actions. Any part whose receipt is not done, or which reports skipped cells, leaves the figure incomplete: report which parts were built and which failed from the receipts, and never describe the result as the requested figure unless every planned part succeeded.';
export const replyGuide = 'mc_reply action args are {text}: it speaks one line in Minecraft chat to the selected body\'s owner, distinct from AIDE conversation send_message. Host-pinned chat delivery may also render conversation messages to its pinned owner; do not duplicate a delivery via both paths. OwnerTextGate and moderation may suppress, drop or rewrite text; never bypass them. Report only the adapter receipt\'s result.evidence.shown and result.evidence.moderation (passed or rewritten), not the requested text as if shown. Local dispositions are not adapter receipts; uncertain actions or chat must not be replayed.';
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
    fields.player.description = 'Optional: defaults to body owner. Observed owner.player p_... ID from mc_state data.owner.player, body_appeared or mc_bodies, never a name or guessed ID.';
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
// Adapt only at the AIDE boundary; the wire validator remains unchanged.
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
    return { name: aideName(op), description: `${op}: ${schema.description}${context}`,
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
      return { name: aideName(op), description: `${op}: ${s.description} ${context} Use only a discovered live body that advertises this operation; never guess IDs.`, args: worldMemory&&['mc.blueprint','mc.fill_area','mc.clear_area'].includes(op) ? namedActionSchema(actArgs(s)) : actArgs(s, op === 'mc.follow') };
    })] };
}
// Sort object keys, preserving schema array order. Route/ops insertion order never
// changes registration's spec-ordered capability union.
export function registrationDigest(value) {
  const canonical = v => Array.isArray(v) ? v.map(canonical) : object(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}
export function relayURL(platformURL, workspaceId) {
  const url = new URL(platformURL);
  if (!['https:', 'http:', 'wss:', 'ws:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw Error('invalid platform URL');
  if (!['https:', 'wss:'].includes(url.protocol) && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw Error('non-loopback relay requires TLS');
  if (typeof workspaceId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(workspaceId)) throw Error('invalid workspace ID');
  url.protocol = ['https:', 'wss:'].includes(url.protocol) ? 'wss:' : 'ws:';
  url.pathname = `/v2/workspaces/${workspaceId}/${AIDE_PATH}/frontend`;
  return url.href;
}

function assertValidRelayToken(value) {
  if (typeof value !== 'string' || !value || /[\s\u0000-\u001f\u007f]/.test(value)) {
    throw Error('invalid relay credential');
  }
  return value;
}

export function parseHelloEpisode(raw) {
  const parsed = parseEpisodeBinding(raw);
  if (!parsed) return null;
  return Object.freeze({
    appId: parsed.appId,
    traceId: parsed.traceId,
    otelTraceId: parsed.otelTraceId ?? deriveOtelTraceId(parsed.traceId),
  });
}

/** Exclusive lifecycle owner of a Connector authorized for this workspace.
 * No offline action/chat queue, no history replay, no synthesized endpoint receipts.
 * chatBody + chatOwner must both be pinned by the trusted host, or chat is disabled.
 */
export class Aide2Bridge extends EventEmitter {
  #token;
  #credential;
  #dynamicCredential = false;
  #dialing = false;
  #dialSeq = 0;
  #authForceRefresh = false;
  #authFailures = 0;
  #terminalOutbox = new Map();
  #terminalTimer;
  #terminalFlight;
  #terminalRun = 0;
  #terminalRegistration;
  constructor({ connector, platformURL, workspaceId, token, credential, app, chatBody, chatOwner,
    reconnectMs = 1000, timeoutMs = 10_000, maxRequests = 1024, maxAuthRetries = 3,
    emptyCatalogGraceMs = reconnectMs >= 500 ? 15_000 : 0, buildApproval, buildConsentGuide, factoryTicketStore, ownerChat, worldMemory, onEpisode }) {
    super();
    this.url = relayURL(platformURL, workspaceId);
    if (credential !== undefined && token !== undefined) throw Error('supply either token or credential, not both');
    if (typeof credential === 'function') {
      this.#credential = credential;
      this.#dynamicCredential = true;
    } else if (typeof token === 'function') {
      this.#credential = token;
      this.#dynamicCredential = true;
    } else if (credential === undefined && typeof token === 'string') {
      this.#token = assertValidRelayToken(token);
      this.#dynamicCredential = false;
    } else {
      throw Error('invalid relay credential');
    }
    if (!connector?.routes || typeof connector.act !== 'function') throw Error('Connector required');
    if (chatOwner !== undefined && (typeof chatOwner !== 'string' || !/^p_[\w-]+$/.test(chatOwner))) throw Error('pin chatOwner');
    if (chatBody !== undefined && (typeof chatBody !== 'string' || !/^h_[\w-]+$/.test(chatBody))) throw Error('invalid chatBody');
    for (const n of [reconnectMs, timeoutMs, maxRequests]) if (!Number.isSafeInteger(n) || n < 1) throw Error('invalid bridge limit');
    if (!Number.isSafeInteger(emptyCatalogGraceMs) || emptyCatalogGraceMs < 0) throw Error('invalid bridge limit');
    if (!Number.isSafeInteger(maxAuthRetries) || maxAuthRetries < 0) throw Error('invalid bridge limit');
    if (onEpisode !== undefined && typeof onEpisode !== 'function') throw Error('invalid episode listener');
    Object.assign(this, { connector, app, chatBody, chatOwner, reconnectMs, timeoutMs, maxRequests, maxAuthRetries, emptyCatalogGraceMs, onEpisode });
    if(buildApproval !== undefined && typeof buildApproval !== 'function')throw Error('invalid build approval port');
    this.factoryTicketStore=factoryTicketStore;
    if(buildConsentGuide !== undefined && (typeof buildApproval !== 'function' || typeof buildConsentGuide !== 'string' || !buildConsentGuide))throw Error('invalid build consent guide');
    this.buildConsentGuide=buildConsentGuide;
    if(ownerChat!==undefined && (typeof ownerChat?.send!=='function' || typeof ownerChat?.live!=='function'))throw Error('invalid owner chat port');
    this.ownerChat=ownerChat;
    if(worldMemory && (chatOwner!==worldMemory.owner||typeof worldMemory.blackboard!=='function'||typeof worldMemory.observe!=='function'||typeof worldMemory.register!=='function'||typeof worldMemory.remember!=='function'))throw Error('World-Memory requires pinned owner/body');
    this.worldMemory=worldMemory;
    this.clears=new AreaClears(connector);
    this.explicitBuildApproval=!!buildApproval;
    this.buildApproval=buildApproval??previewApproval(connector);
    this.builds=this.#newBuilds();
    this.grounding=new GroundingCommands(connector);
    this.running = false; this.ws = null; this.epoch = 0; this.bound = false; this.present = null;
    this.registered = null; this.registering = false; this.emptyCatalogTimer = null; this.episode = null;
    this.pending = new Map(); this.answered = new Map(); this.emergency=new Map();
    this.subscriptions = new Map(); this.states = new Map(); this.owners = new Map(); this.bodies = new Map();
    this.ownerPresence=new Map();
    this.onNotification = e => this.#event(e);
    this.onStatus = () => { this.#prune(); this.#register(); };
  }
  // Compatibility observation for the initially pinned target; custody is per body.
  get admittedCommand() { return this.admittedCommands?.get(this.chatBody); }
  replyGuidance() {
    this.explicitReplies ||= [...this.bodies.values()].filter(b=>b.owner?.player===this.chatOwner && this.connector.routes.has(b.body)).length>1;
    return companionReplyGuide+(this.explicitReplies?' Deliver every player-facing acknowledgement, update and completion using mc_reply with this command context.body; conversation send_message is Deck-only and is never forwarded to Minecraft.':'');
  }
  beginCommand() { return this.commandSequence=(this.commandSequence??0)+1; }
  commandCurrent(order,body=this.chatBody) { return order>(this.admittedCommands?.get(body)??0); }
  prepareCommand(snapshot,order=this.beginCommand(),originLive=()=>true,body=this.chatBody) {
    if(!this.connector.routes.has(body) || this.owners.get(body)!==this.chatOwner || !this.commandCurrent(order,body))throw Error('Owner command superseded; not delivered');
    const owner=this.chatOwner,epoch=this.epoch,route=this.connector.routes.get(body),thread=this.thread,threadGeneration=this.threadGeneration??0;
    const presenceEpoch=snapshot?.presence_epoch??this.ownerPresence?.get(body);
    const stopEpoch=snapshot?.stop_epoch??this.states?.get(body)?.data.owner.stop_epoch??this.bodies.get(body)?.owner?.stop_epoch;
    const custody=Object.freeze({body,owner,epoch,route,thread,threadGeneration,presenceEpoch,stopEpoch});
    const prepared=this.grounding.prepare(body,owner,snapshot,()=>originLive() && this.ready && this.epoch===epoch && this.thread===thread && (this.threadGeneration??0)===threadGeneration &&
      this.connector.routes.get(body)===route && this.owners.get(body)===owner,custody);
    return {command_id:prepared.command_id,commit:()=>{
      if(!this.commandCurrent(order,body) || !prepared.commit())return false;
      (this.admittedCommands??=new Map()).set(body,order);
      // Shared conversation messages carry no authenticated command/body ID.
      // Once owner scope includes siblings, explicit mc_reply is the delivery path.
      this.explicitReplies ||= [...this.bodies.values()].filter(b=>b.owner?.player===this.chatOwner && this.connector.routes.has(b.body)).length>1;
      this.replyPending=true;
      this.replyCustody={...custody,order};return true;
    }};
  }
  cancelGrounding(body=this.chatBody) {(this.admittedCommands??=new Map()).set(body,this.beginCommand());this.grounding.invalidate(body);}
  commandTarget(body) {
    // A host-only facade preserves freshOwnerCommand's legacy call signatures.
    const target=Object.create(this);
    target.beginCommand=()=>this.beginCommand();
    target.commandCurrent=order=>this.commandCurrent(order,body);
    target.prepareCommand=(snapshot,order,live)=>this.prepareCommand(snapshot,order,live,body);
    return target;
  }
  #newBuilds() {
    return new CreativeBuilds(this.connector,this.buildApproval,this.worldMemory?{onOutcome:e=>buildLandmarkOutcome(this,this.worldMemory,e)}:{});
  }
  refreshBlackboard() {
    if(!this.worldMemory)return;
    const state=this.states.get(this.chatBody);
    if(!state||!this.connector.routes.has(this.chatBody))return;
    if(state.data.owner.player===this.worldMemory.owner)state.data.blackboard=this.worldMemory.blackboard(state.data.owner.snapshot??{pos:state.data.owner.pos});
    else delete state.data.blackboard;
    const held=this.subscriptions.get('mc_state');
    if(held){held.changed=true;this.#push('mc_state');}
  }
  start() {
    if (this.running) return;
    this.running = true;
    this.clears??=new AreaClears(this.connector);
    this.builds??=this.#newBuilds();
    this.unbindMemory=bindWorldMemory(this,this.worldMemory);
    this.connector.on('notification', this.onNotification);
    this.connector.on('status', this.onStatus);
    // Terminal adapter closes fence routes without scheduling a backoff status.
    this.connector.on('transport-closed', this.onStatus);
    this.connector.start(); this.#dial();
  }
  stop() {
    this.#terminalRun++; this.#terminalOutbox.clear();
    this.#dialSeq++; this.#dialing = false; this.#authForceRefresh = false; this.#authFailures = 0;
    this.running = false; clearTimeout(this.retry); clearTimeout(this.emptyCatalogTimer); this.emptyCatalogTimer = null;
    this.unbindMemory?.();this.unbindMemory=null;
    this.connector.off('notification', this.onNotification);
    this.connector.off('status', this.onStatus);
    this.connector.off('transport-closed', this.onStatus);
    this.#disconnect();
  }
  #clearSubscriptions() {
    for (const held of this.subscriptions.values()) clearTimeout(held.timer);
    this.subscriptions.clear();
  }
  #setEpisode(episode) {
    const prev = this.episode;
    const same = prev === episode || (
      prev !== null && episode !== null
      && prev.appId === episode.appId
      && prev.traceId === episode.traceId
      && prev.otelTraceId === episode.otelTraceId
    );
    this.episode = episode;
    if (!same) {
      this.emit('episode', episode);
      try { this.onEpisode?.(episode); } catch { /* listener errors must not break lifecycle */ }
    }
  }
  #reset() {
    this.skillController?.cancel();
    this.grounding.latest.clear();
    clearTimeout(this.#terminalTimer); this.#terminalTimer = undefined;
    this.#terminalRegistration = undefined;
    this.epoch++; this.ready = false; this.thread = null; this.chatSeq = 0;
    this.#setEpisode(null);
    this.#clearSubscriptions();
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(refusal('closed')); }
    this.pending.clear(); this.answered.clear(); this.emergency=new Map();
    this.states.clear(); this.owners.clear(); this.bodies.clear();
    this.ownerPresence.clear();
    this.clears?.close();
    this.clears=this.running?new AreaClears(this.connector):null;
    this.builds?.close();
    this.builds=this.running&&this.buildApproval ? this.#newBuilds() : null;
    this.connector.stop();
  }
  #disconnect(expected = this.ws) {
    if (expected !== this.ws) return;
    this.#dialSeq++; this.#dialing = false;
    const ws = this.ws; this.ws = null; clearTimeout(this.handshake);
    this.bound = false; this.present = null; this.registered = null; this.registering = false;
    this.#reset(); ws?.terminate();
    clearTimeout(this.retry);
    if (this.running) this.retry = setTimeout(() => this.#dial(), this.reconnectMs);
  }
  #send(frame) {
    const text = JSON.stringify(frame);
    if (this.ws?.readyState !== WebSocket.OPEN || Buffer.byteLength(text) > Math.min(this.maxBytes ?? 1_048_576, 1_048_576) || this.ws.bufferedAmount + Buffer.byteLength(text) > 1_048_576) throw refusal('closed');
    this.ws.send(text);
  }
  #ownerChat(params,commit) {
    if(!this.ownerChat)return this.#request('chat.send',params,commit);
    try {
      const completion=Promise.resolve(this.ownerChat.send(params));
      if(!commit()){completion.catch(()=>{});throw refusal('closed');}
      return completion;
    } catch(e) {return Promise.reject(e);}
  }
  #terminalSink(actuator) {
    const registration = this.#terminalRegistration;
    if (!registration?.actuators.has(actuator)) throw refusal('not_found');
    if (this.#terminalOutbox.size >= 256) throw refusal('capacity');
    const binding = Object.freeze({ thread: registration.thread, appId: registration.appId, actuator });
    const run = this.#terminalRun;
    return ({ job_id, status, kind, code }) => {
      if (!this.running || this.#terminalRun !== run || this.#terminalOutbox.has(job_id)) return;
      // Copy only fields admitted by Controller. The address is derived from
      // the authenticated hello, never from the record or a later connection.
      const payload = Object.freeze({ job_id, status, kind, code });
      this.#terminalOutbox.set(job_id, { binding, payload, attempts: 0 });
      this.#flushTerminals();
    };
  }
  #flushTerminals() {
    const registration = this.#terminalRegistration;
    if (!this.ready || this.present === false || this.registering || this.#terminalFlight || this.#terminalTimer || !registration) return;
    const entry = [...this.#terminalOutbox.values()].find(({ binding: { thread, appId, actuator } }) =>
      registration.thread === thread && registration.appId === appId && registration.actuators.has(actuator));
    if (!entry) return;
    const epoch = this.epoch;
    const { binding, payload } = entry;
    this.#terminalFlight = this.#request('controller.job.ended', payload).then(result => {
      if (result?.busy === true) throw refusal('busy');
      if (result?.thread !== binding.thread || typeof result.message_id !== 'string' || !result.message_id) throw refusal('invalid');
      if (this.#terminalOutbox.delete(payload.job_id)) this.emit('job-ended', payload);
    }).catch(error => {
      if (this.epoch !== epoch) return;
      if (['timeout', 'busy', 'closed', 'starting'].includes(error.code)) {
        const delay = Math.min(2000, 100 * 2 ** entry.attempts++);
        this.#terminalTimer = setTimeout(() => {
          this.#terminalTimer = undefined;
          this.#flushTerminals();
        }, delay);
      } else if (this.#terminalOutbox.delete(payload.job_id)) {
        this.emit('status', { state: 'terminal-event-failed', job_id: payload.job_id, code: error.code });
      }
    }).finally(() => {
      this.#terminalFlight = undefined;
      this.#flushTerminals();
    });
  }
  #request(method, params, onSent=()=>{}) {
    if (this.pending.size >= this.maxRequests) return Promise.reject(refusal('busy'));
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(refusal('timeout')); }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try { this.#send({ jsonrpc: '2.0', id, method, params }); onSent(); }
      catch (e) { clearTimeout(timer); this.pending.delete(id); reject(e); }
    });
  }
  #handleAuthFailure(code, ws = this.ws) {
    if (this.#dynamicCredential && this.#authFailures < this.maxAuthRetries) {
      this.#authFailures += 1;
      this.#authForceRefresh = true;
      this.emit('status', { state: 'auth-refresh', code, attempt: this.#authFailures });
      this.#disconnect(ws);
      return;
    }
    this.stop();
    this.emit('status', { state: 'refused' });
  }
  #dial() {
    if (!this.running || this.ws || this.#dialing) return;
    if (!this.#dynamicCredential) {
      this.#openSocket(this.#token);
      return;
    }
    const dialSeq = ++this.#dialSeq;
    const forceRefresh = this.#authForceRefresh;
    this.#dialing = true;
    let resolved;
    try {
      resolved = this.#credential({ forceRefresh });
    } catch {
      this.#dialing = false;
      this.#handleAuthFailure(1008, null);
      return;
    }
    if (typeof resolved?.then === 'function') {
      resolved.then(token => {
        if (!this.running || this.#dialSeq !== dialSeq) return;
        this.#dialing = false;
        const valid = assertValidRelayToken(token);
        this.#openSocket(valid);
      }).catch(() => {
        if (!this.running || this.#dialSeq !== dialSeq) return;
        this.#dialing = false;
        this.#handleAuthFailure(1008, null);
      });
      return;
    }
    this.#dialing = false;
    try {
      this.#openSocket(assertValidRelayToken(resolved));
    } catch {
      this.#handleAuthFailure(1008, null);
    }
  }
  #openSocket(authToken) {
    if (!this.running || this.ws) return;
    const ws = this.ws = new WebSocket(this.url, AIDE_SUBPROTOCOL, { maxPayload: AIDE_LIMITS.bytes, perMessageDeflate: false, handshakeTimeout: this.timeoutMs, autoPong: false });
    const budget = new IngressBudget(100, 200);
    this.handshake = setTimeout(() => this.#disconnect(ws), this.timeoutMs);
    ws.on('open', () => { if (this.ws === ws) { this.connector.start(); this.#send({ auth: { token: authToken } }); } });
    ws.on('unexpected-response', (_req, res) => {
      if (this.ws !== ws) return;
      res?.resume?.();
      if (res?.statusCode === 401) {
        this.#handleAuthFailure(1008, ws);
      } else if (res?.statusCode === 403) {
        this.stop();
        this.emit('status', { state: 'refused' });
      } else {
        this.#disconnect(ws);
      }
    });
    ws.on('message', (data, binary) => {
      if (this.ws !== ws) return;
      try {
        if (!budget.accept()) throw Error('ingress');
        const m = parseFrame(data, binary,AIDE_LIMITS);
        if (!object(m)) throw Error('object required');
        this.#receive(m);
      } catch { this.#disconnect(ws); }
    });
    ws.on('ping', data => { if (this.ws === ws) { if (budget.accept()) ws.pong(data); else this.#disconnect(ws); } });
    ws.on('pong', () => { if (this.ws === ws && !budget.accept()) this.#disconnect(ws); });
    ws.on('error', () => this.#disconnect(ws));
    ws.on('close', code => {
      if (this.ws !== ws) return;
      // Dynamic credentials refresh on 1008/4001 with bounded retries; static tokens
      // or forbidden protocol codes fail closed for host repair.
      if ([1008, 4001].includes(code)) {
        this.#handleAuthFailure(code, ws);
      } else if (code === 4003) {
        this.stop();
        this.emit('status', { state: 'refused' });
      } else {
        this.#disconnect(ws);
      }
    });
  }
  #receive(m) {
    if (m.binding) {
      if (this.bound || m.binding.version !== AIDE_VERSION || !Number.isSafeInteger(m.binding.max_message_bytes) || m.binding.max_message_bytes < 1) throw Error('binding');
      this.bound = true; this.maxBytes = m.binding.max_message_bytes;
      this.#authFailures = 0; this.#authForceRefresh = false;
      clearTimeout(this.handshake); this.#register(); return;
    }
    if (!this.bound || m.jsonrpc !== '2.0') throw Error('unbound');
    if (m.method === 'aide.presence') {
      if (typeof m.params?.present !== 'boolean') throw Error('presence');
      const first = this.present === null;
      this.present = m.params.present;
      if (!first) {
        this.#reset(); this.registered = null; this.registering = false;
        if (this.present) { this.connector.start(); this.#register(); }
      }
      return;
    }
    // 0.6.0 notifications also have IDs. Method, not ID, owns dispatch.
    if (m.method === 'chat.message') { this.#chat(m.params); return; }
    if (m.method === 'chat.state') {
      // Idle retires ambiguity only; it never authorizes or retargets a reply.
      if(m.params?.thread===this.thread && m.params.busy===false){this.replyPending=false;this.replyAmbiguous=false;}
      return;
    }
    if (m.method && m.id !== undefined) {
      if (!(typeof m.id === 'string' || Number.isSafeInteger(m.id))) throw Error('id');
      this.#answer(m); return;
    }
    if (m.method) return; // Tolerate legacy id-less frames without granting authority.
    const p = this.pending.get(m.id);
    if (!p) return;
    clearTimeout(p.timer); this.pending.delete(m.id);
    if (m.error) p.reject(refusal(m.error.data?.code ?? 'failed')); else p.resolve(m.result);
  }
  #register(forceEmpty = false) {
    if (!this.bound || this.present === false || this.registering) return;
    const routes = this.chatOwner
      ? new Map([...this.connector.routes].filter(([body]) => this.owners.get(body) === this.chatOwner))
      : this.connector.routes;
    const builds = !!this.builds && (this.explicitBuildApproval || [...routes].some(([body, route]) =>
      supportsBuild(route) && (route.capabilities.ops.includes('mc.preview') || playProfile(this.bodies.get(body)) === 'creative-sandbox')));
    const params = registration(this.connector, this.app, {
      routes, builds, buildConsentGuide: this.buildConsentGuide, liveSkills: !!this.skillController,
      factoryTickets: !!this.factoryTicketStore, worldMemory: !!this.worldMemory,
      grounding: { body: this.chatBody, owner: this.chatOwner, stable: this.connector.groundingEnabled === true },
    });
    const encoded = registrationDigest(params);
    if (params.actuators.length > 0 && this.emptyCatalogTimer) {
      clearTimeout(this.emptyCatalogTimer); this.emptyCatalogTimer = null;
    }
    if (encoded === this.registered) return;
    // Hold back empty-actuator re-registration across transient server restarts so Speaker/Factory
    // do not see spurious actuator removal while Paper reboots and re-announces its bodies.
    if (!forceEmpty && this.registered !== null && params.actuators.length === 0 && this.emptyCatalogGraceMs > 0) {
      if (!this.emptyCatalogTimer) {
        this.emptyCatalogTimer = setTimeout(() => { this.emptyCatalogTimer = null; this.#register(true); }, this.emptyCatalogGraceMs);
      }
      return;
    }
    // Catalog-only hello retains subscriptions to sensors still registered.
    // Presence/connection changes clear them in #reset, without offline replay.
    const sensors = new Set(params.sensors.filter(s => s.subscribe).map(s => s.name));
    for (const [sensor, held] of this.subscriptions) if (!sensors.has(sensor)) {
      clearTimeout(held.timer); this.subscriptions.delete(sensor);
    }
    this.ready = false;
    this.registering = true;
    const epoch = this.epoch;
    this.#request('hello', params).then(result => {
      if (this.epoch !== epoch) return;
      if (typeof result?.chat?.thread !== 'string') throw refusal('invalid');
      const episode = parseHelloEpisode(result.episode);
      if (this.thread !== result.chat.thread) { this.chatSeq = 0; this.threadGeneration=(this.threadGeneration??0)+1; this.replyCustody=undefined;this.replyPending=false;this.replyAmbiguous=false; }
      this.thread = result.chat.thread;
      this.#setEpisode(episode);
      if (Number.isSafeInteger(result.chat.last_seq)) this.chatSeq = Math.max(this.chatSeq, result.chat.last_seq);
      this.#terminalRegistration = { thread: this.thread, appId: params.app.id,
        actuators: new Set(params.actuators.map(a => a.name)) };
      this.ready = true; this.registered = encoded;
      for (const sensor of this.subscriptions.keys()) this.#push(sensor);
      this.emit('status', { state: 'ready', ...(episode ? { episode } : {}) });
    }).catch(e => {
      if (this.epoch !== epoch) return;
      this.emit('status', { state: e.code === 'starting' ? 'starting' : 'registration-failed' });
      if (e.code !== 'starting') this.#disconnect();
    }).finally(() => {
      if (this.epoch !== epoch) return;
      this.registering = false;
      // A route changed while hello was in flight: publish the current union.
      if (this.ready) this.#register();
      this.#flushTerminals();
    });
  }
  #answer(m) {
    const ws = this.ws, epoch = this.epoch;
    const existing = this.answered.get(m.id) ?? this.emergency.get(m.id)?.work;
    if (existing) { existing.then(reply => { if (this.ws === ws && this.epoch === epoch) this.#send(reply); }).catch(() => {}); return; }
    const saturated = this.answered.size >= this.maxRequests;
    const stop = saturated ? this.#reserveStop(m) : null;
    if (saturated && !stop) {
      this.#send({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message: 'Request capacity reached; reconnect.', data: { code: 'busy' } } }); return;
    }
    const work = Promise.resolve().then(async () => {
      if (!this.ready || this.epoch !== epoch) throw refusal('closed');
      const result = await this.#handle(m.method, m.params ?? {});
      return { jsonrpc: '2.0', id: m.id, result };
    }).catch(e => ({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message: e.code ?? 'failed', data: { code: e.code ?? 'failed' } } }));
    const reserved=stop?{...stop,work,settled:false,confirmed:false}:null;
    if(reserved)this.emergency.set(m.id,reserved);else this.answered.set(m.id, work);
    work.then(reply => {
      if(reserved){reserved.settled=true;const out=reply.result?.result;reserved.confirmed=out?.source==='adapter'&&out.result?.status==='done'&&out.result?.code==='stopped';}
      if (this.ws !== ws || this.epoch !== epoch) return;
      try { this.#send(reply); if (m.method === 'subscribe' && reply.result) this.#push(m.params.sensor); }
      catch { this.#disconnect(ws); }
    });
  }
  #reserveStop(m) {
    if(m.method !== 'act' || m.params?.actuator !== 'mc_stop' || !object(m.params.args))return null;
    const {wait_for,...action}=m.params.args;
    if(wait_for !== undefined)return null;
    const p=normalizeAct(action);
    if(!this.#inOwnerScope(p.body) || !validateParams('mc.stop',p).ok || Object.hasOwn(p.args,'owner_stop_epoch') || !this.connector.routes.get(p.body)?.capabilities.ops.includes('mc.stop'))return null;
    const entries=[...this.emergency.values()];
    const prior=entries.filter(e=>e.body===p.body);
    if(prior.some(e=>!e.settled||e.confirmed)||prior.length>=8)return null;
    const build=!!this.builds?.active(p.body)||this.clears.active(p.body);
    // No new motion after saturation. Retain up to eight immutable Stop attempts
    // per body; only a settled failure permits another fresh ID. All 128 build
    // bodies have independent capacity, separate from 256 ordinary bodies.
    if(!prior.length&&new Set(entries.filter(e=>e.build===build).map(e=>e.body)).size >= (build ? 128 : 256))return null;
    return {body:p.body,build};
  }
  async #handle(method, params) {
    if (!object(params)) throw refusal('invalid');
    if (method === 'subscribe') {
      const { sensor, interval_ms = 0 } = params;
      if (!['mc_state', ...events.map(aideName)].includes(sensor)) throw refusal('not_found');
      if (!Number.isFinite(interval_ms) || interval_ms < 0 || interval_ms > 2_147_483_647) throw refusal('invalid');
      clearTimeout(this.subscriptions.get(sensor)?.timer);
      const intervalMs = Math.max(50, interval_ms);
      this.subscriptions.set(sensor, { intervalMs, seq: 0, last: -Infinity, changed: true, events: [], dropped: 0 });
      return { interval_ms: intervalMs };
    }
    if (method === 'unsubscribe') {
      clearTimeout(this.subscriptions.get(params.sensor)?.timer); this.subscriptions.delete(params.sensor); return {};
    }
    if (!['act', 'pull'].includes(method)) throw refusal('unsupported');
    if(method==='act' && ['mc_grounding','mc_clear','mc_build','mc_remember'].includes(params.actuator) && !this.#inOwnerScope(params.args?.body))throw refusal('not_found');
    if(method==='act' && params.actuator==='mc_grounding') {
      const result=await this.grounding.reply(params.args,event=>this.emit('grounding-result',event));
      return {result};
    }
    if (method === 'pull' && params.sensor === 'mc_recipe') return { value: queryRecipe(params.args) };
    if (method === 'pull' && params.sensor === 'mc_bodies') {
      const p = params.args === undefined ? {} : params.args;
      if (!object(p) || Object.keys(p).length > 0) throw refusal('invalid');
      return { value: { bodies: [...this.bodies.values()].filter(b=>this.#inOwnerScope(b.body)) } };
    }
    if (method === 'pull' && params.sensor === 'mc_state') {
      const p = params.args === undefined ? {} : params.args;
      if (!object(p) || Object.keys(p).some(k => k !== 'body')) throw refusal('invalid');
      if (p.body !== undefined) {
        if (!validateParams('mc.stop', { body: p.body, deadline_s: 1, args: {} }).ok) throw refusal('invalid');
        const st = this.states.get(p.body);
        return { value: { bodies: st && this.#inOwnerScope(p.body) ? [st] : [] } };
      }
      return { value: { bodies: [...this.states.values()].filter(b=>this.#inOwnerScope(b.body)) } };
    }
    if(method === 'act' && params.actuator === 'factory_ticket') {
      if(!this.factoryTicketStore)throw refusal('not_found');
      return {result:fileCapabilityGap({connector:this.connector,bodies:this.bodies,body:params.args?.body,owner:this.chatOwner,store:this.factoryTicketStore},params.args)};
    }
    if(method === 'act' && ['mc_learn_route','mc_learn_composition'].includes(params.actuator)) {
      if(!this.skillController)throw refusal('not_found');
      if(this.clears.active(params.args?.body)||this.builds?.active(params.args?.body))throw refusal('busy');
      const result=await this.skillController.run(params.args);
      if(result.kind==='missing_capability'&&this.factoryTicketStore)
        return {result:fileCapabilityGap({connector:this.connector,bodies:this.bodies,body:params.args?.body,owner:this.chatOwner,store:this.factoryTicketStore},{body:params.args.body,required_ops:result.missingOps})};
      return {result};
    }
    if(method === 'act' && this.skillController?.active(params.args?.body)) {
      if(params.actuator==='mc_stop')this.skillController.cancel(params.args.body);
      else throw refusal('busy');
    }
    if(method === 'act' && params.actuator === 'mc_remember')return {result:remember(this,this.worldMemory,params.args)};
    if(method === 'pull' && ['mc_clear_status','mc_build_status'].includes(params.sensor) && !this.#inOwnerScope(params.args?.body))throw refusal('not_found');
    if(method === 'pull' && params.sensor === 'mc_clear_status')return {value:this.clears.status(params.args)};
    if(method === 'act' && params.actuator === 'mc_clear') {
      if(this.builds?.active(params.args?.body))throw refusal('busy');
      return {result:this.clears.start(params.args, this.#terminalSink(params.actuator))};
    }
    if(method === 'pull' && params.sensor === 'mc_build_status') {
      if(!this.builds)throw refusal('not_found');
      return {value:this.builds.status(params.args)};
    }
    if(method === 'act' && params.actuator === 'mc_build') {
      if(!this.builds)throw refusal('not_found');
      if(this.clears.active(params.args?.body))throw refusal('busy');
      const {action,landmark}=this.worldMemory&&object(params.args)?takeLandmark(params.args):{action:params.args};
      // Local standing consent requires its marker; omission must not select
      // the default adult-creative direct lease instead of the pinned port.
      if(this.buildConsentGuide && object(action) && action.dry!==true && !Object.hasOwn(action,'approval'))throw refusal('approval_required');
      return {result:await this.builds.start(action,{landmark,owner:this.owners.get(action?.body),onEnded:this.#terminalSink(params.actuator)})};
    }
    const op = method === 'pull' ? (params.sensor === 'mc_query' ? 'mc.query' : null) : opNames().find(op => op !== 'mc.query' && aideName(op) === params.actuator);
    if (!op) throw refusal('not_found');
    const envelope = params.args;
    if (!object(envelope)) throw refusal('invalid');
    const {action:named,landmark}=this.worldMemory&&['mc.blueprint','mc.fill_area','mc.clear_area'].includes(op)?takeLandmark(envelope):{action:envelope};
    const { wait_for = 'completed', ...action } = named;
    if (!['started', 'completed'].includes(wait_for) || (op !== 'mc.follow' && envelope.wait_for !== undefined)) throw refusal('invalid');
    const p = method === 'act' ? normalizeAct(action) : action;
    if (!validateParams(op, p).ok || op==='mc.stop' && Object.hasOwn(p.args,'owner_stop_epoch')) throw refusal('invalid');
    if(!this.#inOwnerScope(p.body))throw refusal('not_found');
    if(op === 'mc.preview' && !['show','begin','append','commit','status'].includes(p.args.op))throw refusal('not_found');
    if (wait_for === 'started' && p.deadline_s < p.args.seconds) throw refusal('invalid');
    const route = this.connector.routes.get(p.body);
    if (!route?.capabilities.ops.includes(op)) throw refusal('not_found');
    if(this.clears.active(p.body)) {
      if(op !== 'mc.stop')throw refusal('busy');
      return {result:await this.clears.stop(p.body)};
    }
    if(this.builds?.active(p.body)) {
      if(op !== 'mc.stop')throw refusal('busy');
      return {result:await this.builds.stop(p.body)};
    }
    if(op==='mc.stop'&&this.builds?.previewActive(p.body))return {result:await this.builds.stop(p.body)};
    const preview=op==='mc.preview'&&['show','begin'].includes(p.args.op)
      ?this.builds?.previewRequested(p.body):undefined;
    let started;
    const confirmation = new Promise(resolve => { started = resolve; });
    const terminal = this.connector.act(op, p.body, p.args, { deadline_s: p.deadline_s, safetyStop:op === 'mc.stop', ...(landmark?{landmark}:{}),
      ...(wait_for === 'started' ? { onStarted: started } : {}) });
    // Connector retains the terminal waiter/deadline and never replays the action.
    const result = await (wait_for === 'started' ? Promise.race([confirmation, terminal]) : terminal);
    if (op === 'mc.query' && (this.chatOwner || this.chatBody) &&
        (this.connector.routes.get(p.body) !== route || !this.#inOwnerScope(p.body))) throw refusal('not_found');
    if(preview)this.builds?.previewResult(p.body,preview,result);
    return method === 'pull' ? { value: result } : { result };
  }
  #inOwnerScope(body) {return this.connector.routes.has(body) && (this.chatOwner ? this.owners.get(body)===this.chatOwner : !this.chatBody || body===this.chatBody);}
  #prune() {
    let changed = false;
    for (const body of this.states.keys()) if (!this.connector.routes.has(body)) { this.states.delete(body); changed = true; }
    for (const body of this.owners.keys()) if (!this.connector.routes.has(body)) this.owners.delete(body);
    for (const body of this.bodies.keys()) if (!this.connector.routes.has(body)) this.bodies.delete(body);
    for(const body of this.ownerPresence.keys())if(!this.connector.routes.has(body))this.ownerPresence.delete(body);
    const held = this.subscriptions.get('mc_state'); if (held && changed) { held.changed = true; this.#push('mc_state'); }
  }
  #event({ server, message }) {
    const { method, params } = message;
    if (method === 'mc.heard' && this.chatOwner && params.data.player !== this.chatOwner) return;
    // Native Stop/lifecycle and loss of the pinned owner are admission barriers,
    // including held Deck queries. Returning online cannot revive older tokens.
    const wasOwned=this.chatOwner ? this.owners.get(params.body)===this.chatOwner : !this.chatBody || params.body===this.chatBody;
    if((wasOwned || params.data?.owner?.player===this.chatOwner) && (['body.stopped','body.appeared','body.gone'].includes(method) ||
      method==='mc.state' && (params.data.owner.online!==true || params.data.owner.player && params.data.owner.player!==this.chatOwner)))this.cancelGrounding(params.body);
    if (method === 'body.appeared' || method === 'body.gone')this.builds?.gone(params.body);
    if ((method === 'body.stopped' || method === 'mc.state') && this.connector.routes.get(params.body)?.server === server) {
      this.builds?.observeStop(method, params);
    }
    if (method === 'body.appeared') {
      this.states.delete(params.body);
      this.owners.set(params.body, params.data.owner.player);
      this.bodies.set(params.body, {
        server,
        body: params.body,
        name: params.data.name,
        kind: params.data.kind,
        owner: structuredClone(params.data.owner),
        capabilities: structuredClone(params.data.capabilities),
        play_profile: playProfile(params.data),
      });
    }
    if (method === 'body.appeared' || method === 'body.gone') this.#prune();
    if (method === 'mc.state') {
      const metadata=this.bodies.get(params.body),owner=params.data.owner;
      if(metadata&&owner) {
        const changed=owner.player&&owner.player!==metadata.owner.player;
        metadata.owner={...metadata.owner,...structuredClone(owner),...(changed?{data_class:null}:{})};
        metadata.play_profile=playProfile(metadata);
      }
      if (owner.player) this.owners.set(params.body, owner.player);
      // Apply authoritative ownership before accounting for state capacity.
      if (!this.#inOwnerScope(params.body)) {
        this.ownerPresence.delete(params.body);
        const removed=this.states.delete(params.body);
        if (!wasOwned && !removed) return;
      } else {
        const presence=owner.presence_epoch;
        if(presence!==undefined) {
          if(presence!==this.ownerPresence.get(params.body))this.cancelGrounding(params.body);
          this.ownerPresence.set(params.body,presence);
        }
        if (this.states.size >= 256 && !this.states.has(params.body)) { this.#disconnect(); return; }
        const state = {server, ...structuredClone(params), play_profile: playProfile(metadata)};
        if (params.data.task !== null) state.activity = this.connector.pendingTask(params.body,params.data.task)
          ?? {task_id:params.data.task};
        this.states.set(params.body, state);
        if(this.worldMemory && params.body===this.chatBody && owner.player===this.worldMemory.owner)
          state.data.blackboard=this.worldMemory.blackboard(state.data.owner.snapshot??{pos:state.data.owner.pos});
      }
    }
    const sensor = aideName(method), held = this.subscriptions.get(sensor);
    if (held) {
      if (sensor === 'mc_state') held.changed = true;
      else if(this.#inOwnerScope(params.body) || method==='body.gone' && wasOwned) {
        held.events.push({ server, ...structuredClone(params),
          ...(method === 'body.appeared' ? {play_profile: playProfile(params.data)} : {}) });
        if (held.events.length > 64) { held.events.shift(); held.dropped++; }
      }
      this.#push(sensor);
    }
    if (['body.appeared','body.gone','mc.state'].includes(method)) this.#register();
    if (method === 'mc.heard' && this.#inOwnerScope(params.body) && params.data.player === this.chatOwner && this.owners.get(params.body) === this.chatOwner && this.ready) {
      // Adapter-origin addressed owner chat only. Never buffer/replay while absent.
      try {
      const thread=this.thread;
      const command=this.prepareCommand(params.data.owner_snapshot ?? null,undefined,()=>!this.ownerChat || this.ownerChat.live(thread),params.body);
      this.#ownerChat({ text: params.data.text, context: { body: params.body, owner: this.chatOwner, server, at: params.at,
        owner_snapshot: structuredClone(params.data.owner_snapshot ?? null),
        command_id:command.command_id, reply_guidance:this.replyGuidance() } },command.commit)
        .catch(e => this.emit('status', { state: 'chat-not-delivered', code: e.code }));
      } catch(e) {this.emit('status',{state:'chat-not-delivered',code:e.code});}
    }
  }
  #push(sensor) {
    const held = this.subscriptions.get(sensor);
    if (!held || held.timer || !this.ready || (sensor === 'mc_state' ? !held.changed : !held.events.length)) return;
    const wait = held.last + held.intervalMs - performance.now();
    if (wait > 0) { held.timer = setTimeout(() => { held.timer = null; this.#push(sensor); }, wait); return; }
    held.last = performance.now();
    const params = { sensor, seq: ++held.seq };
    if (sensor === 'mc_state') { params.value = { bodies: [...this.states.values()].filter(b=>this.#inOwnerScope(b.body)) }; held.changed = false; }
    else { params.events = held.events; params.dropped = held.dropped; held.events = []; held.dropped = 0; }
    try { this.#send({ jsonrpc: '2.0', id: randomUUID(), method: 'sense', params }); }
    catch { this.#disconnect(); }
  }
  #chat(params) {
    const message = params?.message;
    if (!this.ready || params.thread !== this.thread || message?.role !== 'cogent' || !Number.isSafeInteger(message.seq) || message.seq <= this.chatSeq || typeof message.text !== 'string') return;
    this.chatSeq = message.seq;
    const custody=this.replyCustody,body=custody?.body ?? this.chatBody;
    this.explicitReplies ||= [...this.bodies.values()].filter(b=>b.owner?.player===this.chatOwner && this.connector.routes.has(b.body)).length>1;
    if(this.explicitReplies)return; // Explicit body-bound mc_reply owns multi-helper delivery, never untagged conversation prose.
    if(custody && (this.admittedCommands?.get(body)!==custody.order || custody.epoch!==this.epoch || custody.thread!==this.thread || custody.threadGeneration!==(this.threadGeneration??0) || custody.route!==this.connector.routes.get(body)))return;
    if (!body || this.owners.get(body) !== this.chatOwner || this.chatBusy) return;
    this.replyPending=false;
    this.chatBusy = true;
    // Connector applies schema, live capability, pacing, OwnerTextGate and moderation.
    this.connector.act('mc.reply', body, { text: message.text }).then(result => {
      this.emit('chat-result', result);
    }).catch(() => this.emit('status', { state: 'chat-not-delivered' })).finally(() => { this.chatBusy = false; });
  }
}
