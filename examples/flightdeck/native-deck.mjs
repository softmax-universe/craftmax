import { NativeOwner, initializeNativeRoot } from './native-owner.mjs';
import { NativeParcels } from './native-parcels.mjs';
import {TurnLatency, acknowledgeTurn, latencyDispatch} from './turn-latency.mjs';
import { ownerCanWork } from './owner-work.mjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NativeProduct, NATIVE_PRODUCT_SOURCES } from './native-product.mjs';
import { validNativeChat } from './native-chat-text.mjs';
import { StaleVoiceCapture } from './voice-session.mjs';
import { kbSkill } from './minecraft-kb.mjs';
import { runConcierge, summarizeRequests } from './fast-concierge.mjs';
import { flightdeckVoiceContext, captureVoiceAdmission } from './voice-context.mjs';
import { nativeModels } from './native-models.mjs';
import { bindFsfBody } from './fsf-body.mjs';
import { bindFsfEvents } from './fsf-events.mjs';
import { createNativeIntentFeed } from './native-intent.mjs';
import { addressedHelper } from './helper-address.mjs';
import { spatialTarget } from './spatial-target.mjs';
import { actionOutcome } from './outcome.mjs';
import catalog from '../../coglets/minecraft-product/catalog.json' with {type:'json'};
import { buildPlanSummary } from './architectural-summary.mjs';
import { projectMemory } from './memory-inspector.mjs';
import {configuredWorldMemory} from './world-memory.mjs';
import { watchNativeTurn, emitNativeWatchdogAction, settleNativeTurn } from './native-watchdog.mjs';
import { BuildRegistry, WORLD_COGLET } from './build-registry.mjs';
import { playProfile, replyModeForBody } from '../../connector/play-profile.mjs';
import { NativeTelemetry } from './native-telemetry.mjs';
import { NativeFactoryPatches } from './native-factory-patches.mjs';
import { capabilityTickets } from './factory-tickets.mjs';
import { COGLET_REVISION } from './coglet-host.mjs';
import { helperSpawn } from './helper-spawn.mjs';
import { sanitize } from './diagnostic-sanitize.mjs';
import { conciergeFace, boundedFaceReply } from './concierge-face.mjs';
export async function nativeDeck({ env, directory, connector, sidecar, body, owner, modelPort,
  createHost, sendSpawn, createHud = () => null, faceReplyTimeoutMs = 5000 }) {
  if ((body !== undefined && !/^h_[0-9A-Za-z_-]{1,70}$/.test(body)) || !/^p_[0-9A-Za-z_-]{1,70}$/.test(owner))
    throw Error('Invalid native body/owner identity');
  sidecar.latency ??= new TurnLatency({emit:(type,data)=>sidecar.emit(type,data)});
  const port = await nativeModels({ env, directory, modelPort });
  // memory/world: one registry per owner so every helper knows the structures any helper built.
  const buildRegistry = new BuildRegistry({ file: join(directory, 'build-registry', `${createHash('sha256').update(JSON.stringify({ owner, world: env.CRAFTMAX_WORLD ?? null })).digest('hex')}.json`),
    onUpdate: entry => { if (closing) return; sidecar.emit('memory.world', entry);
      sidecar.emit('coglet.status', { name: WORLD_COGLET, health: 'running', class: 'memory', calls: buildRegistry.builds.length }); } });
  sidecar.memoryContext = {owner,skills:catalog.skills,worldMemory:configuredWorldMemory(env,directory,owner),buildRegistry};
  const lastDisposition = new Map(), heldReply = new Map(), lastMission = new Map(), unshown = new Map(); // unshown: target -> Set of missions whose latest reply the owner never saw
  const intents = createNativeIntentFeed(sidecar, { selected: () => activeBody, pinCustody: pinIntent });
  const closeIntent = intents.close; // Custody loss also forgets the last guest disposition.
  intents.close = target => { lastDisposition.delete(target); lastMission.delete(target); heldReply.delete(target); unshown.delete(target); if (faceLabel?.body === target) faceLabel = undefined; closeIntent.call(intents, target); };
  const bodies = new Map(), states = new Map(), stateRoutes = new Map(), products = new Map(), ingresses = new Map(), appearances = new Map();
  let activeBody = body, selection = {}, closed = false, faceLabel, transitioning = false;
  let chatAdmission = {}, autoSelect = body === undefined, discoveredBody, closing;
  let steering = {}; const observedRoutes = new Map(), voiceTurns = new Map(), custody = new Map();
  const factoryPatches = new NativeFactoryPatches();
  const telemetry = new NativeTelemetry({ body: () => activeBody, outcome: actionOutcome,
    scope: target => sidecar.inspectorScope?.(target), emit: (type, data, scope) => sidecar.emit(type, data, scope),
    xray: () => sidecar.slowSnapshot(nativeSlowContext()), factoryTickets: () => capabilityTickets(directory, { limit: 16 }),
    skills: catalog.skills, patchSnapshot: () => factoryPatches.snapshot() });
  telemetry.start();
  let hud = body ? hudFor(body) : null, hudCustody;
  const directWork = new Map(), inventories = new Map(), currentTurns = new Map();
  const retiring = new Map(), startups = new Map(), bootStops = new Map(), recoveries = new Set(), watchdogTurns = new Map();
  const pendingStartups = new Set(), startupTails = new Map(), automaticAttempts = new Map();
  const bin = env.COGLET_BIN ?? fileURLToPath(new URL('../coglet-companion/target/release/craftmax-coglet-companion', import.meta.url));
  const brain = new NativeOwner({ owner, directory, env, bin, createHost, refresh,
    emit: (type, data) => { if (!closing) sidecar.emit(type, data); } });
  Object.assign(sidecar.memoryContext, { requestMemory: brain.requestMemory, ownerProfile: brain.profile });
  const busy = target => directWork.has(target) || parcels.assigned(target) ||
    !!(products.get(target)?.turnBusy || products.get(target)?.pausing);
  const parcels = new NativeParcels({ changed: refresh, workers: (leader, op) =>
    [...products.values()].filter(p => p !== leader && isLive(p.body) && p.current(p.epoch) &&
      !busy(p.body) && !startups.has(p.body) && !p.needsRecovery && !p.needsCancel && !p.guestFailed &&
      p.playProfile === leader.playProfile && p.advertisedOps?.includes(op) && p.advertisedOps.includes('mc.stop')) });
  function retire(target) {
    parcels.interrupt(target);
    telemetry.clearPlannerInput(target);
    const product = products.get(target);
    const superseded = startups.delete(target);
    if (superseded || product) recoveries.add(target);
    if (!product) return false;
    products.delete(target);
    ingresses.get(target)?.close(); ingresses.delete(target);
    const retirement = product.close();
    retiring.set(target, retirement);
    retirement.then(() => { if (retiring.get(target) === retirement) retiring.delete(target); }, fail);
    return true;
  }
  const occupied = (body) => [...watchdogTurns].some(([target, turn]) => (!body || target === body) && turn.retiring) ||
    [...directWork].some(([target, work]) => (!body || target === body) && work.live() && !work.stopping) ||
    [...products.values()].some(p => (!body || p.body === body) && isLive(p.body) && (p.turnBusy || p.pausing || parcels.assigned(p.body)));
  const stop = async (target, { recovery = false, scoped = false } = {}) => {
    if (closing || !isLive(target)) throw Error('Pinned helper/owner is not live');
    const route = ownedRoute(target), product = products.get(target);
    const previous = bootStops.get(target);
    if (!recovery && !scoped) chatAdmission = {}; // Cancel queued chat even when sharing an in-flight Stop.
    if (previous?.route === route && previous.generation === custody.get(target) &&
      (previous.pending || startups.has(target))) return previous.result;
    const priorGeneration = custody.get(target);
    if (!recovery) custody.set(target, {});
    const generation = custody.get(target);
    const admit = () => hasLiveOwner(target) && ownedRoute(target) === route &&
      custody.get(target) === generation;
    const reservation = directWork.get(target);
    if (reservation) reservation.stopping = true; // Fence dispatch without releasing uncertain work.
    let result;
    if (startups.has(target) || !product) {
      // No guest work is admitted during startup. Keep the Paper result for
      // guest reconciliation when a companion eventually becomes available.
      const binding = bindFsfBody({ body: target, connector: {
        routes: connector.routes, on: connector.on.bind(connector), off: connector.off.bind(connector),
        act: (op, body, args, options) => connector.act(op, body, args, {
          ...options, admit: () => {
            const fence = options.admit();
            return () => fence() && admit();
          },
        }),
      } });
      const record = { route, generation, priorGeneration, pending: true };
      record.result = binding.pause(binding.acquire('slow')).then(result =>
        result.paused && !admit() ? { ...result, paused: false, superseded: true } : result
      ).finally(() => {
        record.pending = false;
        binding.close();
      });
      bootStops.set(target, record);
      result = await record.result;
      if (result.paused && admit()) { parcels.recovered(target); intents.close(target); }
    } else {
      result = await product.pause({
        route, admit: () => hasLiveOwner(target) && ownedRoute(target) === route, onConfirmed: () => { parcels.interrupt(target); intents.close(target); },
      }, { explicit: !recovery });
    }
    if (result.paused && directWork.get(target) === reservation) directWork.delete(target);
    return result;
  };
  const fail = error => sidecar.error({ message: error.message });
  const ownedRoute = target => {
    const route = connector.routes.get(target);
    if (!closed && route?.server === 'paper' && appearances.get(target)?.route === route && bodies.get(target)?.owner?.player === owner) return route;
  };
  const roster = () => [...bodies.values()].filter(b => ownedRoute(b.body));
  // A fresh helper has no native state; production starts it only under the explicit bootstrap approval.
  const spawnAuthorized = sendSpawn && (createHost || env.CRAFTMAX_INIT === '1');
  const spawns = helperSpawn({ send: spawnAuthorized ? sendSpawn : undefined, fleet: roster, routeFor: ownedRoute,
    isOnline: target => isLive(target) && bodies.get(target)?.owner?.online === true,
    selectedBody: () => activeBody,
    sessionFor: route => {
      const transport = connector.servers?.get(route?.server);
      if (transport?.ready && !transport.draining && transport.generation === route.generation)
        return transport.hello?.session;
    },
    presenceFor: target => {
      const observed = liveState(target)?.data?.owner;
      if (observed?.player === owner && observed.online === true) return observed.presence_epoch;
    },
    selection: () => selection, select: (target, admit) => controls.selectHelper(target, admit) });
  function hasLiveOwner(target) {
    return !!ownedRoute(target) &&
      appearances.get(target)?.stoppedEpoch === undefined &&
      ownerCanWork(bodies.get(target)?.owner);
  }
  const isLive = target => !closing && hasLiveOwner(target);
  function pinIntent(target) {
    // Stop rotates admission immediately. The read-only mission remains pinned
    // to the live Paper route and journal owner until confirmation.
    const route = ownedRoute(target), product = products.get(target);
    return () => !!route && isLive(target) && ownedRoute(target) === route &&
      !!product && products.get(target) === product && !product.closed && !product.guestFailed;
  }
  function pinHelper(target, live = isLive, pinProduct = true) {
    const route = ownedRoute(target), generation = custody.get(target);
    const product = pinProduct ? products.get(target) : undefined, epoch = product?.epoch;
    const available = live(target);
    return () => available && live(target) && ownedRoute(target) === route &&
      custody.get(target) === generation && (!product || (products.get(target) === product && product.epoch === epoch));
  }
  function pinSelected(target, availableFor, pinProduct) {
    const selected = selection, live = pinHelper(target, availableFor, pinProduct);
    const available = target === activeBody;
    return () => available && selection === selected && live();
  }
  function hudFor(target) {
    // Clearing a selected body's HUD belongs to its Paper custody, even if startup removes its guest.
    return createHud(target, (_body, { clear = false } = {}) => pinSelected(target,
      target => hasLiveOwner(target) && bodies.get(target)?.owner?.online === true, !clear));
  }
  function textContext(target) {
    const metadata = bodies.get(target), route = connector.routes.get(target);
    return { owner, available: isLive(target), custody: `coglet:${sidecar.thread}:${target}:${route?.generation}`,
      policy: { data_class: metadata?.owner?.data_class, owner_online: metadata?.owner?.online === true,
        reply_allowed: metadata?.owner?.online === true && isLive(target), mode: replyModeForBody(metadata) } };
  }
  // Project what the host actually advertises/admits.
  function nativeSlowContext() {
    const route = activeBody ? ownedRoute(activeBody) : undefined, product = products.get(activeBody);
    const ops = Array.isArray(route?.capabilities?.ops) ? route.capabilities.ops : [];
    return {
      ...(route && { registration: { app: { id: 'craftmax', name: 'CraftMax native', kind: 'native' },
        actuators: ops.map(name => ({ name })), sensors: [] } }),
      nativePrompt: isLive(activeBody) && product && !product.closed ? telemetry.plannerInput(activeBody) : null,
      worldMemory: sidecar.memoryContext.worldMemory,
    };
  }
  const liveState = target => isLive(target) && stateRoutes.get(target) === ownedRoute(target)
    ? states.get(target) : undefined;
  function refresh({ publishSelection = false } = {}) {
    if (closing) return;
    spawns.reconcile();
    intents.reconcile();
    for (const [target,route] of observedRoutes) {
      if (ownedRoute(target) !== route || !isLive(target)) {
        observedRoutes.delete(target);
        sidecar.retireSpatial?.(target);
      }
    }
    const route = ownedRoute(activeBody), generation = custody.get(activeBody);
    const stopEpoch = liveState(activeBody)?.data?.owner?.stop_epoch;
    if (steering.route !== route || steering.selection !== selection || steering.generation !== generation || steering.stopEpoch !== stopEpoch)
      steering = {route,selection,generation,stopEpoch,scope:randomUUID(),used:new Set(),pending:new Set()};
    const fleet = roster().map(item => {
      const live = isLive(item.body), data = liveState(item.body)?.data;
      if (live) observedRoutes.set(item.body,ownedRoute(item.body));
      return {...item,pos:data?.pos ?? null,claim:data?.claim ?? null,live,assignment:busy(item.body) ? 'active' : 'idle'};
    });
    const metadata = ownedRoute(activeBody) ? bodies.get(activeBody) : undefined, product = products.get(activeBody);
    const current = metadata && stateRoutes.get(activeBody) === connector.routes.get(activeBody)
      ? states.get(activeBody) : undefined, inventory = inventories.get(activeBody);
    if (inventory && (!isLive(activeBody) || inventory.route !== connector.routes.get(activeBody) ||
      inventory.epoch !== product?.epoch || (current?.data?.inventory !== undefined && current.seq > inventory.seq)))
      inventories.delete(activeBody);
    const projected = inventories.has(activeBody) && current
      ? { ...current, data: { ...current.data, inventory: inventory.value } } : current;
    const models = port.snapshot();
    const previousScope = telemetry.scope();
    sidecar.emit('state.update', { status: { ...spawns.status(), body: activeBody, steering_scope: isLive(activeBody) ? steering.scope : null, mode: 'coglet', connected: isLive(activeBody),
      busy: busy(activeBody), adapter: env.ADAPTER_URL ?? 'local Fabric',
      speaker_model: models.selected.slow, factory_model: models.selected.factory, models,
      play_profile: metadata ? playProfile(metadata) : null, reply_mode: metadata ? replyModeForBody(metadata) : null },
      bodies: fleet, state: projected ?? null,
      ...(publishSelection ? { intent: intents.select(activeBody) } : {}) });
    // Publish against the newly selected helper, after the sidecar has adopted it.
    telemetry.roster(fleet.filter(item => item.live));
    if (previousScope !== telemetry.scope()) telemetry.publish();
    sidecar.projectPresence('tick');
    if (hudCustody && !hudCustody()) {
      hud?.invalidate();
      faceLabel = undefined;
      hudCustody = undefined;
    }
    // A shown reply is not mission completion: never paint `done` over a mission that needs help or failed.
    const missionStatus = intents.snapshot(activeBody)?.inspectors.find(i => i.id === 'slow')?.status;
    if (!sidecar.view.status?.watchdog && faceLabel && faceLabel.body === activeBody && faceLabel.until > Date.now() && isLive(activeBody) &&
      missionStatus !== 'needs_help' && missionStatus !== 'failed')
      sidecar.emit('presence.update', { mood: 'done', label: faceLabel.text, detail: '', milestoneText: null });
    if (isLive(activeBody)) {
      hudCustody ??= pinSelected(activeBody);
      hud?.syncHud({});
    }
  }
  const output = target => async (value, signal) => {
    if (!isLive(target)) throw Error('Face helper custody lost');
    if (value.type === 'speech.speak_chunk') {
      const text = value.action.args.text;
      if (typeof text !== 'string') throw Error('Invalid native Face text');
      const product = products.get(target), epoch = product.epoch, route = connector.routes.get(target);
      const live = () => !signal?.aborted && isLive(target) && product.current(epoch) && connector.routes.get(target) === route && !product.pausing;
      // Use the existing owner text gate, with no host-grounding bypass and no
      // retry. Only the adapter's exact shown evidence gets a shown badge.
      const limit = connector.replyLimit?.(target, bodies.get(target)?.owner?.data_class);
      const capped = limit !== undefined && text.length > limit;
      // The wire and text gate count UTF-16 units. Keep surrogate pairs intact.
      const paperText = capped ? text.slice(0, text.codePointAt(limit - 1) > 0xffff ? limit - 1 : limit) : text;
      const receipt = bodies.get(target)?.owner?.online !== true ? { error: { code: 'no_owner_online' } }
        : await boundedFaceReply(connector, product, target, paperText, live, signal, faceReplyTimeoutMs);
      if (!live()) return;
      // First reply is recorded only after adapter-confirmed delivery below.
      void hudFor(target)?.thinking?.(false);
      const message = { id: `${value.action.correlation_id}:${value.action.id}`, thread: sidecar.thread, role: 'cogent', text,
        body: target, at: Date.now(), message_id: value.action.correlation_id };
      const shown = receipt?.source === 'adapter' && receipt.result?.status === 'done' && receipt.result.code === 'shown' &&
        typeof receipt.result.evidence?.shown === 'string'; if (shown) sidecar.latency.milestone(value.action.correlation_id,'submit_to_first_reply_ms');
      // The latest reply of a mission decides whether its owner ever saw an answer.
      // Only a mission an owner request admitted may touch display state; stray correlations are sent but never tracked.
      const owned = !value.concierge && product.admitted.has(value.action.correlation_id);
      if (live() && owned) {
        const set = unshown.get(target) ?? new Set(), id = value.action.correlation_id;
        if (shown && !capped) set.delete(id); else set.add(id);
        for (const m of set) if (!product.admitted.has(m)) set.delete(m); // bounded by the admitted set (<= 32)
        set.size ? unshown.set(target, set) : unshown.delete(target);
      }
      const shownText = receipt?.result?.evidence?.shown;
      try { product.timeline?.observeReply(receipt); } catch { /* advisory memory is best effort */ }
      // One Face action is one conversation bubble, even when Paper caps or
      // flattens it. Retain exact shown evidence without a second emission.
      if (shown) sidecar.shown({ ...message, text: shownText, source: 'adapter',
        ...(capped ? { conversation_text: text } : {}) });
      else sidecar.emit('chat.message', message);
      sidecar.emit('bus', { publisher: 'native/face', receipt, direction: '<- Minecraft' });
      telemetry.hop('face', 'paper', 'mc.reply', shown ? 'shown to owner' : 'reply refused', { ok: shown, error: 'not shown' });
      // Speech precedes the mission disposition: only an idle or finished mission may show the reply as `done`.
      // The last guest-reported disposition is tracked even when the display ledger is full.
      // A reply from another mission never paints over, or stands in for, the latest mission's completion.
      const missionNow = lastDisposition.get(target);
      const current = owned && (!lastMission.has(target) || lastMission.get(target) === value.action.correlation_id);
      if (shown && current && target === activeBody && (missionNow === undefined || missionNow === 'done')) {
        faceLabel = { body: target, text: shownText, until: Date.now() + 3000 };
        sidecar.emit('presence.update', { mood: 'done', label: shownText, detail: '', milestoneText: null });
        hud?.syncHud({});
      } else if (!shown) {
        if (current) heldReply.delete(target); // A refused reply must not let an earlier interim one stand in for it.
      } else if (current && missionNow === 'working') {
        // Speech precedes the terminal report: keep it so a finished mission shows the owner's exact reply.
        heldReply.set(target, { mission: value.action.correlation_id, text: shownText });
      }
      return shown ? shownText : undefined;
    } else if (value.type === 'product.thought' && typeof value.action.args.text === 'string') {
      sidecar.emit('chat.thought', { id: value.action.id, thread: sidecar.thread, role: 'thought',
        text: buildPlanSummary(value.action.args), body: target, at: Date.now(), message_id: value.action.correlation_id });
      if (value.action.args.skill) sidecar.emit('skill.recall', { body: target, skill: value.action.args.skill,
        source: 'native planner', status: 'advisory plan', message_id: value.action.correlation_id });
    } else if (value.type === 'product.report') {
      // Owner words (`intent`) are display-fenced by the projection; the Bus history never carries them raw.
      // An answer the owner never saw (refused reply) is not a completion: surface it as needs_help.
      const admitted = value.action.args?.mission === value.action.correlation_id && products.get(target)?.admitted?.has(value.action.args?.mission);
      if (admitted && value.action.args?.intent_status === 'done' && unshown.get(target)?.has(value.action.args?.mission)) {
        // The undelivered answer is not progress: reconcile counts and phase with the downgraded status.
        const p = value.action.args.progress;
        const progress = p && typeof p === 'object' ? { ...p, done: Math.max(0, Math.min(p.done, p.total - 1)), phase: 'needs help' } : p;
        value = { ...value, action: { ...value.action, args: { ...value.action.args, status: 'needs_help', intent_status: 'needs_help', progress } } };
      }
      const { intent: _owner, ...busArgs } = value.action.args ?? {};
      sidecar.emit('bus', { publisher: 'native/product', event: { ...value.action, args: busArgs }, direction: '<- Coglet' });
      // Cancellation reconciles a retired guest job. Its trace remains visible.
      // A report for a mission no owner request admitted is never displayed or tracked.
      const cancelled = value.action.args?.status === 'cancelled';
      const projected = isLive(target) && admitted && !cancelled && intents.report(target, value.action);
      if (isLive(target) && admitted && (cancelled || projected)) {
        lastDisposition.set(target, cancelled ? undefined : value.action.args?.intent_status);
        if (cancelled) lastMission.delete(target); else lastMission.set(target, value.action.args?.mission);
      }
      if (projected) {
        const args = value.action.args, mission = args?.mission;
        if (['needs_help', 'failed'].includes(args?.intent_status)) heldReply.delete(target);
        if (['needs_help', 'failed'].includes(args?.intent_status) && faceLabel?.body === target) {
          faceLabel = undefined; sidecar.projectPresence('tick');
        }
        const held = heldReply.get(target);
        if (args?.intent_status === 'done' && held?.mission === mission) {
          heldReply.delete(target);
          if (target === activeBody) {
            faceLabel = { body: target, text: held.text, until: Date.now() + 3000 };
            refresh(); // Presence tick, then the held label over the generic completion text.
          }
        }
      } return value;
    }
  };
  function productFor(target) {
    if (startups.has(target)) return startups.get(target);
    automaticAttempts.set(target, custody.get(target));
    const startup = startProduct(target, startupTails.get(target));
    startupTails.set(target, startup);
    startups.set(target, startup);
    pendingStartups.add(startup);
    const settled = () => {
      pendingStartups.delete(startup);
      if (startupTails.get(target) === startup) startupTails.delete(target);
      if (startups.get(target) === startup) startups.delete(target);
    };
    startup.then(settled, settled);
    return startup;
  }
  async function currentProduct(target) {
    // Follow only scheduled replacements, never retry failed boots or stale chat.
    let startup = productFor(target);
    for (;;) {
      try { return await startup; } catch (error) {
        const successor = startups.get(target), product = products.get(target);
        if (!isLive(target)) throw error;
        if (successor && successor !== startup) { startup = successor; continue; }
        if (product?.current(product.epoch)) return product;
        throw error;
      }
    }
  }
  async function startProduct(target, predecessor) {
    const appearanceRoute = ownedRoute(target), generation = custody.get(target);
    const checkStartup = (drainingStop = false) => {
      const stopped = bootStops.get(target);
      // Explicit Stop fences queued input while allowing the same startup to reconcile it.
      const sameCustody = custody.get(target) === generation ||
        (stopped?.route === appearanceRoute && stopped?.priorGeneration === generation &&
          stopped?.generation === custody.get(target));
      if ((closing && !drainingStop) || (appearanceRoute && (ownedRoute(target) !== appearanceRoute || !sameCustody)))
        throw Error('Helper custody changed during startup');
    };
    // Superseding epochs must not initialize or open the same journal in parallel.
    await predecessor?.catch(() => {});
    await retiring.get(target);
    checkStartup();
    if (products.has(target)) return products.get(target);
    const stateRoot = join(brain.root, target);
    const retained = existsSync(stateRoot);
    if (!createHost && !retained) await initializeNativeRoot(stateRoot, bin, env.CRAFTMAX_INIT === '1');
    checkStartup();
    const product = new NativeProduct({ connector, server: 'paper', body: target, owner, modelPort: port,
      deckOpen: () => !closing,
      onClose: () => { if (products.get(target) === product) intents.close(target); },
      onUnavailable: () => { if (products.get(target) === product) intents.close(target); },
      onAdmit: mission => intents.admit(target, mission),
      brain, parcels, stateRoot, bin, needsRecovery: retained || recoveries.has(target), registry: buildRegistry, telemetry, ...(createHost ? { createHost } : {}), onOutput: output(target),
      onAction: (type, value) => emitNativeWatchdogAction({ watchdogTurns, target, product, sidecar, refresh }, type, value) });
    products.set(target, product);
    let appearance;
    try {
      await product.boot({ retained });
      const stopped = bootStops.get(target);
      const stopFence = () => stopped && bootStops.get(target) === stopped && hasLiveOwner(target) &&
        ownedRoute(target) === stopped.route && custody.get(target) === stopped.generation;
      checkStartup(stopFence());
      telemetry.ready(COGLET_REVISION);
      if (closed || products.get(target) !== product) throw Error('Helper custody changed during startup');
      // A helper selected after startup inherits only its retained authenticated
      // announcement, never another helper's lease, pending request or journal.
      appearance = appearances.get(target);
      if (appearance && appearance.route === connector.routes.get(target) && product.route !== appearance.route) {
        product.notification({ server: 'paper', message: {
          method: 'body.appeared', params: { body: target, data: bodies.get(target) } } });
        if (appearance.stoppedEpoch !== undefined) product.notification({ server: 'paper', message: {
          method: 'body.stopped', params: { body: target, data: { reason: 'owner_stop', stop_epoch: appearance.stoppedEpoch } } } });
      }
      if (stopped && stopped.route === ownedRoute(target) && stopped.generation === custody.get(target)) {
        const epoch = product.epoch;
        if (stopped.consumed || !(await stopped.result).paused || !stopFence()) {
          // A failed Stop is not reusable evidence; the next fresh chat sends its own.
          recoveries.add(target);
          if (bootStops.get(target) === stopped) bootStops.delete(target);
          throw Error('Native startup Stop unconfirmed');
        }
        stopped.consumed = true;
        try {
          await product.confirmGuestCancellation(epoch, stopFence);
        } catch (error) {
          recoveries.add(target);
          throw error;
        } finally {
          if (bootStops.get(target) === stopped) bootStops.delete(target);
        }
      }
      if (closing) return product;
    } catch (error) {
      await product.close();
      if (products.get(target) === product) products.delete(target);
      throw error;
    }
    // Replay the cached state through the same sequenced FSF ingress as live
    // observations so it is normalized before the guest's first request.
    let observe;
    ingresses.set(target, bindFsfEvents({
      connector: {
        routes: connector.routes,
        on(type, listener) {
          if (type === 'notification') observe = listener;
          connector.on(type, listener);
        },
        off: connector.off.bind(connector),
      },
      server: 'paper', body: target, owner,
      userSource: NATIVE_PRODUCT_SOURCES.user, worldSource: NATIVE_PRODUCT_SOURCES.world,
      initialAppearance: appearance,
      deliver: event => {
        const state = event.kind === 'world.observation' && event.payload.state.method === 'mc.state' &&
          stateRoutes.get(target) === ownedRoute(target);
        if (isLive(target) && (state || event.kind === 'world.surprise'))
          product.deliver(event).catch(error => { if (products.get(target) === product && !closed) fail(error); });
      },
    }));
    const state = states.get(target);
    if (state && stateRoutes.get(target) === ownedRoute(target))
      observe({ server: 'paper', message: { jsonrpc: '2.0', method: 'mc.state', params: state } });
    return product;
  }
  // Mid-turn input updates the active goal, never a second deferred turn.
  function queueWhileBusy(target, text, ownerSnapshotJson, { echoed = false, correlation: supplied, concierge_reply } = {}) {
    const product = products.get(target);
    if (!product?.turnBusy || product.pausing || product.closed || product.needsRecovery || transitioning ||
      startups.has(target) || directWork.has(target) || !product.current(product.epoch)) return undefined;
    const pending = product.steer(text, { ownerSnapshotJson, concierge_reply });
    const correlation = supplied ?? randomBytes(16).toString('hex');
    if (!echoed) sidecar.emit('chat.message', { id: correlation, thread: sidecar.thread, role: 'user', text,
      body: target, at: Date.now(), steering: true });
    pending.catch(fail);
    return { accepted: true, steering: true, id: correlation, thread: sidecar.thread };
  }
  async function admit(target, text, turn, ownerSnapshotJson, stillCurrent = () => true, { echoed = false, correlation: supplied, concierge_reply, scoped = true } = {}) {
    const product = products.get(target);
    const check = () => {
      if (!stillCurrent()) throw Error('Steering target changed; select it again');
      if (!isLive(target)) throw Error('Pinned helper/owner is not live');
      if (directWork.has(target)) throw Error('Native product busy; Stop the helper to reconcile outstanding work');
      if (transitioning || busy(target) || startups.has(target) || !product || !product.current(product.epoch))
        throw Error('Native product unavailable or busy');
    };
    check();
    if (product.needsRecovery) {
      // A retained guest may have committed an action before the host died.
      // Stop the pinned body before clearing the guest, without reading its outbox.
      const selected = selection, route = connector.routes.get(target);
      const admission = chatAdmission, generation = custody.get(target);
      const { paused } = await stop(target, { recovery: true });
      if (admission !== chatAdmission || custody.get(target) !== generation)
        throw Error('Native recovery chat cancelled by Stop');
      if (!paused || selection !== selected || connector.routes.get(target) !== route) throw Error('Native recovery Stop unconfirmed or helper changed');
      check();
      recoveries.delete(target);
    }
    const ready = pinHelper(target), admission = chatAdmission;
    if (!scoped) await Promise.allSettled(roster().filter(b => b.body !== target && isLive(b.body) &&
      ownedRoute(b.body)?.capabilities?.ops?.some(op => ['mc.fill_area', 'mc.clear_area'].includes(op)))
      .map(b => productFor(b.body)));
    if (!ready() || admission !== chatAdmission) throw Error('Helper custody changed during team preparation');
    check();
    const correlation = supplied ?? randomBytes(16).toString('hex');
    if (!echoed) sidecar.emit('chat.message', { id: correlation, thread: sidecar.thread, role: 'user', text, body: target, at: Date.now() });
    currentTurns.set(target, correlation);
    let owner_snapshot = null;
    try { owner_snapshot = ownerSnapshotJson === undefined ? null : JSON.parse(ownerSnapshotJson); } catch { /* Ungrounded turn. */ }
    sidecar.lastCommand = sanitize({ id: correlation, at: Date.now(), thread: sidecar.thread,
      context: { body: target, command_id: correlation, source: 'native', owner, owner_snapshot } });
    faceLabel = undefined;
    const watch = watchNativeTurn(target, product, correlation, { sidecar, ownedRoute, bodies, watchdogTurns,
      products, isLive, directWork, refresh, isClosing: () => closing, isActive: target => target === activeBody, clearFace: () => { faceLabel = undefined; } });
    const memory = projectMemory({ view: { ...sidecar.view, status: { ...sidecar.view.status, body: target } }, ...sidecar.memoryContext });
    const pending = product.chat(text, { correlation_id: correlation, ownerSnapshotJson, concierge_reply, teamWork: !scoped,
      memoryContextJson: JSON.stringify({ world: memory.world, profile: {
        preferences: memory.profile?.preferences, rules: memory.profile?.rules } }) });
    if (turn) hud?.admitTurn(turn, text); refresh();
    pending.catch(error => { if (!watch.retiring) fail(error); }).finally(() => settleNativeTurn({ watchdogTurns, target, watch, sidecar, refresh }));
    return { accepted: true, id: correlation, thread: sidecar.thread };
  }
  const notification = ({ server, message }) => {
    if (closed || server !== 'paper') return;
    const target = message?.params?.body, data = message?.params?.data;
    if (message.method === 'mc.heard') {
      // Connector has authenticated and sequenced this event. The adapter
      // resolves the addressed body, including whispers with no name in text.
      if (isLive(target) && data?.player === owner && Number.isSafeInteger(message.params.seq)) {
        // Keep fractional positions intact across the native event boundary.
        const ownerSnapshotJson = data.owner_snapshot == null ? undefined : JSON.stringify(data.owner_snapshot);
        chatTo(target, data.text, undefined, ownerSnapshotJson, { scoped: true }).catch(fail);
      }
      return;
    }
    if (['body.appeared', 'mc.state'].includes(message.method) && data?.owner?.player && data.owner.player !== owner) telemetry.retire(target);
    if (message.method === 'body.appeared') {
      // Changed authenticated metadata or owner presence can revoke custody
      // on the same route. Retire the journal owner before booting its successor.
      const previous = appearances.get(target);
      const route = connector.routes.get(target), product = products.get(target);
      const priorRoute = previous?.route ?? product?.route;
      const workMetadata = value => {
        const copy = structuredClone(value);
        // Running work tolerates away changes; a boot must use the final policy.
        if (copy?.owner) { delete copy.owner.online; if (!startups.has(target)) delete copy.owner.away_work; }
        return JSON.stringify(copy);
      };
      const metadataChanged = previous && workMetadata(previous.message.params.data) !== workMetadata(data);
      const owned = data?.owner?.player === owner;
      if ((priorRoute && (!owned || priorRoute !== route)) ||
          (owned && (!ownerCanWork(data.owner) || product?.closed || metadataChanged))) {
        custody.set(target, {});
        states.delete(target); stateRoutes.delete(target);
        retire(target);
        if (!ownerCanWork(data.owner) || metadataChanged) directWork.delete(target);
      }
      if (!hasLiveOwner(target) || !ownerCanWork(data?.owner) || data.owner.player !== owner) custody.set(target, {});
      if (appearances.get(target)?.route !== connector.routes.get(target) || data?.owner?.player !== owner) {
        states.delete(target); stateRoutes.delete(target);
      }
      bodies.set(target, { ...data, body: target });
      appearances.set(target, { server, message: structuredClone(message), route: connector.routes.get(target) });
    }
    const appearance = appearances.get(target), route = connector.routes.get(target);
    if (message.method === 'mc.state' && bodies.has(target)) {
      if (data.owner && (data.owner.player !== owner || !ownerCanWork(data.owner))) {
        custody.set(target, {});
        directWork.delete(target);
        retire(target);
      }
      if (appearance?.route === route && bodies.get(target)?.owner?.player === owner &&
        (!data.owner || data.owner.player === owner)) {
        if (appearance.stoppedEpoch !== undefined) {
          if (appearance.stoppedEpoch === null || !ownerCanWork(data.owner) ||
            data.owner.stop_epoch !== appearance.stoppedEpoch) return;
          delete appearance.stoppedEpoch;
        }
        states.set(target, structuredClone(message.params)); stateRoutes.set(target, connector.routes.get(target));
        if (data.owner) bodies.set(target, { ...bodies.get(target), owner: { ...bodies.get(target).owner, ...data.owner } });
      } else { states.delete(target); stateRoutes.delete(target); bodies.delete(target); appearances.delete(target); }
    }
    if (message.method === 'body.stopped' && appearance?.route === route && route?.server === server) {
      telemetry.clearPlannerInput(target);
      custody.set(target, {});
      appearance.stoppedEpoch = data?.reason === 'owner_stop' && typeof data.stop_epoch === 'string' && data.stop_epoch
        ? data.stop_epoch : null;
      states.delete(target); stateRoutes.delete(target); inventories.delete(target);
      directWork.delete(target);
    }
    if (message.method === 'body.gone') {
      // Connector delivers removal only from the current authority and removes the route first.
      directWork.delete(target);
      bootStops.delete(target); custody.delete(target); bodies.delete(target); states.delete(target); stateRoutes.delete(target);
      appearances.delete(target); inventories.delete(target); currentTurns.delete(target);
      ingresses.get(target)?.close(); ingresses.delete(target); intents.close(target);
      retire(target);
    }
    if (closing) return;
    if (message.method === 'mc.state' && isLive(target) && products.get(target)?.closed) retire(target);
    if (['body.appeared', 'mc.state'].includes(message.method) && isLive(target) && recoveries.has(target) &&
      !products.has(target) && (!automaticAttempts.has(target) || automaticAttempts.get(target) !== custody.get(target))) {
      // State ticks are observations, not retries of a failed host launch.
      productFor(target).catch(fail);
    }
    if (message.method === 'body.appeared') spawns.observe(target);
    refresh();
    if (autoSelect && isLive(target)) {
      autoSelect = false;
      discoveredBody = target;
      controls.selectHelper(target).catch(fail);
    }
  };
  connector.on('notification', notification);
  const disconnected = () => refresh();
  connector.on('transport-closed', disconnected);
  if (body) {
    try {
      await currentProduct(body);
    }
    catch (error) {
      // A superseding boot may already own a host/ingress. Failed Deck
      // construction has no caller to close those resources later.
      await closeDeck();
      throw error;
    }
  }
  // Look-and-Talk: the key-down owner query's `entity` names a body only if it is one of this owner's live helpers.
  // Precedence: spoken name prefix > gaze > selected helper. Foreign, non-helper or stale gaze is ignored.
  let gaze = null;
  const GAZE_FRESH_MS = 30_000, GAZE_PRESS_SKEW_MS = 2_000;
  function recordGaze(receipt, route) {
    const result = receipt?.result, snapshot = result?.evidence?.owner_snapshot;
    if (receipt?.source !== 'adapter' || result?.status !== 'done' || result.evidence?.what !== 'owner') return;
    const id = snapshot?.entity?.id;
    gaze = { id: typeof id === 'string' && id ? id : null, at: Date.now(), route };
  }
  function gazeTarget(helpers, since) {
    if (!gaze?.id || gaze.at < since - GAZE_PRESS_SKEW_MS || Date.now() - gaze.at > GAZE_FRESH_MS) return undefined;
    return helpers.some(b => b.body === gaze.id) && ownedRoute(gaze.id) ? gaze.id : undefined;
  }
  function receipt(options={}, turn, target=activeBody) {
    if(!isLive(target))throw Error('Pinned helper/owner is not live');
    return acknowledgeTurn(sidecar, hudFor(target), target, options, turn, randomBytes(16).toString('hex'));
  }
  async function chat(text, turn, voiceRoster, voiceCustody, gazed, options={}) {
    if (!validNativeChat(text)) throw Error('Invalid native owner chat');
    const addressed = addressedHelper(text, voiceRoster ?? roster());
    const target = addressed ?? gazed ?? activeBody;
    if (voiceCustody && !voiceCustody.get(target)?.())
      throw new StaleVoiceCapture('Addressed helper route changed or custody revoked; discarded transcript');
    const ack=receipt(options,turn,target);
    try { return await chatTo(target, text, turn,undefined,{receipt:ack, scoped:!!(addressed ?? gazed)}); }
    catch (error) { void hudFor(target)?.thinking?.(false); throw error; } // Refused turns never leave a stale 💭.
  }
  // Pin route/custody/Stop generation across inference and the deferred handoff.
  async function chatTo(target, text, turn, ownerSnapshotJson, { stillCurrent = () => true, receipt, scoped = true, preempt = scoped } = {}) {
    if (!validNativeChat(text)) throw Error('Invalid native owner chat');
    if (!isLive(target)) throw Error('Pinned helper/owner is not live');
    const pin = pinHelper(target), admission = chatAdmission;
    const live = () => !closed && !closing && pin() && admission === chatAdmission && stillCurrent();
    const correlation = receipt?.id ?? randomBytes(16).toString('hex');
    const wasBusy = products.get(target)?.turnBusy === true;
    const forwarded = { echoed: false, correlation, stillCurrent, scoped, preempt };
    const ctx = telemetry.ctx(target), plan = ctx.plan ?? {}; let snapshot;
    const effectiveOwnerSnapshotJson = ownerSnapshotJson ?? (states.get(target)?.data?.owner?.snapshot ? JSON.stringify(states.get(target).data.owner.snapshot) : undefined);
    try { snapshot = effectiveOwnerSnapshotJson ? JSON.parse(effectiveOwnerSnapshotJson) : undefined; } catch { /* no owner grounding */ }
    const history = (sidecar.snapshot?.().chat ?? []).filter(h => ['user', 'cogent'].includes(h.role))
      .slice(-6).map(h => ({ role: h.role === 'user' ? 'owner' : 'pip', text: h.text }));
    telemetry.hop('deck', 'fast', wasBusy ? 'user.steer' : 'user.request', 'owner concierge request', { correlation_id: correlation });
    let result;
    try {
      result = await runConcierge({ dispatch: latencyDispatch(sidecar.latency, correlation, port.dispatch), text, correlation_id: correlation,
        lookup: async ({ coglet, query }) => {
          if (!live()) throw Error('Concierge custody revoked');
          telemetry.hop('fast', coglet, 'load_context', 'targeted read-only lookup', { correlation_id: correlation });
          const matches = items => items.filter(item => JSON.stringify(item).toLowerCase().includes(query.toLowerCase())).slice(-3);
          if (coglet === 'factory') return JSON.stringify(summarizeRequests(matches([...telemetry.factory.values()])));
          if (coglet === 'memory/profile') return JSON.stringify(summarizeRequests(matches(products.get(target)?.requestMemory?.snapshot().requests ?? [])));
          if (coglet === 'memory/world') return JSON.stringify(matches(buildRegistry.summary()));
          if (coglet === 'memory/timeline') return JSON.stringify(matches(brain.timeline.entries ?? []).map(e => e.text));
          return JSON.stringify(kbSkill('kb_search', { q: query, k: 1 }));
        },
        context: { factory: [...telemetry.factory.values()], requests: products.get(target)?.requestMemory?.snapshot().requests ?? [], roster: roster().filter(b => isLive(b.body)).map(b => ({
          name: b.name, body: b.body, assignment: busy(b.body) ? 'active' : 'idle',
          goal: parcels.goal(b.body) ?? telemetry.ctx(b.body).goal?.title,
        })), addressed_body: target, doing: { goal: ctx.goal?.title, phase: plan.phase ?? ctx.goal?.status, progress: ctx.goal?.progress, active_op: ctx.active_op?.op,
          mood: sidecar.view?.presence?.mood }, user: { position: snapshot?.pos, gaze: snapshot?.looking_at ?? snapshot?.block ?? snapshot?.entity,
          movement: snapshot?.movement ?? brain.timeline.entries?.findLast(e => e.category === 'move')?.text }, history } });
    } catch (error) {
      // Provider outage is visible, never a fabricated model answer. Preserve the original request.
      telemetry.hop('fast', 'slow', 'concierge.fallback', 'concierge unavailable', { ok: false, error: error.message, correlation_id: correlation });
      if (!live()) throw Error('Helper custody changed during concierge');
      return slowChatTo(target, text, turn, effectiveOwnerSnapshotJson, forwarded);
    }
    if (!live()) throw Error('Helper custody changed during concierge');
    ctx.concierge = { prompt_bytes: result.prompt_bytes, size_est: result.size_est, ms: result.ms, turns: result.turns };
    telemetry.hop('fast', 'fast', 'concierge.decision', 'bounded routing decision', { ms: result.ms, correlation_id: correlation });
    const decision = result.decision;
    sidecar.emit('chat.message', { id: correlation, thread: sidecar.thread, role: 'user', text, body: target, at: Date.now(), ...(wasBusy && { steering: true }) });
    forwarded.echoed = true;
    if (decision.face_reply) {
      telemetry.hop('fast', 'face', 'face_reply', 'immediate owner reply', { correlation_id: correlation });
      forwarded.concierge_reply = await conciergeFace({
        ensureProduct: () => products.has(target) ? undefined : productFor(target), live,
        speak: signal => output(target)({ concierge: true, type: 'speech.speak_chunk', action: { id: correlation + '-face', correlation_id: correlation, args: { text: decision.face_reply } } }, signal),
        warn: warning => sidecar.error(warning), timeoutMs: faceReplyTimeoutMs });
      if (!live()) throw Error('Helper custody changed during concierge');
    }
    if (decision.route_slow) {
      setImmediate(() => {
        if (!live()) return;
        telemetry.hop('fast', 'slow', 'route_slow', decision.route_slow.mode, { correlation_id: correlation });
        const route = decision.route_slow;
        const handoff = `${text}\n[Fast concierge ${route.mode}] ${route.intent}${route.context_hint ? `\nContext hint: ${route.context_hint}` : ''}`;
        const pending = route.mode === 'cancel' ? stop(target, { scoped })
          : slowChatTo(target, handoff, turn, effectiveOwnerSnapshotJson, forwarded);
        Promise.resolve(pending).catch(fail);
      });
    }
    if (turn) hud?.admitTurn(turn, text);
    telemetry.publish();
    return { accepted: true, id: correlation, thread: sidecar.thread, concierge: true, ...(wasBusy && decision.route_slow && { steering: true }) };
  }
  async function slowChatTo(target, text, turn, ownerSnapshotJson, { drain = false, stillCurrent = () => true, scoped = true, preempt = false, ...forwarded } = {}) {
    if (!stillCurrent()) throw Error('Helper custody changed during concierge');
    if (!validNativeChat(text)) throw Error('Invalid native owner chat');
    if (!isLive(target)) throw Error('Pinned helper/owner is not live');
    if (preempt && parcels.assigned(target)) {
      const route = ownedRoute(target);
      const stopping = stop(target, { scoped: true }), generation = custody.get(target);
      if (!(await stopping).paused || !isLive(target) || ownedRoute(target) !== route || custody.get(target) !== generation)
        throw Error('Native parcel Stop unconfirmed');
      const pin = pinHelper(target), previous = stillCurrent;
      stillCurrent = () => pin() && previous();
    }
    if (!drain) { const queued = queueWhileBusy(target, text, ownerSnapshotJson, forwarded); if (queued) return queued; }
    // Fresh chat may recover a failed host, never retry its failed turn.
    if (products.get(target)?.closed) retire(target);
    if (!products.has(target) || startups.has(target)) {
      if (transitioning || busy(target)) throw Error('Native product unavailable or busy');
      const live = pinHelper(target), admission = chatAdmission;
      transitioning = true;
      try {
        const product = await productFor(target);
        await product.idle;
        if (!live() || chatAdmission !== admission || !stillCurrent())
          throw Error('Helper custody changed during startup');
      } finally { transitioning = false; refresh(); }
    }
    return admit(target, text, turn, ownerSnapshotJson, stillCurrent, { ...forwarded, scoped });
  }
  const controls = {
    proposeFactoryPatch: async draft => {
      const target = activeBody, pin = pinSelected(target), product = products.get(target);
      if (!pin() || transitioning || occupied() || startups.has(target) || !product ||
          product.busy || product.needsRecovery || product.needsCancel || product.guestFailed ||
          !product.current(product.epoch)) throw Error('Native product unavailable for Factory patch');
      const epoch = product.epoch;
      const live = () => pin() && product.current(epoch);
      transitioning = true;
      try {
        const observedSkills = telemetry.skillsSnapshot([]).installed.map(skill => ({
          ...catalog.skills.find(installed => installed.id === skill.id), ...skill,
        }));
        return await factoryPatches.propose(draft, { product, live, observedSkills,
          dispatch: port.dispatchFactory, notify: telemetry.patchEvent.bind(telemetry) });
      } finally { transitioning = false; refresh(); }
    },
    getSlowLoop: () => sidecar.slowSnapshot(nativeSlowContext()),
    getModels: () => port.snapshot(),
    setModels: async value => {
      if (transitioning || occupied()) throw Error('Wait for the active turn before changing models');
      transitioning = true;
      try { return await port.update(value); }
      finally { transitioning = false; refresh(); }
    },
    receipt,
    chat: (text, options, turn) => chat(text, turn,undefined,undefined,undefined,options),
    steer: async (text, request) => {
      const target = activeBody, live = pinSelected(target), scope = steering;
      if (!request || request.body !== target || request.scope !== scope.scope ||
          !['steer','retry'].includes(request.mode) || !Array.isArray(request.cells) || request.cells.length>96)
        throw Error('Invalid or stale steering target');
      const stillCurrent = () => {
        if (!live() || steering !== scope) return false;
        const plan = sidecar.buildSnapshot(target);
        return plan.revision === request.revision && (plan.job_id ?? null) === request.job_id;
      };
      if (!stillCurrent()) throw Error('Steering target changed; select it again');
      if (!busy(target) && occupied()) throw Error('Native product busy on another helper');
      const plan = sidecar.buildSnapshot(target), actual = spatialTarget(plan,request);
      if (!actual || request.part_id !== actual.part_id || request.cells.length !== actual.cells.length ||
          actual.cells.some((cell,index) => cell !== request.cells[index]) ||
          (request.mode === 'retry' && !actual.reach)) throw Error('Steering cells do not match the current build');
      const context = JSON.stringify({part:actual.name,bounds:actual.bbox,cells:actual.cells});
      const message = request.mode === 'retry'
        ? `[Retry from stance ${context}] Retry these exact out_of_reach cells from a closer stance within 4.0 m. Preserve the design.`
        : `[Steer ${context}] ${text}`;
      if (!validNativeChat(message)) throw Error('Invalid native owner chat');
      const deliver = () => chatTo(target,message,undefined,undefined,{ stillCurrent, preempt: false });
      if (request.mode !== 'retry') return deliver();
      const key = JSON.stringify([plan.job_id,plan.revision,actual.cells]);
      if (scope.used.has(key) || scope.pending.has(key) || scope.used.size + scope.pending.size >= 128)
        throw Error('Retry already requested for this target');
      if (occupied(target)) throw Error('Native product unavailable or busy');
      scope.pending.add(key);
      try {
        const admission = await deliver();
        scope.used.add(key);
        return admission;
      } finally { scope.pending.delete(key); }
    },
    voiceContext: () => flightdeckVoiceContext({helpers: roster(), goal: telemetry.ctx(activeBody).goal,
      owner: states.get(activeBody)?.data?.owner, chat: sidecar.snapshot().chat, builds: buildRegistry.summary()}),
    captureVoiceChat: () => {
      const target = activeBody, live = pinSelected(target);
      if (!live() || transitioning) throw Error('Selected helper unavailable');
      return captureVoiceAdmission({target, live, helpers: roster(), pinHelper, chat, gazeTarget, receipt});
    },
    history: async () => ({ thread: sidecar.thread, messages: sidecar.snapshot().chat, more: false }),
    ...(spawnAuthorized ? { spawnHelper: spawns.spawn } : {}),
    selectHelper: async (target, admit = () => true) => {
      if (!admit() || !isLive(target)) throw Error('Helper/owner is not live');
      if (transitioning) throw Error('Helper switch already in progress');
      if (target === activeBody && products.has(target)) return { body: target };
      const route = ownedRoute(target);
      // Metadata reannouncements replace routes; follow only the same transport.
      const stillAvailable = () => admit() && !closing && isLive(target) &&
        ownedRoute(target)?.server === route.server && ownedRoute(target)?.generation === route.generation;
      transitioning = true;
      try {
        await currentProduct(target); // Boot only; never wait for this helper's active turn.
        if (!stillAvailable()) throw Error('Helper unavailable while switching');
        await hud?.close();
        if (!stillAvailable()) {
          if (!closing) {
            const previous = activeBody;
            hudCustody = undefined;
            hud = previous ? hudFor(previous) : null;
          }
          throw Error('Helper unavailable while switching');
        }
        activeBody = target; selection = {}; hudCustody = undefined; faceLabel = undefined;
        hud = hudFor(target);
        return { body: target };
      } finally { transitioning = false; refresh({ publishSelection: activeBody === target }); }
    },
    cancel: async ({body, fleet = false} = {}) => {
      if (body !== undefined && !isLive(body)) throw Error('Helper/owner is not live');
      if (fleet) {
        const results = await Promise.all(roster().filter(b => isLive(b.body)).map(async b => ({body:b.body,...await stop(b.body, {scoped:true})})));
        refresh(); return {accepted:true,results};
      }
      const target = body ?? [...products.values()].find(p => isLive(p.body) && (p.turnBusy || p.pausing))?.body ?? activeBody ?? discoveredBody;
      const result = await stop(target, {scoped:body !== undefined});
      refresh(); return { accepted: true, ...result };
    },
    prewarm: () => {
      const target = activeBody, live = pinSelected(target);
      if (!live()) throw Error('Helper/owner is not live');
      const product = products.get(target);
      const permitted = () => live() && !startups.has(target) && product && !product.closed && !product.needsRecovery && !product.pausing && !directWork.has(target);
      if (!permitted()) throw Error('Stop the helper to reconcile outstanding work');
      const route = connector.routes.get(target);
      connector.act('mc.query', target, { what: 'owner' }, { deadline_s: 2, admit: () => permitted() ? permitted : false })
        .then(receipt => { if (connector.routes.get(target) === route) recordGaze(receipt, route); }, error => { gaze = null; fail(error); });
      return { accepted: true };
    },
    previewDecision: async (request) => {
      const { decision, body: target, preview_id, digest, owner_stop_epoch } = request;
      if (decision !== 'clear') throw Error('Invalid preview decision');
      const live = pinSelected(target);
      const permitted = () => !closing && live() && sidecar.previewMatches(request) &&
        liveState(target)?.data?.owner?.stop_epoch === owner_stop_epoch;
      if (!permitted()) throw Error('Draft or helper no longer current');
      const out = await connector.act('mc.preview', target, { op: 'cancel', preview_id, digest, owner_stop_epoch },
        { deadline_s: 10, waitForPacing: true, admit: () => permitted() ? permitted : false });
      if (out?.source !== 'adapter' || out.result?.status !== 'done' || out.result.evidence?.preview?.state !== 'cancelled')
        throw Error('Ghost clear was not accepted');
      return {};
    },
    action: (op, args = {}, explicitBody) => {
      if (explicitBody !== undefined && (op !== 'mc.stop' || typeof explicitBody !== 'string')) throw Error('Invalid Stop target');
      const target = explicitBody ?? activeBody ?? (op === 'mc.stop' ? discoveredBody : undefined), product = products.get(target);
      if (!isLive(target)) throw Error('Helper/owner is not live');
      if (!['mc.follow', 'mc.goto', 'mc.stop', 'mc.query'].includes(op)) throw Error('Unknown direct action');
      if (op !== 'mc.stop' && (startups.has(target) || transitioning || busy(target) || !product || product.closed || product.needsRecovery)) throw Error('Native product owns this body; Stop before replacing work');
      if (['mc.follow', 'mc.goto'].includes(op) && bodies.get(target)?.owner?.online !== true)
        throw Error('Owner-targeted movement requires an online owner');
      if (op === 'mc.follow' && args.player !== owner) throw Error('Follow is pinned to owner');
      if (op === 'mc.goto') {
        const pos = states.get(target)?.data?.owner?.pos;
        if (!pos || ['x','y','z'].some(k => !Number.isFinite(pos[k]) || pos[k] !== args[k])) throw Error('Goto requires observed owner XYZ');
      }
      const id = randomUUID(), route = connector.routes.get(target), epoch = product?.epoch;
      const admittedSeq = states.get(target)?.seq ?? -1;
      const reservation = { live: pinHelper(target) };
      const ownsReservation = () => directWork.get(target) === reservation;
      const live = () => ownsReservation() && !reservation.stopping && reservation.live() &&
        product.current(epoch) && !product.pausing && !product.needsRecovery;
      if (op !== 'mc.stop') directWork.set(target, reservation);
      sidecar.emit('action.start', { id, op, args, body: target, message_id: op === 'mc.stop' ? undefined : currentTurns.get(target), status: 'admitted', direction: '-> Minecraft' });
      const run = async () => {
        let receipt = op === 'mc.stop' ? (await stop(target, {scoped:explicitBody !== undefined})).outcome
          : await connector.act(op, target, args, { deadline_s: op === 'mc.follow' ? 60 : 10,
            ...(op === 'mc.follow' ? { onStarted: receipt => {
              if (live()) sidecar.emit('action.result', {
                id, op, body: target, receipt, ...actionOutcome(receipt), direction: '<- Minecraft' });
            } } : {}),
            admit: () => live() ? live : false });
        // Follow's `started` receipt acknowledges an ongoing adapter task, not
        // completion. Keep it reserved until Stop or authoritative removal.
        // Terminal receipts and definitive refusals release only their own slot.
        if (ownsReservation() && (op === 'mc.query' || connector.definitelyNotSent?.(receipt) ||
          (live() && receipt?.source === 'adapter' &&
          ['done', 'rejected', 'failed', 'stuck', 'cancelled', 'timed_out'].includes(receipt.result?.status) &&
          receipt.result?.code !== 'started'))) directWork.delete(target);
        if (op === 'mc.query' && (!product.current(epoch) || !isLive(target) || ownedRoute(target) !== route))
          receipt = { error: { code: 'not_found', message: 'Pinned helper/owner is not live' } };
        if (op === 'mc.query' && args.what === 'inventory' && receipt?.source === 'adapter' &&
          receipt.result?.status === 'done' && product.current(epoch) && isLive(target) && connector.routes.get(target) === route)
          inventories.set(target, { route, epoch, seq: connector.receiptSequence?.(receipt) ?? admittedSeq,
            value: receipt.result.evidence?.inventory ?? receipt.result.evidence });
        sidecar.emit('action.result', { id, op, body: target, receipt, ...actionOutcome(receipt), direction: '<- Minecraft' });
        refresh();
      };
      run().catch(error => {
        // A read cannot leave an ongoing world mutation, even on local refusal
        // or transport failure. Mutations retain their uncertainty reservation.
        if (op === 'mc.query' && ownsReservation()) directWork.delete(target);
        refresh(); fail(error);
      });
      refresh();
      return { accepted: true, id };
    },
  };
  return { controls, refresh, isLive, ownedRoute, textContext, products,
    voiceHud(value) {
      if (!isLive(activeBody) || transitioning) return;
      if (value.turn) {
        if (!voiceTurns.has(value.turn)) {
          voiceTurns.set(value.turn, pinSelected(activeBody));
          if (voiceTurns.size > 256) voiceTurns.delete(voiceTurns.keys().next().value);
        }
        if (!voiceTurns.get(value.turn)()) return;
      }
      hud?.voiceHud(value);
      if(value.state==='listening')sidecar.latency.listening(value.turn,value.t_ptt_press);
    },
    close: closeDeck };

  function closeDeck() {
    if (closing) return closing;
    transitioning = true;
    // Set the close fence before invoking HUD cleanup, whose pin can still clear the old route.
    closing = Promise.resolve().then(async () => {
      spawns.reconcile();
      const stops = Promise.allSettled([
        ...[...products.values()].map(product => product.pausing),
        ...[...bootStops.values()].filter(record => record.pending).map(record => record.result),
        ...[...bootStops.keys()].filter(target => products.has(target)).map(target => startups.get(target)),
      ]);
      try { await hud?.close(); }
      finally {
        await stops;
        closed = true;
        telemetry.closed(); connector.off('notification', notification); connector.off('transport-closed', disconnected);
        for (const binding of ingresses.values()) binding.close();
        for (const turn of watchdogTurns.values()) turn.watchdog.close();
        watchdogTurns.clear(); intents.closeAll();
        const drained = await Promise.allSettled([Promise.allSettled(pendingStartups), ...retiring.values(),
          ...[...products.values()].map(product => product.close())]);
        await brain.close();
        const rejected = drained.find(result => result.status === 'rejected');
        if (rejected) throw rejected.reason;
      }
    });
    return closing;
  }
}
