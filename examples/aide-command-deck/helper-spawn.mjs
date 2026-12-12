import { sanitize } from './diagnostic-sanitize.mjs';

const unavailable = { error: 'spawn_unavailable' };
const kinds = new Set(['allay', 'golem']);
const requestedKinds = new Set([...kinds, 'villager']);
const namePattern = /^[A-Za-z0-9]{1,16}$(?![\s\S])/;
export const spawnToken = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$(?![\s\S])/.test(value);
export const spawnKind = kind => kinds.has(kind);
export function validName(name, env) {
  return typeof name === 'string' && namePattern.test(name) && sanitize(name, env) === name;
}

export async function helperSpawnRequest(req, json, origin, spawn) {
  if (!spawn || req.headers.host !== new URL(origin).host || req.headers.origin !== origin ||
      req.headersDistinct?.host?.length !== 1 || req.headersDistinct?.origin?.length !== 1 ||
      req.method !== 'POST' || (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') {
    json(403, unavailable); return;
  }
  try {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 512) { json(400, { error: 'invalid_spawn' }); return; }
      chunks.push(chunk);
    }
    let request;
    try { request = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
    catch { json(400, { error: 'invalid_spawn' }); return; }
    if (!request || typeof request !== 'object' || Array.isArray(request) || !Object.hasOwn(request, 'kind') ||
        Object.keys(request).some(key => key !== 'kind' && key !== 'name') ||
        !requestedKinds.has(request.kind) ||
        (Object.hasOwn(request, 'name') && !validName(request.name))) {
      json(400, { error: 'invalid_spawn' }); return;
    }
    const result = await spawn(request);
    if (result?.confirmed === true) json(200, { confirmed: true, selected: result.selected === true });
    else json(403, unavailable);
  } catch {
    // RCON replies and exceptions can contain credentials or arbitrary host text.
    json(403, unavailable);
  }
}

export function helperSpawn({ send, fleet, routeFor, isOnline, selectedBody, sessionFor, presenceFor, selection, select, timeoutMs = 8000 }) {
  let pending;
  function capacity() {
    const bodies = fleet();
    const max = bodies[0]?.capabilities?.max_helpers_per_owner;
    return Number.isSafeInteger(max) && max > 0 &&
      bodies.every(body => body.capabilities?.max_helpers_per_owner === max) ? max : null;
  }
  function availability() {
    const max = capacity();
    const anchor = selectedBody(), route = routeFor(anchor);
    const session = sessionFor(route), presence = presenceFor(anchor);
    return send && max && route && isOnline(anchor) && spawnToken(session) && spawnToken(presence)
      ? { max, anchor, route, session, presence } : null;
  }
  return {
    status() {
      return { spawn_available: !!availability(), max_helpers_per_owner: capacity() };
    },
    observe(body) {
      // Only the native authenticated body.appeared listener supplies candidates.
      const route = routeFor(body);
      if (pending?.dispatched && !pending.before.has(body) && route)
        pending.observed.set(body, route);
      pending?.watch?.();
      pending?.check?.();
    },
    reconcile() { pending?.watch?.(); pending?.check?.(); },
    async spawn(request) {
      const available = availability();
      if (!available || pending || !kinds.has(request.kind) || fleet().length >= available.max) return;
      const attempt = { before: new Set(fleet().map(body => body.body)), observed: new Map() };
      const selectedBefore = selection();
      pending = attempt;
      // Owner/route loss is latched: a later return of the same owner cannot revive this attempt.
      const current = () => {
        if (!attempt.lost && routeFor(available.anchor) === available.route && isOnline(available.anchor) &&
            sessionFor(available.route) === available.session && presenceFor(available.anchor) === available.presence) return true;
        attempt.lost = true;
        return false;
      };
      attempt.watch = current;
      const admit = () => {
        if (!current() || selection() !== selectedBefore || capacity() !== available.max || fleet().length >= available.max) return false;
        attempt.dispatched = true;
        return true;
      };
      try {
        const target = await send(request, admit, available);
        if (!target || !attempt.dispatched || !current()) return;
        const confirmed = () => {
          const route = attempt.observed.get(target);
          const body = fleet().find(item => item.body === target);
          return current() && route && route.generation === available.route.generation &&
            routeFor(target) === route && isOnline(target) && body?.kind === request.kind &&
            (request.name === undefined || body.name?.toLowerCase() === '[ai] ' + request.name.toLowerCase());
        };
        const observed = await new Promise(resolve => {
          const timer = setTimeout(() => resolve(false), timeoutMs);
          attempt.check = () => {
            if (current() && !confirmed()) return;
            clearTimeout(timer);
            resolve(!!confirmed());
          };
          attempt.check();
        });
        if (!observed || !confirmed()) return;
        const maySelect = () => confirmed() && selection() === selectedBefore;
        let selected = false;
        if (maySelect()) {
          try { await select(target, maySelect); selected = true; }
          catch { /* Existing selection and busy-work guards retain the current lock. */ }
        }
        return { confirmed: true, selected };
      } finally { pending = undefined; }
    },
  };
}
