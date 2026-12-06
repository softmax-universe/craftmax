// Synchronous JSON reducer. The host owns transport and observations.
const copy = value => JSON.parse(JSON.stringify(value));
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
const same = (a, b) => canonical(a) === canonical(b);
const key = action => canonical({ kind: action.kind, payload: action.payload });
const keys = (v, required, optional = []) => v && typeof v === 'object' && !Array.isArray(v)
  && required.every(k => Object.hasOwn(v, k)) && Object.keys(v).every(k => [...required, ...optional].includes(k));
const positive = n => Number.isSafeInteger(n) && n > 0;
const itemId = v => typeof v === 'string' && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v);
const held = v => keys(v, ['item', 'count']) && itemId(v.item) && positive(v.count) && v.count <= 64;
const inventory = v => Array.isArray(v) && v.length <= 1 && v.every(held);
const point = v => keys(v, ['x', 'y', 'z']) && Object.values(v).every(Number.isFinite);
const position = v => point(v) && Object.values(v).every(Number.isSafeInteger)
  && Math.abs(v.x) <= 30000000 && Math.abs(v.z) <= 30000000 && v.y >= -2048 && v.y <= 2047;
function containerItems(v) {
  return Array.isArray(v) && v.length <= 54 && new Set(v.map(s => s?.slot)).size === v.length
    && v.every(s => keys(s, ['slot', 'item', 'count']) && Number.isSafeInteger(s.slot)
      && s.slot >= 0 && s.slot < 54 && itemId(s.item) && positive(s.count) && s.count <= 64);
}
function prediction(kind, payload, hand) {
  const code = { 'mc.query': 'queried', 'mc.goto': 'arrived', 'mc.view_container': 'container_viewed',
    'mc.take': 'taken', 'mc.store': 'stored', 'mc.stop': 'stopped', 'mc.reply': 'shown' }[kind];
  if (kind === 'llm.complete') return { kind: 'llm.reply', schema: copy(payload.schema) };
  const expected = { status: 'done', code };
  if (kind === 'mc.query') expected.what = 'inventory';
  if (kind === 'mc.goto') { expected.goal = { x: payload.x, y: payload.y, z: payload.z }; expected.r = payload.r; }
  if (kind === 'mc.view_container') expected.items = 'unique slots, positive stack counts';
  if (kind === 'mc.take' || kind === 'mc.store') {
    expected.item = payload.item;
    expected.minCount = 1;
    expected.maxCount = payload.count;
    expected.beforeHeld = copy(hand);
  }
  return expected;
}
function fits(pending, result) {
  const { action: a, expected: p } = pending;
  if (result?.status !== p.status || result?.code !== p.code) return false;
  const e = result.evidence;
  if (a.kind === 'mc.query') return e?.what === 'inventory' && inventory(e.inventory);
  if (a.kind === 'mc.goto') {
    if(!position(e?.pos))return false;
    const ds=['x','y','z'].map(k=>Math.max(e.pos[k]-p.goal[k],p.goal[k]-(e.pos[k]+1),0));
    const squared=ds.reduce((n,d)=>n+d*d,0),radiusSquared=p.r**2;
    // Wire positions are half-open floored cells, not precise lower corners.
    // Keep the excluded-upper-face tangency negative: a merely adjacent cell
    // that cannot actually intersect the arrival sphere is still a failure.
    return squared<radiusSquared||(squared===radiusSquared&&['x','y','z'].every(k=>p.goal[k]<e.pos[k]+1));
  }
  if (a.kind === 'mc.view_container') return containerItems(e?.items);
  if (a.kind === 'mc.take' || a.kind === 'mc.store') {
    if (!e || e.item !== p.item || !positive(e.count) || e.count > p.maxCount) return false;
    const count = a.kind === 'mc.take' ? e.count : p.beforeHeld.count - e.count;
    return count >= 0 && same(e.held, count === 0 ? null : { item: p.item, count });
  }
  return true;
}

