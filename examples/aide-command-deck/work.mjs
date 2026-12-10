// Order controller jobs by their first observed request, never by a later poll.
// Shared by mission and chat so replay and live views agree. No input mutation.
export function orderWork(actions) {
  const start = action => new Date(action.started ?? action.time).getTime();
  const stamp = action => new Date(action.time ?? action.started).getTime();
  const key = action => action.source === 'controller' && action.job_id
    ? JSON.stringify([action.body ?? action.args?.body, action.job_id]) : null;
  const first = new Map();
  for (const action of actions) {
    const id = key(action), at = start(action);
    if (id !== null && Number.isFinite(at)) first.set(id, Math.min(first.get(id) ?? Infinity, at));
  }
  const origin = action => first.get(key(action)) ?? start(action);
  return [...actions].sort((a,b) => origin(a) - origin(b) || start(a) - start(b) || stamp(a) - stamp(b));
}

// Read-only mission/loop projection. Embedded verbatim in the standalone UI.
export function projectWork(overview, actions, now = Date.now(), streamLive = true) {
  const list = value => Array.isArray(value) ? value : [];
  const status = overview.status ?? {}, body = status.body?.body ?? status.body;
  const state = overview.state ?? {};
  const reading = Array.isArray(state.bodies) ? state.bodies.find(item => item.body === body)
    ?? (body == null && state.bodies.length === 1 ? state.bodies[0] : {}) : state.body && state.body !== body ? {} : state;
  const data = reading?.data ?? reading ?? {};
  const terminal = item => ['done','completed','failed','cancelled','canceled','rejected','blocked','ended'].includes(String(item.status ?? item.state).toLowerCase()) || item.loop?.phase === 'ended';
  const isActive = item => !terminal(item) && (['running','active','in_progress','working','building','verifying','assigned'].includes(String(item.status ?? item.state).toLowerCase()) || Boolean(item.loop?.phase));
  const active = items => list(items).find(isActive);
  if (!streamLive) return {task:'Current task unavailable · stream stale',goal:'Active goal unavailable · stream stale',fast:'unavailable · stream stale',slow:'unavailable · stream stale',activeCount:0};
  const label = item => String(item.title ?? item.name ?? item.goal ?? item.description ?? item.id ?? '');
  const factory = active(overview.tasks), goal = active(overview.goals);
  const matches = action => body != null && (action.body ?? action.args?.body) === body;
  const stamp = action => new Date(action.time ?? action.started).getTime();
  const scoped = list(actions).filter(matches).sort((a,b) => stamp(a) - stamp(b));
  // Controller job IDs are single-use: a terminal report remains authoritative
  // even when an older in-flight poll arrives later with a different request ID.
  const settled = new Set(scoped.filter(action => action.source === 'controller' && action.job_id
    && ['done','deadline','failed','cancelled'].includes(action.status)).map(action => action.job_id));
  const selected = orderWork(scoped).filter(action => !(action.source === 'controller' && action.status === 'running' && settled.has(action.job_id)));
  // Latest authoritative job/Stop supersedes older running reports for this body.
  const stop = selected.findLast(action => action.op === 'mc.stop' && action.status === 'done');
  const afterStop = action => !stop || selected.indexOf(action) >= selected.indexOf(stop);
  const latest = [...selected].reverse().find(action => afterStop(action) && ((action.source === 'controller' && action.job_id)
    || (action.op === 'mc.stop' && action.status === 'done')));
  const fresh = action => { const age = now - new Date(action.time ?? action.started).getTime(); return Number.isFinite(age) && age >= 0 && age < 30000; };
  const controller = latest?.source === 'controller' && latest.status === 'running' && fresh(latest) ? latest : null;
  const stopIndex = selected.findLastIndex(action => action.op === 'mc.stop' && action.status === 'done');
  const pending = selected.slice(stopIndex + 1).reverse().find(action => action._event === 'action.start' && fresh(action)
    && (!latest || stamp(action) > stamp(latest)));
  const connected = status.connected !== false;
  // A cached mc.state cannot resurrect work settled by a newer job/Stop receipt.
  const nativeCurrent = !latest || (Number.isFinite(reading?.at) && reading.at > stamp(latest));
  const nativeFresh = Number.isFinite(reading?.at) && now >= reading.at && now - reading.at < 30000;
  const native = body != null && connected && nativeCurrent && nativeFresh && data.task != null ? String(reading.activity?.operation ?? 'Minecraft task ' + data.task) : null;
  const progress = action => Object.entries(action.progress ?? {}).map(([key,value]) => key + ' ' + value).join(' · ');
  const describe = action => String(action.op).replace(/_status$/, '') + ' · ' + (action.controller_status ?? action.status ?? 'running')
    + (action.job_id ? ' · ' + action.job_id : '') + (progress(action) ? ' · ' + progress(action) : '')
    + (action.stop_unconfirmed ? ' · stop unconfirmed' : '');
  const reported = controller ? 'Controller · ' + describe(controller) + ' · last reported' : null;
  const fast = connected ? reported ?? native ?? (pending ? 'running ' + pending.op : null) : null;
  const busy = status.busy === true;
  const activity = status.activity ?? status.live_activity?.last_tool ?? status.live_activity?.last_thought;
  const speaker = busy ? 'Speaker · ' + (activity || 'working') : null;
  const intent = busy || fast ? [...list(overview.chat)].reverse().find(message => message.role === 'user')?.text : null;
  const last = selected.at(-1);
  return {
    activeCount: list(overview.tasks).filter(isActive).length,
    task: factory ? label(factory) : fast ?? speaker ?? 'No current task reported',
    goal: goal ? label(goal) : intent ? 'User intent · ' + intent : 'No active goal reported',
    fast: fast ?? (busy && /\baide_act\b/.test(String(activity)) ? 'awaiting aide_act · no current Minecraft receipt' : null) ?? (last ? 'Last reported · ' + describe(last) + (!fresh(last) || !connected ? ' · stale' : '') : 'idle'),
    slow: speaker ?? 'idle',
  };
}
