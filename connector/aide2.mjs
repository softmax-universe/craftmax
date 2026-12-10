// AIDE 2 app boundary. Adapter transport and all text authority stay in Connector.
// Contract: aide-sdk v0.6.0 PROTOCOL.md; aide-harness-v4 a95c881.
import { EventEmitter } from 'node:events';
import {AreaClears,clearActuator,clearSensor,supportsClear} from './area-clear.mjs';
import {CreativeBuilds,buildActuator,buildSensor,supportsBuild} from './creative-build.mjs';
import {previewApproval} from './creative-preview.mjs';
import { createHash, randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { schemas, opNames, actionSchema, eventSchema, validateParams } from '../driver/src/schema.mjs';
import { parseFrame, IngressBudget } from './security.mjs';
import { recipeArgs, queryRecipe } from './recipes.mjs';
import { ownerPreemptionGuide } from './owner-preemption.mjs';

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
export const clearGuide = 'For "clear the structures", preserve the ground, not all matching stone. First pull mc_query with {body, deadline_s: 10, args: {what: "ground"}} from an open ground column next to the structures. ground.pos.y is a local support block Y, not feet Y or a terrain classifier: a roof is a roof, and null means unknown. Confirm the surface against visible neighbouring floor cells; if unknown, on a roof, uneven, or ambiguous, ask the owner to identify the protected floor naturally, then observe and confirm its surface Y before clearing; never ask for numeric coordinates. Set floor_y to that confirmed surface Y and the box bottom to surface+1. Keep that floor fixed throughout all chunks of the same clearing job; never lower it as the helper descends. Example confirmed ground Y=76: {x:1,y:77,z:1,x2:3,y2:79,z2:3,floor_y:76}. Every cell at or below floor_y is excluded by the adapter, even if the box accidentally overlaps it. Use at most 96 cells in the original box per action. Do not substitute mc_collect or unbounded mc_dig to clear structures; ground excavation requires explicit owner intent and a separately confirmed lower bound. Verify all structure cells are air and the floor unchanged; terminal receipts cover only eligible cells and are not proof about omitted cells.';
export const followGuide = 'mc_follow action args are {player, dist, seconds}, not duration_s: player is optional and defaults to this body\'s owner; if supplied use observed mc_state data.owner.player, never invent IDs. For mc_goto omit both coordinates and player to come to the owner. A follow not_in_claim with note "supplied player ID is not this body\'s owner" means the target ID is wrong, not that the requester is not the owner. Other not_in_claim refusals (such as outside roam area) are not identity errors and must not trigger an identity retry. For user-originated owner chat, read mc_state and retry with its owner.player only after that explicit target-mismatch rejection; never tell the user they are not the owner. dist is 2..8 blocks, seconds is 1..60. Set deadline_s >= seconds (maximum 60); the default 30 is insufficient for longer follows. wait_for: "started" returns a matching task observation (source: "observation", status: "started"), not completion. The default wait_for: "completed" waits for the terminal Connector outcome; inspect source and result.status/code. Use mc_stop with args: {} to stop, not another follow or a replay.';
export const buildGuide = 'mc_fill_area, mc_blueprint and mc_clear_area each act on one axis-aligned box of at most 96 cells; there is no shape or likeness primitive. Before building a requested figure (an animal, statue or object), write a part plan in world coordinates: name each part, its box corners and block, and check the parts read as the figure. A four-legged animal is longer than it is tall along x or z: a horizontal body box raised on four one-block legs at its corners, with a smaller head box at one end of the body, offset forward and at or above body height. Use different blocks for distinct features where the requested look needs them. Build parts bottom-up as separate actions. Any part whose receipt is not done, or which reports skipped cells, leaves the figure incomplete: report which parts were built and which failed from the receipts, and never describe the result as the requested figure unless every planned part succeeded.';
export const replyGuide = 'mc_reply action args are {text}: it speaks one line in Minecraft chat to the selected body\'s owner, distinct from AIDE conversation send_message. Host-pinned chat delivery may also render conversation messages to its pinned owner; do not duplicate a delivery via both paths. OwnerTextGate and moderation may suppress, drop or rewrite text; never bypass them. Report only the adapter receipt\'s result.evidence.shown and result.evidence.moderation (passed or rewritten), not the requested text as if shown. Local dispositions are not adapter receipts; uncertain actions or chat must not be replayed.';
export const conciseReplyGuide = 'All Cogent replies, including typed chat, should be pithy by default. The Speaker FastLoop should use one short, natural sentence (about 10-25 words) for normal acknowledgements or updates, and at most two short sentences for necessary clarifications. Give a direct acknowledgement plus the action or clarification, without repeating the full plan. Drop boilerplate such as "I will report what succeeds or fails" and "Nothing is built yet". Never ask for numeric coordinates; use observed world/gaze context or a natural location clarification. Keep internal task IDs in tool context rather than user-facing prose. Report uncertainty, refusals and receipt-confirmed outcomes honestly; brevity never grants action authority or proves completion.';
// Frozen hello text is part of the recorded blocker inputs. New player-facing
// guidance travels per turn, without invalidating historical prompt hashes.
export const companionReplyGuide = 'For every player chat turn, typed or voice, speak as their companion in first person: "I\'m here", not "Pip reached you". Use one short natural sentence (about 5-18 words) for normal acknowledgements or updates, at most two short sentences for necessary clarifications; give more detail only when asked. Keep job/task IDs (including hex IDs), adapter, receipt, goal, builder task, floor_y and raw (x, y, z) coordinates in tool context, never player-facing chat unless the player explicitly asks for coordinates or debug info. Never ask for numeric floor Y, a Y level or corner coordinates; use observed world/gaze context. Silently preserve the ground: do not say "The ground stays untouched". Drop boilerplate such as "Nothing is built yet", "Nothing will resume unless you ask" and "I\'ll report what succeeds or fails". These player-facing rules also apply when tool guidance asks you to describe cancellation or report receipts: say what I did or could not do naturally, without narrating goal/task plumbing. For "this horse", "that tower" or another object, animal or building, consider block-built structures, especially recently built ones, not just living mobs. Use recent build context and visible observations; an empty mob query does not mean the structure is absent. If genuinely ambiguous, ask visually: "The grey horse or the brown one?" For clearing, a flying helper hovering above ground.pos.y is normal, not floor ambiguity. In confirmed capabilities.creative === true sandbox mode, trust mc_query {what: "ground"} on observed flat ground and start clearing above it immediately with one short acknowledgement; do not require a region/floor/filter confirmation questionnaire. Derive bounds and block filters from observed world/gaze and recent builds, never invent them. For an unknown surface, roof, uneven terrain or genuinely ambiguous raised platform, inspect first and, only if needed, ask naturally: "Clear down to the stone floor?" Keep the protected floor fixed across chunks and respect claim, reach, capability and cancellation guards. Be honest about uncertainty, refusals and confirmed outcomes: acknowledgement is not completion, and brevity never grants action authority or permits replay.';
export const voiceReplyGuide = 'For chat turns whose context.source is "voice", the Speaker FastLoop should use one short sentence for normal replies, at most 1-2 short, natural sentences for a necessary clarification: a direct acknowledgement plus the action or clarification. No long paragraphs, lists, numeric coordinates or spoken IDs; describe locations naturally. Keep receipt uncertainty and safety clarifications honest; brevity never grants action authority or proves completion. The default concise guidance also applies to typed chat.';
const blockerGuide = 'Explain a blocked request from the selected body\'s latest observed data.task, activity.operation and actual source/status/code receipt, not a guessed mode. A non-null data.task identifies active adapter work; activity.operation, when present, correlates that exact task ID to an issued operation (for example mc.clear_area means a clear job). Briefly name the observed job and offer to cancel it before coming/following, keeping its task ID in internal tool context. If the operation is unknown, say the job is unknown; do not invent its kind or speak its task ID. A cached observation is not proof the job is still running or has completed. away_work only governs work while the owner is offline: on permits bounded offline work, not a reason an online owner cannot be reached. Never invent a setting or claim an omitted setting was observed; missing presence or an unexplained refusal means the blocker is unknown. Distinguish busy from owner_away, away_cap and no_owner_online using actual receipts. Do not stop work for a status question; after the owner accepts cancellation, require a successful terminal mc_stop receipt before replacement work and never claim cancellation from intent alone.';

export const recipeGuide = 'Pull mc_recipe with {item: "stone_bricks"} for exact vanilla 1.21.8 alternatives, yields, ingredient tags, grids and workstations; {item: "lantern", count: 12, mode: "plan"} returns a bounded from-scratch advisory chain via planCraftChain, base materials and fuel. Bare or minecraft: item IDs are accepted here only. recipe_choices maps output item to recipe ID; ingredient_choices maps tag name (without #) to one concrete member. Defaults are deterministic, not globally optimal. Query a dynamic recipe via {recipe: "armor_dye"}; component/remainder recipes cannot be plain-stack plans. No body is needed, no world query/action is sent, and server data packs may differ. Plans do not prove inventory, workstation access or execution; use fresh observations and only advertised actions, inspect real receipts, never replay uncertainty.';
export const paletteGuide = 'Building palette/material chains (survival): logs -> 4 matching planks; 6 spruce_planks -> 4 spruce_stairs; 6 oak_planks -> 3 oak_door; 4 oak_planks + 2 stick -> 3 oak_fence; 4 stone -> 4 stone_bricks (2x2); cobblestone smelts to stone, sand/red_sand smelts to glass, 6 glass -> 16 glass_pane; 8 iron_nugget + 1 torch -> 1 lantern. Tables, furnaces/fuel and stonecutters are prerequisites where the recipe says so; stonecutting often improves stair yield. Use stone_bricks for masonry, oak_planks for floors/walls, spruce_stairs for pitched roofs, glass_pane for windows, lantern for light, oak_door for entrances and oak_fence for rails. In confirmed creative mode with an advertised creative placement capability, place the final block/material directly; do not invent a survival craft prerequisite. Creative does not bypass claim, reach, capability or placement-state constraints. In survival, plan/acquire/craft then place; a recipe result is not permission or proof of a craft. Query mc_recipe rather than guess other materials or quantities.';

export const creativeClearGuide = 'For a whole-area excavation use mc_clear ONCE with explicit inclusive min/max, preserved floor and blocks allowlist, rather than guessing hundreds of mc_clear_area boxes. Discover the body first. Poll mc_clear_status by job_id: cells_done/total is receipt-confirmed progress, not estimated time. mc_stop preempts immediately; wait for its receipt. Only done:true means the region is finished. Transport recovery inspects current cells after Stop; never replay old child IDs. Derive region and block filters from observed world/gaze or recent builds. In confirmed capabilities.creative === true sandbox mode, trust mc_query {what: "ground"} on observed flat ground and start above ground.pos.y immediately; hovering above it is normal for a flying helper, not ambiguity. Do not require a region/floor/filter confirmation questionnaire. Keep the protected floor fixed across chunks. If the surface is unknown, a roof, uneven or a genuinely ambiguous raised platform, inspect and ask only what remains unclear in plain visual terms ("Clear down to the stone floor?"), never numeric floor Y, Y levels or corner coordinates. Preserve claim, reach and capability guards; creative mode does not authorize guessing bounds or excavation below the floor.';

// Legacy non-creative registration stays byte-stable for recorded clear inputs.
export const typedClearGuide = 'For a whole-area excavation use mc_clear ONCE with explicit inclusive min/max, preserved floor and blocks allowlist, rather than guessing hundreds of mc_clear_area boxes. Discover the body first. Poll mc_clear_status by job_id: cells_done/total is receipt-confirmed progress, not estimated time. mc_stop preempts immediately; wait for its receipt. Only done:true means the region is finished. Transport recovery inspects current cells after Stop; never replay old child IDs. Confirm ambiguous region/floor/filter with the owner before starting destructive work.';

export const typedBuildGuide = 'mc_build is a local typed controller job, not a server capability. Plan a figure as a voxel design, preview/critique it and obtain exact owner approval first. Pull mc_build_status with the returned job_id; only done:true verifies all cells. skipped means observed already correct, not failed placement. Report placed/skipped/refused/missing materials honestly. mc_stop cancels the job. Without a trusted preview approval host, no build is admitted.';

export const cogentGuides = Object.freeze(['CraftMax owns this hello guide and schemas; no app-specific standing instructions are required. Names replace wire dots with underscores (mc_goto = mc.goto).',
      discoveryGuide, stateGuide, blockerGuide,
      'Act accepts {body, deadline_s, args} or unambiguous {body, ...actionArgs}; deadline_s defaults to 30 seconds. mc_query pull requires the full {body, deadline_s, args} envelope with no default deadline. Normalized requests must pass the strict CraftMax spec and advertised limits. Only live advertised actuators exist, and the selected body must advertise the operation.',
      followGuide, replyGuide, conciseReplyGuide, voiceReplyGuide, buildGuide, clearGuide, recipeGuide, paletteGuide, ownerPreemptionGuide,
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
export function registration(connector, app = { id: 'craftmax', name: 'CraftMax', version: '0.1', kind: 'minecraft' }, {builds = false} = {}) {
  const supported = new Set([...connector.routes.values()].flatMap(r => r.capabilities.ops));
  const sensors = ['mc.state', ...events].map(op => {
    const schema = eventSchema(op);
    const value = inline(schema, schema.$id);
    value.properties.server = { type: 'string' };
    value.required = [...value.required, 'server'];
    if (op === 'mc.state') value.properties.activity = {
      description:'App-only correlation of the latest observed task, not a terminal receipt or a freshness guarantee. Omitted for idle state; operation omitted when no matching current-session pending action is known.',
      type:'object',additionalProperties:false,required:['task_id'],properties:{
        task_id:{type:'string',minLength:1,maxLength:128},
        operation:{type:'string',enum:opNames()},
      },
    };
    const context = op === 'mc.state' ? ` ${discoveryGuide} ${stateGuide} ${blockerGuide}`
      : op === 'body.appeared' ? ` ${discoveryGuide}`
      : op === 'body.gone' ? ' This body is no longer live; rediscover before new actions.' : '';
    return { name: aideName(op), description: `${op}: ${schema.description}${context}`,
      subscribe: { reports: op === 'mc.state' ? 'state' : 'events', min_interval_ms: 50 },
      ...(op === 'mc.state' ? { pull: { args: { type: 'object', additionalProperties: false, properties: { body: inline(actionSchema('mc.stop'), actionSchema('mc.stop').$id).properties.body } } } } : {}),
      value: op === 'mc.state' ? { type: 'object', required: ['bodies'], additionalProperties: false,
        properties: { bodies: { type: 'array', maxItems: 256, items: value } } } : value };
  });
  sensors.push({
    name: 'mc_bodies',
    description: `Pull {} to list live CraftMax helper bodies with body ID (h_...), display name, kind, owner.player (p_...), and capabilities. ${discoveryGuide}`,
    pull: { args: { type: 'object', additionalProperties: false, properties: {} } },
  });
  const query = actionSchema('mc.query');
  // Keep the read-only query registered even while disconnected; dispatch fails closed.
  sensors.push({ name: 'mc_query', description: `${query.description} ${stateGuide} ${clearGuide}`, pull: { args: describedArgs(query) } });
  if(builds)sensors.push(structuredClone(buildSensor));
  sensors.push(structuredClone(clearSensor));
  const localClear = [...connector.routes.values()].some(supportsClear) ? [structuredClone(clearActuator)] : [];
  const localBuild = builds && [...connector.routes.values()].some(supportsBuild) ? [structuredClone(buildActuator)] : [];
  sensors.push({ name: 'mc_recipe', description: recipeGuide, pull: { args: structuredClone(recipeArgs) } });
  return { app: structuredClone(app),
    guide: [...cogentGuides.slice(0, -1),
      ...(localClear.length ? [[...connector.routes.values()].some(r => supportsClear(r) && r.capabilities.creative === true) ? creativeClearGuide : typedClearGuide] : []),
      ...(builds ? [typedBuildGuide] : []), cogentGuides.at(-1)].join('\n\n'),
    sensors, actuators: [...localClear, ...localBuild, ...opNames().filter(op => op !== 'mc.query' && supported.has(op)).map(op => {
      const s = op === 'mc.preview' ? structuredClone(actionSchema(op)) : actionSchema(op);
      if(op === 'mc.preview')s.properties.args.properties.op.enum=['show','begin','append','commit','status'];
      const context = op === 'mc.follow' ? `${followGuide} ${blockerGuide}` : op === 'mc.reply' ? `${replyGuide} ${blockerGuide}`
        : op === 'mc.clear_area' ? `${buildGuide} ${clearGuide}`
        : ['mc.fill_area', 'mc.blueprint'].includes(op) ? buildGuide
        : op === 'mc.stop' ? `Stop the selected live body with args: {}; inspect the terminal receipt, not a follow-start observation. ${ownerPreemptionGuide}` : '';
      return { name: aideName(op), description: `${op}: ${s.description} ${context} Use only a discovered live body that advertises this operation; never guess IDs.`, args: actArgs(s, op === 'mc.follow') };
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

/** Exclusive lifecycle owner of a Connector authorized for this workspace.
 * No offline action/chat queue, no history replay, no synthesized endpoint receipts.
 * chatBody + chatOwner must both be pinned by the trusted host, or chat is disabled.
 */
export class Aide2Bridge extends EventEmitter {
  #token;
  constructor({ connector, platformURL, workspaceId, token, app, chatBody, chatOwner,
    reconnectMs = 1000, timeoutMs = 10_000, maxRequests = 1024,
    emptyCatalogGraceMs = reconnectMs >= 500 ? 15_000 : 0, buildApproval }) {
    super();
    this.url = relayURL(platformURL, workspaceId);
    if (typeof token !== 'string' || !token || /\s/.test(token)) throw Error('invalid relay credential');
    if (!connector?.routes || typeof connector.act !== 'function') throw Error('Connector required');
    if ((chatBody !== undefined || chatOwner !== undefined) &&
        (typeof chatBody !== 'string' || !chatBody || typeof chatOwner !== 'string' || !chatOwner)) throw Error('pin both chatBody and chatOwner');
    for (const n of [reconnectMs, timeoutMs, maxRequests]) if (!Number.isSafeInteger(n) || n < 1) throw Error('invalid bridge limit');
    if (!Number.isSafeInteger(emptyCatalogGraceMs) || emptyCatalogGraceMs < 0) throw Error('invalid bridge limit');
    Object.assign(this, { connector, app, chatBody, chatOwner, reconnectMs, timeoutMs, maxRequests, emptyCatalogGraceMs });
    if(buildApproval !== undefined && typeof buildApproval !== 'function')throw Error('invalid build approval port');
    this.clears=new AreaClears(connector);
    this.explicitBuildApproval=!!buildApproval;
    this.buildApproval=buildApproval??previewApproval(connector);
    this.builds=new CreativeBuilds(connector,this.buildApproval);
    this.#token = token;
    this.running = false; this.epoch = 0; this.bound = false; this.present = null;
    this.registered = null; this.registering = false; this.emptyCatalogTimer = null;
    this.pending = new Map(); this.answered = new Map(); this.emergency=new Map();
    this.subscriptions = new Map(); this.states = new Map(); this.owners = new Map(); this.bodies = new Map();
    this.onNotification = e => this.#event(e);
    this.onStatus = () => { this.#prune(); this.#register(); };
  }
  start() {
    if (this.running) return;
    this.running = true;
    this.clears??=new AreaClears(this.connector);
    this.connector.on('notification', this.onNotification);
    this.connector.on('status', this.onStatus);
    this.connector.start(); this.#dial();
  }
  stop() {
    this.running = false; clearTimeout(this.retry); clearTimeout(this.emptyCatalogTimer); this.emptyCatalogTimer = null;
    this.connector.off('notification', this.onNotification);
    this.connector.off('status', this.onStatus);
    this.#disconnect();
  }
  #clearSubscriptions() {
    for (const held of this.subscriptions.values()) clearTimeout(held.timer);
    this.subscriptions.clear();
  }
  #reset() {
    this.epoch++; this.ready = false; this.thread = null; this.chatSeq = 0;
    this.#clearSubscriptions();
    for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(refusal('closed')); }
    this.pending.clear(); this.answered.clear(); this.emergency=new Map();
    this.states.clear(); this.owners.clear(); this.bodies.clear();
    this.clears?.close();
    this.clears=this.running?new AreaClears(this.connector):null;
    this.builds?.close();
    this.builds=this.buildApproval ? new CreativeBuilds(this.connector,this.buildApproval) : null;
    this.connector.stop();
  }
  #disconnect(expected = this.ws) {
    if (expected !== this.ws) return;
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
  #request(method, params) {
    if (this.pending.size >= this.maxRequests) return Promise.reject(refusal('busy'));
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(refusal('timeout')); }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try { this.#send({ jsonrpc: '2.0', id, method, params }); }
      catch (e) { clearTimeout(timer); this.pending.delete(id); reject(e); }
    });
  }
  #dial() {
    if (!this.running || this.ws) return;
    const ws = this.ws = new WebSocket(this.url, AIDE_SUBPROTOCOL, { maxPayload: 65_536, perMessageDeflate: false, handshakeTimeout: this.timeoutMs, autoPong: false });
    const budget = new IngressBudget(100, 200);
    this.handshake = setTimeout(() => this.#disconnect(ws), this.timeoutMs);
    ws.on('open', () => { if (this.ws === ws) { this.connector.start(); this.#send({ auth: { token: this.#token } }); } });
    ws.on('message', (data, binary) => {
      if (this.ws !== ws) return;
      try {
        if (!budget.accept()) throw Error('ingress');
        const m = parseFrame(data, binary);
        if (!object(m)) throw Error('object required');
        this.#receive(m);
      } catch { this.#disconnect(ws); }
    });
    ws.on('ping', data => { if (this.ws === ws) { if (budget.accept()) ws.pong(data); else this.#disconnect(ws); } });
    ws.on('pong', () => { if (this.ws === ws && !budget.accept()) this.#disconnect(ws); });
    ws.on('error', () => this.#disconnect(ws));
    ws.on('close', code => {
      if (this.ws !== ws) return;
      // Credential/protocol refusals need host repair, not an endless auth retry.
      if ([1008, 4001, 4003].includes(code)) { this.stop(); this.emit('status', { state: 'refused' }); }
      else this.#disconnect(ws);
    });
  }
  #receive(m) {
    if (m.binding) {
      if (this.bound || m.binding.version !== AIDE_VERSION || !Number.isSafeInteger(m.binding.max_message_bytes) || m.binding.max_message_bytes < 1) throw Error('binding');
      this.bound = true; this.maxBytes = m.binding.max_message_bytes;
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
    if (m.method === 'chat.state') return; // Status carries no action authority.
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
    const params = registration(this.connector, this.app, {builds:!!this.builds&&(this.explicitBuildApproval||[...this.connector.routes.values()].some(r=>supportsBuild(r)&&r.capabilities.ops.includes("mc.preview")))}), encoded = registrationDigest(params);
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
      if (this.thread !== result.chat.thread) this.chatSeq = 0;
      this.thread = result.chat.thread;
      if (Number.isSafeInteger(result.chat.last_seq)) this.chatSeq = Math.max(this.chatSeq, result.chat.last_seq);
      this.ready = true; this.registered = encoded;
      for (const sensor of this.subscriptions.keys()) this.#push(sensor);
      this.emit('status', { state: 'ready' });
    }).catch(e => {
      if (this.epoch !== epoch) return;
      this.emit('status', { state: e.code === 'starting' ? 'starting' : 'registration-failed' });
      if (e.code !== 'starting') this.#disconnect();
    }).finally(() => {
      if (this.epoch !== epoch) return;
      this.registering = false;
      // A route changed while hello was in flight: publish the current union.
      if (this.ready) this.#register();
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
    if(!validateParams('mc.stop',p).ok || !this.connector.routes.get(p.body)?.capabilities.ops.includes('mc.stop'))return null;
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
    if (method === 'pull' && params.sensor === 'mc_recipe') return { value: queryRecipe(params.args) };
    if (method === 'pull' && params.sensor === 'mc_bodies') {
      const p = params.args === undefined ? {} : params.args;
      if (!object(p) || Object.keys(p).length > 0) throw refusal('invalid');
      return { value: { bodies: [...this.bodies.values()] } };
    }
    if (method === 'pull' && params.sensor === 'mc_state') {
      const p = params.args === undefined ? {} : params.args;
      if (!object(p) || Object.keys(p).some(k => k !== 'body')) throw refusal('invalid');
      if (p.body !== undefined) {
        if (!validateParams('mc.stop', { body: p.body, deadline_s: 1, args: {} }).ok) throw refusal('invalid');
        const st = this.states.get(p.body);
        return { value: { bodies: st ? [st] : [] } };
      }
      return { value: { bodies: [...this.states.values()] } };
    }
    if(method === 'pull' && params.sensor === 'mc_clear_status')return {value:this.clears.status(params.args)};
    if(method === 'act' && params.actuator === 'mc_clear') {
      if(this.builds?.active(params.args?.body))throw refusal('busy');
      return {result:this.clears.start(params.args)};
    }
    if(method === 'pull' && params.sensor === 'mc_build_status') {
      if(!this.builds)throw refusal('not_found');
      return {value:this.builds.status(params.args)};
    }
    if(method === 'act' && params.actuator === 'mc_build') {
      if(!this.builds)throw refusal('not_found');
      if(this.clears.active(params.args?.body))throw refusal('busy');
      return {result:await this.builds.start(params.args)};
    }
    const op = method === 'pull' ? (params.sensor === 'mc_query' ? 'mc.query' : null) : opNames().find(op => op !== 'mc.query' && aideName(op) === params.actuator);
    if (!op) throw refusal('not_found');
    const envelope = params.args;
    if (!object(envelope)) throw refusal('invalid');
    const { wait_for = 'completed', ...action } = envelope;
    if (!['started', 'completed'].includes(wait_for) || (op !== 'mc.follow' && envelope.wait_for !== undefined)) throw refusal('invalid');
    const p = method === 'act' ? normalizeAct(action) : action;
    if (!validateParams(op, p).ok) throw refusal('invalid');
    if(op === 'mc.preview' && !['show','begin','append','commit','status'].includes(p.args.op))throw refusal('not_found');
    if (wait_for === 'started' && p.deadline_s < p.args.seconds) throw refusal('invalid');
    if (!this.connector.routes.get(p.body)?.capabilities.ops.includes(op)) throw refusal('not_found');
    if(this.clears.active(p.body)) {
      if(op !== 'mc.stop')throw refusal('busy');
      return {result:await this.clears.stop(p.body)};
    }
    if(this.builds?.active(p.body)) {
      if(op !== 'mc.stop')throw refusal('busy');
      return {result:await this.builds.stop(p.body)};
    }
    let started;
    const confirmation = new Promise(resolve => { started = resolve; });
    const terminal = this.connector.act(op, p.body, p.args, { deadline_s: p.deadline_s, safetyStop:op === 'mc.stop',
      ...(wait_for === 'started' ? { onStarted: started } : {}) });
    // Connector retains the terminal waiter/deadline and never replays the action.
    const result = await (wait_for === 'started' ? Promise.race([confirmation, terminal]) : terminal);
    return method === 'pull' ? { value: result } : { result };
  }
  #prune() {
    let changed = false;
    for (const body of this.states.keys()) if (!this.connector.routes.has(body)) { this.states.delete(body); changed = true; }
    for (const body of this.owners.keys()) if (!this.connector.routes.has(body)) this.owners.delete(body);
    for (const body of this.bodies.keys()) if (!this.connector.routes.has(body)) this.bodies.delete(body);
    const held = this.subscriptions.get('mc_state'); if (held && changed) { held.changed = true; this.#push('mc_state'); }
  }
  #event({ server, message }) {
    const { method, params } = message;
    if (method === 'body.appeared' || method === 'body.gone')this.builds?.gone(params.body);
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
      });
    }
    if (method === 'body.appeared' || method === 'body.gone') this.#prune();
    if (method === 'mc.state') {
      if (this.states.size >= 256 && !this.states.has(params.body)) { this.#disconnect(); return; }
      const state = {server, ...structuredClone(params)};
      if (params.data.task !== null) state.activity = this.connector.pendingTask(params.body,params.data.task)
        ?? {task_id:params.data.task};
      this.states.set(params.body, state);
      if (params.data.owner.player) this.owners.set(params.body, params.data.owner.player);
    }
    const sensor = aideName(method), held = this.subscriptions.get(sensor);
    if (held) {
      if (sensor === 'mc_state') held.changed = true;
      else {
        held.events.push({ server, ...structuredClone(params) });
        if (held.events.length > 64) { held.events.shift(); held.dropped++; }
      }
      this.#push(sensor);
    }
    if (method === 'body.appeared' || method === 'body.gone') this.#register();
    if (method === 'mc.heard' && params.body === this.chatBody && params.data.player === this.chatOwner && this.owners.get(params.body) === this.chatOwner && this.ready) {
      // Adapter-origin addressed owner chat only. Never buffer/replay while absent.
      this.#request('chat.send', { text: params.data.text, context: { body: params.body, server, at: params.at, reply_guidance: companionReplyGuide } })
        .catch(e => this.emit('status', { state: 'chat-not-delivered', code: e.code }));
    }
  }
  #push(sensor) {
    const held = this.subscriptions.get(sensor);
    if (!held || held.timer || !this.ready || (sensor === 'mc_state' ? !held.changed : !held.events.length)) return;
    const wait = held.last + held.intervalMs - performance.now();
    if (wait > 0) { held.timer = setTimeout(() => { held.timer = null; this.#push(sensor); }, wait); return; }
    held.last = performance.now();
    const params = { sensor, seq: ++held.seq };
    if (sensor === 'mc_state') { params.value = { bodies: [...this.states.values()] }; held.changed = false; }
    else { params.events = held.events; params.dropped = held.dropped; held.events = []; held.dropped = 0; }
    try { this.#send({ jsonrpc: '2.0', id: randomUUID(), method: 'sense', params }); }
    catch { this.#disconnect(); }
  }
  #chat(params) {
    const message = params?.message;
    if (!this.ready || !this.chatBody || params.thread !== this.thread || message?.role !== 'cogent' || !Number.isSafeInteger(message.seq) || message.seq <= this.chatSeq || typeof message.text !== 'string') return;
    this.chatSeq = message.seq;
    if (this.owners.get(this.chatBody) !== this.chatOwner || this.chatBusy) return;
    this.chatBusy = true;
    // Connector applies schema, live capability, pacing, OwnerTextGate and moderation.
    this.connector.act('mc.reply', this.chatBody, { text: message.text }).then(result => {
      this.emit('chat-result', result);
    }).catch(() => this.emit('status', { state: 'chat-not-delivered' })).finally(() => { this.chatBusy = false; });
  }
}