export function initialHaulMemory(body) {
  if (typeof body !== 'string' || !body) throw new TypeError('body must be nonempty');
  return { version: 1, body, sequence: 0, job: null, inFlight: null, stop: null, model: null,
    banned: [], seenJobs: [], history: [], available: true };
}

/** Same normalized host envelope as core/index.js, not wire JSON-RPC. */
export function haulStep(event, memory) {
  const m = copy(memory);
  const actions = [];
  const emit = (kind, payload) => {
    const action = { kind, body: m.body, correlation_id: `${m.body}:${++m.sequence}`, payload: copy(payload) };
    const expected = prediction(kind, payload, m.job?.held ?? null);
    m.history.push({ action: copy(action), expected: copy(expected) });
    actions.push(action);
    return { action, expected };
  };
  const record = (pending, result) => {
    const entry = m.history.find(h => h.action.correlation_id === pending.action.correlation_id);
    if (entry) entry.result = copy(result);
  };
  const help = () => {
    m.job.status = 'needs-help';
    if (m.job.helpReported) return;
    m.job.helpReported = true;
    emit('mc.reply', { text: `Haul needs help: delivered ${m.job.moved} / ${m.job.total ?? 'unknown'}. Held items are preserved; no automatic replan is supported.` });
  };
  const fail = (reason, ban = true) => {
    const j = m.job;
    if (!j || j.escalated) return;
    const failed = m.inFlight;
    if (ban && failed && !m.banned.includes(key(failed.action))) m.banned.push(key(failed.action));
    j.status = 'stopped';
    j.escalated = true;
    j.failure = { action: failed ? copy(failed.action) : null, expected: failed ? copy(failed.expected) : null, reason: copy(reason) };
    // Retain the occupied slot until a successful stop result, even on model errors.
    m.stop = emit('mc.stop', {});
    const request = emit('llm.complete', { purpose: 'haul-needs-help',
      prompt: canonical({ instruction: 'This haul is stopped. No safe automatic haul replan is supported. Return {"plan":[]} for owner help. Never repeat a banned action or discard held items.',
        job: j, banned: m.banned, observation: m.observation ?? null }),
      schema: { type: 'object', additionalProperties: false, required: ['plan'],
        properties: { plan: { type: 'array', maxItems: 0 } } } });
    m.model = { correlation_id: request.action.correlation_id };
  };
  const dispatch = (kind, payload) => {
    const candidate = { kind, payload };
    if (m.banned.includes(key(candidate))) { fail({ code: 'banned_action', candidate }); return; }
    m.inFlight = emit(kind, payload);
    m.job.expected = copy(m.inFlight.expected);
  };
  const finish = () => {
    m.job.status = 'done';
    m.job.phase = 'done';
    emit('mc.reply', { text: `Haul complete: delivered ${m.job.moved} / ${m.job.total}.` });
  };
  const take = () => {
    const next = m.job.remaining.find(s => s.count > 0);
    if (!next) { finish(); return; }
    m.job.phase = 'take';
    dispatch('mc.take', { ...m.job.params.from, item: next.item, count: Math.min(64, next.count) });
  };
  const go = (end, phase) => {
    m.job.phase = phase;
    // Approach the air cell above a container, not its solid collision box.
    const p=m.job.params[end];
    dispatch('mc.goto', { ...p, y: p.y + 1, r: 1 });
  };

  if (event?.body !== m.body) return { actions, memory: m };
  if (event.kind === 'body.gone') {
    m.available = false;
    m.inFlight = null; m.stop = null; m.model = null;
    if (m.job) m.job.status = 'stopped';
  } else if (event.kind === 'mc.state') {
    // Pushed inventory is diagnostic only: a new job always obtains a fresh query.
    m.observation = copy(event.payload ?? {});
  } else if (event.kind === 'job.start') {
    const p = event.payload;
    if (!m.available || m.inFlight || m.stop || m.model || m.job?.status === 'running'
      || !keys(p, ['id', 'kind', 'params']) || typeof p.id !== 'string' || !p.id || m.seenJobs.includes(p.id)
      || p.kind !== 'haul' || !keys(p.params, ['from', 'to'], ['item', 'count'])
      || !position(p.params.from) || !position(p.params.to) || same(p.params.from, p.params.to)
      || (Object.hasOwn(p.params, 'item') && !itemId(p.params.item))
      || (Object.hasOwn(p.params, 'count') && !positive(p.params.count))) return { actions, memory: m };
    m.seenJobs.push(p.id);
    m.job = { id: p.id, kind: 'haul', params: copy(p.params), status: 'running', phase: 'inventory',
      held: null, initialHeld: null, remaining: [], total: null, moved: 0, expected: null, escalated: false };
    dispatch('mc.query', { what: 'inventory' });
  } else if (event.kind === 'mc.stuck' && !m.stop && m.inFlight && m.job?.status === 'running'
    && event.correlation_id === m.inFlight.action.correlation_id) {
    fail({ kind: 'mc.stuck', payload: event.payload ?? {} });
  } else if (event.kind === 'mc.result') {
    if (m.stop && event.correlation_id === m.stop.action.correlation_id) {
      record(m.stop, event.payload ?? {});
      if (fits(m.stop, event.payload)) { m.stop = null; m.inFlight = null; }
      else help();
    } else if (!m.stop && m.inFlight && m.job?.status === 'running'
      && event.correlation_id === m.inFlight.action.correlation_id) {
      const pending = m.inFlight;
      const result = event.payload ?? {};
      record(pending, result);
      if (!fits(pending, result)) fail(result);
      else {
        const j = m.job;
        const e = result.evidence;
        // Keep pending while interpreting evidence so a semantic failure bans it.
        if (pending.action.kind === 'mc.query') {
          j.initialHeld = copy(e.inventory[0] ?? null);
          j.held = copy(j.initialHeld);
          // This query succeeded; occupied-hand policy is not a failed read.
          if (j.held) fail({ code: 'preexisting_held', held: j.held }, false);
          else { m.inFlight = null; go('from', 'source'); }
        } else if (pending.action.kind === 'mc.goto') {
          m.inFlight = null;
          if (j.phase === 'source') { j.phase = 'view'; dispatch('mc.view_container', j.params.from); }
          else if (j.phase === 'return') take();
          else { j.phase = 'store'; dispatch('mc.store', { ...j.params.to, ...j.held }); }
        } else if (pending.action.kind === 'mc.view_container') {
          let budget = j.params.count ?? 3456;
          // Stable slot order determines which materials satisfy an unfiltered count.
          for (const s of [...e.items].sort((a, b) => a.slot - b.slot)) {
            if (budget === 0 || (j.params.item && s.item !== j.params.item)) continue;
            const n = Math.min(s.count, budget);
            const row = j.remaining.find(r => r.item === s.item);
            if (row) row.count += n; else j.remaining.push({ item: s.item, count: n });
            budget -= n;
          }
          j.total = j.remaining.reduce((n, s) => n + s.count, 0);
          m.inFlight = null;
          take();
        } else if (pending.action.kind === 'mc.take') {
          const row = j.remaining.find(s => s.item === e.item);
          row.count -= e.count;
          j.held = copy(e.held);
          m.inFlight = null;
          go('to', 'destination');
        } else if (pending.action.kind === 'mc.store') {
          j.moved += e.count;
          j.held = copy(e.held);
          m.inFlight = null;
          if (j.held) dispatch('mc.store', { ...j.params.to, ...j.held });
          else if (j.moved === j.total) finish();
          else go('from', 'return');
        }
      }
    }
  } else if (event.kind === 'llm.reply' && m.model && event.correlation_id === m.model.correlation_id) {
    const entry = m.history.find(h => h.action.correlation_id === m.model.correlation_id);
    if (entry) entry.result = copy(event.payload ?? {});
    m.model = null;
    // Even a nonempty recorded reply is not an authorized physical plan.
    help();
  }
  return { actions, memory: m };
}
