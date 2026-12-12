// Command Deck's native product edge: observations, controls and Face projection.
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { NativeProduct, NATIVE_PRODUCT_SOURCES } from './native-product.mjs';
import { validNativeChat } from './native-chat-text.mjs';
import { StaleVoiceCapture } from './voice-session.mjs';
import { nativeModels } from './native-models.mjs';
import { bindFsfBody } from './fsf-body.mjs';
import { bindFsfEvents } from './fsf-events.mjs';
import { addressedHelper } from './helper-address.mjs';
import { spatialTarget } from './spatial-target.mjs';
import { actionOutcome } from './outcome.mjs';
import catalog from '../../coglets/minecraft-product/catalog.json' with {type:'json'};
import {configuredWorldMemory} from './world-memory.mjs';
import { playProfile, replyModeForBody } from '../../connector/play-profile.mjs';

export async function nativeDeck({ env, directory, connector, sidecar, body, owner, modelPort,
  createHost, createHud = () => null }) {
  if ((body !== undefined && !/^h_[0-9A-Za-z_-]{1,70}$/.test(body)) || !/^p_[0-9A-Za-z_-]{1,70}$/.test(owner))
    throw Error('Invalid native body/owner identity');
  const port = await nativeModels({ env, directory, modelPort });
  sidecar.memoryContext = {owner,skills:catalog.skills,worldMemory:configuredWorldMemory(env,directory,owner)};
  const bodies = new Map(), states = new Map(), stateRoutes = new Map(), products = new Map(), ingresses = new Map(), appearances = new Map();
  let activeBody = body, selection = {}, closed = false, faceLabel, transitioning = false;
  let chatAdmission = {}, autoSelect = body === undefined, discoveredBody, closing;
  let steering = {};
  const observedRoutes = new Map();
  const voiceTurns = new Map(), custody = new Map();
  let hud = body ? createHud(body, () => pinSelected(body)) : null, hudCustody;
  const directWork = new Map(), inventories = new Map(), currentTurns = new Map();
  const retiring = new Map(), startups = new Map(), bootStops = new Map();
  const occupied = () => [...directWork].some(([target, work]) => work.live() && !work.stopping) ||
    [...products.values()].some(p => isLive(p.body) && (p.turnBusy || p.pausing));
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
    const admit = () => !closing && isLive(target) && ownedRoute(target) === route &&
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
    } else {
      result = await product.pause({
        route, admit: () => isLive(target) && ownedRoute(target) === route,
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
  const isLive = target => !!ownedRoute(target) &&
    appearances.get(target)?.stoppedEpoch === undefined && bodies.get(target)?.owner?.online === true && states.get(target)?.data?.owner?.online !== false;
  function pinHelper(target) {
    const route = ownedRoute(target), generation = custody.get(target);
    const product = products.get(target), epoch = product?.epoch;
    const available = isLive(target);
    return () => available && isLive(target) && ownedRoute(target) === route &&
      custody.get(target) === generation && (!product || (products.get(target) === product && product.epoch === epoch));
  }
  function pinSelected(target) {
    const selected = selection, live = pinHelper(target);
    const available = target === activeBody;
    return () => available && selection === selected && live();
  }
  function textContext(target) {
    const metadata = bodies.get(target), route = connector.routes.get(target);
    return { owner, available: isLive(target), custody: `coglet:${sidecar.thread}:${target}:${route?.generation}`,
      policy: { data_class: metadata?.owner?.data_class, owner_online: isLive(target),
        reply_allowed: isLive(target), mode: replyModeForBody(metadata) } };
  }
  const liveState = target => isLive(target) && stateRoutes.get(target) === ownedRoute(target)
    ? states.get(target) : undefined;
  function refresh() {
    if (closed) return;
    for (const [target,route] of observedRoutes) {
      if (ownedRoute(target) !== route || !isLive(target)) {
        observedRoutes.delete(target);
        sidecar.retireSpatial?.(target);
      }
    }
    const route = ownedRoute(activeBody), generation = custody.get(activeBody);
    const stopEpoch = liveState(activeBody)?.data?.owner?.stop_epoch;
    if (steering.route !== route || steering.selection !== selection || steering.generation !== generation || steering.stopEpoch !== stopEpoch)
      steering = {route,selection,generation,stopEpoch,scope:randomUUID(),used:new Set()};
    const fleet = roster().map(item => {
      const live = isLive(item.body), data = liveState(item.body)?.data;
      if (live) observedRoutes.set(item.body,ownedRoute(item.body));
      return {...item,pos:data?.pos ?? null,claim:data?.claim ?? null,live};
    });
    const metadata = ownedRoute(activeBody) ? bodies.get(activeBody) : undefined, product = products.get(activeBody);
    const current = metadata && stateRoutes.get(activeBody) === connector.routes.get(activeBody)
      ? states.get(activeBody) : undefined, inventory = inventories.get(activeBody);
    if (inventory && (!isLive(activeBody) || inventory.route !== connector.routes.get(activeBody) ||
      inventory.epoch !== product?.epoch || (current?.data?.inventory !== undefined && current.seq > inventory.seq)))
      inventories.delete(activeBody);
    const projected = inventories.has(activeBody) && current
      ? { ...current, data: { ...current.data, inventory: inventory.value } } : current;
    sidecar.emit('state.update', { status: { body: activeBody, steering_scope: isLive(activeBody) ? steering.scope : null, mode: 'coglet', connected: isLive(activeBody),
      busy: product?.turnBusy === true || !!product?.pausing || directWork.has(activeBody), adapter: env.ADAPTER_URL ?? 'local Paper',
      speaker_model: port.snapshot().selected.slow, factory_model: 'native Factory', models: port.snapshot(),
      play_profile: metadata ? playProfile(metadata) : null, reply_mode: metadata ? replyModeForBody(metadata) : null },
      bodies: fleet, state: projected ?? null });
    sidecar.projectPresence('tick');
    if (hudCustody && !hudCustody()) {
      hud?.invalidate();
      faceLabel = undefined;
      hudCustody = undefined;
    }
    if (faceLabel && faceLabel.body === activeBody && faceLabel.until > Date.now() && isLive(activeBody))
      sidecar.emit('presence.update', { mood: 'done', label: faceLabel.text, detail: '', milestoneText: null });
    if (isLive(activeBody)) {
      hudCustody ??= pinSelected(activeBody);
      hud?.syncHud(sidecar.view);
    }
  }
  const output = target => async value => {
    if (!isLive(target)) throw Error('Face helper custody lost');
    if (value.type === 'speech.speak_chunk') {
      const text = value.action.args.text;
      if (typeof text !== 'string') throw Error('Invalid native Face text');
      const product = products.get(target), epoch = product.epoch, route = connector.routes.get(target);
      const live = () => isLive(target) && product.current(epoch) && connector.routes.get(target) === route && !product.pausing;
      // Use the existing owner text gate, with no host-grounding bypass and no
      // retry. Only the adapter's exact shown evidence gets a shown badge.
      const limit = connector.replyLimit?.(target, bodies.get(target)?.owner?.data_class);
      const capped = limit !== undefined && text.length > limit;
      // The wire and text gate count UTF-16 units. Keep surrogate pairs intact.
      const paperText = capped ? text.slice(0, text.codePointAt(limit - 1) > 0xffff ? limit - 1 : limit) : text;
      const receipt = await connector.act('mc.reply', target, { text: paperText }, { deadline_s: 10, waitForPacing: true,
        dispatchSignal: product.dispatchAbort.signal, admit: () => live() ? live : false });
      if (!live()) return;
      const message = { id: value.action.id, thread: sidecar.thread, role: 'cogent', text,
        body: target, at: Date.now(), message_id: value.action.correlation_id };
      const shown = receipt?.source === 'adapter' && receipt.result?.status === 'done' && receipt.result.code === 'shown' &&
        typeof receipt.result.evidence?.shown === 'string';
      if (!shown || capped) sidecar.emit('chat.message', message);
      const shownText = receipt?.result?.evidence?.shown;
      if (shown) sidecar.shown({ ...message, text: shownText, source: 'adapter',
        ...(capped ? { id: `shown:${message.id}`, supplemental: true } : {}) });
      sidecar.emit('bus', { publisher: 'native/face', receipt, direction: '<- Paper' });
      if (shown && target === activeBody) {
        faceLabel = { body: target, text: shownText, until: Date.now() + 3000 };
        sidecar.emit('presence.update', { mood: 'done', label: shownText, detail: '', milestoneText: null });
        hud?.syncHud(sidecar.view);
      }
    } else if (value.type === 'product.report') {
      sidecar.emit('bus', { publisher: 'native/product', event: value.action, direction: '<- Coglet' });
    }
  };
  function productFor(target) {
    if (startups.has(target)) return startups.get(target);
    const startup = startProduct(target);
    startups.set(target, startup);
    const settled = () => startups.delete(target);
    startup.then(settled, settled);
    return startup;
  }
  async function startProduct(target) {
    const appearanceRoute = ownedRoute(target), generation = custody.get(target);
    const checkStartup = () => {
      const stopped = bootStops.get(target);
      // Explicit Stop fences queued input while allowing the same startup to reconcile it.
      const sameCustody = custody.get(target) === generation ||
        (stopped?.route === appearanceRoute && stopped?.priorGeneration === generation &&
          stopped?.generation === custody.get(target));
      if (closed || (appearanceRoute && (ownedRoute(target) !== appearanceRoute || !sameCustody)))
        throw Error('Helper custody changed during startup');
    };
    await retiring.get(target);
    checkStartup();
    if (products.has(target)) return products.get(target);
    const stateRoot = join(directory, target);
    const bin = env.COGLET_BIN ?? fileURLToPath(new URL('../coglet-companion/target/release/craftmax-coglet-companion', import.meta.url));
    const retained = existsSync(stateRoot);
    if (!createHost && !retained) {
      if (env.CRAFTMAX_INIT !== '1') throw Error('Native state missing; initialize once with CRAFTMAX_INIT=1');
      // Explicit fresh-only bootstrap. Partial state is retained on failure and
      // never deleted, retried or treated as approved recovered history.
      await promisify(execFile)(bin, ['--init', '--approve-bootstrap', stateRoot], { timeout: 30000, maxBuffer: 32768 });
    }
    checkStartup();
    const product = new NativeProduct({ connector, server: 'paper', body: target, owner, modelPort: port,
      stateRoot, bin, needsRecovery: retained, ...(createHost ? { createHost } : {}), onOutput: output(target),
      onAction: (type, value) => { sidecar.emit(type, { ...value,
        ...(value.receipt ? actionOutcome(value.receipt) : {}) }); refresh(); } });
    products.set(target, product);
    let appearance;
    try {
      await product.boot();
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
      const stopped = bootStops.get(target);
      if (stopped && stopped.route === ownedRoute(target) && stopped.generation === custody.get(target)) {
        const epoch = product.epoch;
        if (stopped.consumed || !(await stopped.result).paused || !isLive(target) ||
          ownedRoute(target) !== stopped.route || custody.get(target) !== stopped.generation)
          throw Error('Native startup Stop unconfirmed');
        stopped.consumed = true;
        await product.confirmGuestCancellation(epoch);
        if (bootStops.get(target) === stopped) bootStops.delete(target);
      }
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
        if (event.kind === 'world.observation' && event.payload.state.method === 'mc.state' &&
          isLive(target) && stateRoutes.get(target) === ownedRoute(target))
          product.deliver(event).catch(error => { if (products.get(target) === product && !closed) fail(error); });
      },
    }));
    const state = states.get(target);
    if (state && stateRoutes.get(target) === ownedRoute(target))
      observe({ server: 'paper', message: { jsonrpc: '2.0', method: 'mc.state', params: state } });
    return product;
  }
  async function admit(target, text, turn, stillCurrent = () => true) {
    const product = products.get(target);
    const check = () => {
      if (!stillCurrent()) throw Error('Steering target changed; select it again');
      if (!isLive(target)) throw Error('Pinned helper/owner is not live');
      if (directWork.has(target)) throw Error('Native product busy; Stop the helper to reconcile outstanding work');
      if (transitioning || occupied() || startups.has(target) || !product || !product.current(product.epoch))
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
    }
    const correlation = randomBytes(16).toString('hex');
    sidecar.emit('chat.message', { id: correlation, thread: sidecar.thread, role: 'user', text, body: target, at: Date.now() });
    currentTurns.set(target, correlation);
    faceLabel = undefined;
    const pending = product.chat(text, { correlation_id: correlation });
    hud?.admitTurn(turn);
    refresh();
    pending.catch(fail).finally(refresh);
    return { accepted: true, id: correlation, thread: sidecar.thread };
  }
  const notification = ({ server, message }) => {
    if (closed || server !== 'paper') return;
    const target = message?.params?.body, data = message?.params?.data;
    if (message.method === 'mc.heard') {
      // Connector has authenticated and sequenced this event. The adapter
      // resolves the addressed body, including whispers with no name in text.
      if (isLive(target) && data?.player === owner && Number.isSafeInteger(message.params.seq))
        chatTo(target, data.text).catch(fail);
      return;
    }
    if (message.method === 'body.appeared') {
      if (!isLive(target) || data?.owner?.online !== true || data.owner.player !== owner) custody.set(target, {});
      if (appearances.get(target)?.route !== connector.routes.get(target) || data?.owner?.player !== owner) {
        states.delete(target); stateRoutes.delete(target);
      }
      bodies.set(target, { ...data, body: target });
      appearances.set(target, { server, message: structuredClone(message), route: connector.routes.get(target) });
    }
    const appearance = appearances.get(target), route = connector.routes.get(target);
    if (message.method === 'mc.state' && bodies.has(target)) {
      if (data.owner && (data.owner.player !== owner || data.owner.online !== true)) custody.set(target, {});
      if (appearance?.route === route && bodies.get(target)?.owner?.player === owner &&
        (!data.owner || data.owner.player === owner)) {
        if (appearance.stoppedEpoch !== undefined) {
          if (appearance.stoppedEpoch === null || data.owner?.online !== true ||
            data.owner.stop_epoch !== appearance.stoppedEpoch) return;
          delete appearance.stoppedEpoch;
        }
        states.set(target, structuredClone(message.params)); stateRoutes.set(target, connector.routes.get(target));
        if (data.owner) bodies.set(target, { ...bodies.get(target), owner: { ...bodies.get(target).owner, ...data.owner } });
      } else { states.delete(target); stateRoutes.delete(target); bodies.delete(target); appearances.delete(target); }
    }
    if (message.method === 'body.stopped' && appearance?.route === route && route?.server === server) {
      custody.set(target, {});
      appearance.stoppedEpoch = data?.reason === 'owner_stop' && typeof data.stop_epoch === 'string' && data.stop_epoch
        ? data.stop_epoch : null;
      states.delete(target); stateRoutes.delete(target); inventories.delete(target);
      if (target === activeBody) chatAdmission = {};
      directWork.delete(target);
    }
    if (message.method === 'body.gone') {
      // Connector delivers removal only from the current authority and removes the route first.
      directWork.delete(target);
      bootStops.delete(target); custody.delete(target); bodies.delete(target); states.delete(target); stateRoutes.delete(target);
      appearances.delete(target); inventories.delete(target); currentTurns.delete(target);
      ingresses.get(target)?.close(); ingresses.delete(target);
      const product = products.get(target);
      if (product) {
        products.delete(target);
        const retirement = product.close();
        retiring.set(target, retirement);
        retirement.then(() => retiring.delete(target), fail);
      }
    }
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
    try { await productFor(body); }
    catch (error) {
      connector.off('notification', notification); connector.off('transport-closed', disconnected);
      await hud?.close();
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
  async function chat(text, turn, voiceRoster, voiceCustody, gazed) {
    if (!validNativeChat(text)) throw Error('Invalid native owner chat');
    const target = addressedHelper(text, voiceRoster ?? roster()) ?? gazed ?? activeBody;
    if (voiceCustody && !voiceCustody.get(target)?.())
      throw new StaleVoiceCapture('Addressed helper route changed or custody revoked; discarded transcript');
    return chatTo(target, text, turn);
  }
  async function chatTo(target, text, turn) {
    if (!validNativeChat(text)) throw Error('Invalid native owner chat');
    if (!isLive(target)) throw Error('Pinned helper/owner is not live');
    if (!products.has(target)) {
      if (transitioning || occupied()) throw Error('Native product unavailable or busy');
      const live = pinHelper(target), admission = chatAdmission;
      transitioning = true;
      try {
        const product = await productFor(target);
        await product.idle;
        if (!live() || chatAdmission !== admission)
          throw Error('Helper custody changed during startup');
      } finally { transitioning = false; refresh(); }
    }
    return admit(target, text, turn);
  }
  const controls = {
    getModels: () => port.snapshot(),
    setModels: async value => {
      if (transitioning || occupied()) throw Error('Wait for the active turn before changing models');
      transitioning = true;
      try { return await port.update(value); }
      finally { transitioning = false; refresh(); }
    },
    chat: (text, _options, turn) => chat(text, turn),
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
      const plan = sidecar.buildSnapshot(target), actual = spatialTarget(plan,request);
      if (!actual || request.part_id !== actual.part_id || request.cells.length !== actual.cells.length ||
          actual.cells.some((cell,index) => cell !== request.cells[index]) ||
          (request.mode === 'retry' && !actual.reach)) throw Error('Steering cells do not match the current build');
      const context = JSON.stringify({part:actual.name,bounds:actual.bbox,cells:actual.cells});
      const message = request.mode === 'retry'
        ? `[Retry from stance ${context}] Retry these exact out_of_reach cells from a closer stance within 4.0 m. Preserve the design.`
        : `[Steer ${context}] ${text}`;
      if (!validNativeChat(message)) throw Error('Invalid native owner chat');
      if (request.mode === 'retry') {
        const key = JSON.stringify([plan.job_id,plan.revision,actual.cells]);
        if (scope.used.has(key) || scope.used.size>=128) throw Error('Retry already requested for this target');
        scope.used.add(key);
      }
      return admit(target,message,undefined,stillCurrent);
    },
    captureVoiceChat: () => {
      const target = activeBody, live = pinSelected(target);
      if (!live() || transitioning) throw Error('Selected helper unavailable');
      const helpers = roster();
      const pins = new Map(helpers.map(b => [b.body, pinHelper(b.body)])), pressedAt = Date.now();
      return (text, _options, turn) => {
        if (!live()) throw new StaleVoiceCapture('Helper selection or route changed; discarded transcript');
        return chat(text, turn, helpers, pins, gazeTarget(helpers, pressedAt));
      };
    },
    history: async () => ({ thread: sidecar.thread, messages: sidecar.snapshot().chat, more: false }),
    selectHelper: async target => {
      if (!isLive(target)) throw Error('Helper/owner is not live');
      if (transitioning || occupied()) throw Error('Stop active work before switching helper');
      if (target === activeBody && products.has(target)) return { body: target };
      const route = ownedRoute(target);
      const stillAvailable = () => !closing && isLive(target) && ownedRoute(target) === route && !occupied();
      transitioning = true;
      try {
        const selected = await productFor(target);
        await selected.idle; // Initial retained observation is read-only boot work.
        if (!stillAvailable()) throw Error('Helper unavailable or Stop active work before switching helper');
        await hud?.close();
        if (!stillAvailable()) {
          const previous = activeBody;
          hudCustody = undefined;
          hud = previous ? createHud(previous, () => pinSelected(previous)) : null;
          throw Error('Helper unavailable or Stop active work before switching helper');
        }
        activeBody = target; selection = {}; hudCustody = undefined; faceLabel = undefined;
        hud = createHud(target, () => pinSelected(target));
        return { body: target };
      } finally { transitioning = false; refresh(); }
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
      if (decision !== 'clear') throw Error('Approval unavailable in Flightdeck. Confirm as the owner in Minecraft.');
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
      if (op !== 'mc.stop' && (startups.has(target) || transitioning || occupied() || directWork.has(target) || !product || product.closed || product.needsRecovery)) throw Error('Native product owns this body; Stop before replacing work');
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
        product.current(epoch) && !product.pausing;
      if (op !== 'mc.stop') directWork.set(target, reservation);
      sidecar.emit('action.start', { id, op, args, body: target, message_id: currentTurns.get(target), status: 'admitted', direction: '-> Paper' });
      const run = async () => {
        let receipt = op === 'mc.stop' ? (await stop(target, {scoped:explicitBody !== undefined})).outcome
          : await connector.act(op, target, args, { deadline_s: op === 'mc.follow' ? 60 : 10,
            ...(op === 'mc.follow' ? { onStarted: receipt => {
              if (live()) sidecar.emit('action.result', {
                id, op, body: target, receipt, ...actionOutcome(receipt), direction: '<- Paper' });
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
        sidecar.emit('action.result', { id, op, body: target, receipt, ...actionOutcome(receipt), direction: '<- Paper' });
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
    },
    close() {
      if (closing) return closing;
      transitioning = true;
      closing = (async () => {
        try { await hud?.close(); }
        finally {
          closed = true;
          connector.off('notification', notification); connector.off('transport-closed', disconnected);
          for (const binding of ingresses.values()) binding.close();
          await Promise.all([Promise.allSettled(startups.values()), ...retiring.values(),
            ...[...products.values()].map(product => product.close())]);
        }
      })();
      return closing;
    } };
}
