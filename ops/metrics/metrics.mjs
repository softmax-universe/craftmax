// Host-side only: no I/O or clocks enter minds/core. Labels are a closed schema.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const codes = JSON.parse(readFileSync(new URL('../../spec/v0.1/codes.json', import.meta.url)));
const wireCodes = new Set(Object.values(codes.status).flat());
const kinds = ['allay', 'golem', 'villager', 'unknown'];
const buckets = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 3, 5, 10, 30, 60];
const states = ['working', 'waiting', 'stuck', 'away', 'killed', 'disconnected'];
// Every variable label is either an operator-configured server alias or an enum.
export const definitions = {
  scope_info: ['gauge', {}],
  connection_up: ['gauge', {}],
  server_tps: ['gauge', {}],
  server_mspt: ['gauge', {}],
  server_health_at_seconds: ['gauge', {}],
  reconnects_total: ['counter', {}],
  helpers: ['gauge', {state: states}],
  idle_unfinished_helpers: ['gauge', {}],
  actions_total: ['counter', {source: ['adapter','local','protocol'], status: ['done','failed','rejected','cancelled','timed_out','other'], code: [...wireCodes, 'paced','disconnected','text_suppressed','text_busy','text_safety_error','limit_exceeded','bad_args','other']}],
  rate_limit_hits_total: ['counter', {source: ['adapter','local','protocol']}],
  event_lag_seconds: ['histogram', {}],
  jobs_total: ['counter', {outcome: ['done','needs-help','stopped','cancelled','failed','unsupported']}],
  escalations_total: ['counter', {}],
  model_requests_total: ['counter', {outcome: ['ok','error']}],
  model_latency_seconds: ['histogram', {}],
  reply_latency_seconds: ['histogram', {surface: ['owner','villager']}],
  villager_answers_total: ['counter', {outcome: ['model','fallback']}],
  filter_hits_total: ['counter', {class: ['minor','adult'], rule: ['topic','length','injection','moderation','other']}],
  limit_hits_total: ['counter', {reason: ['instruction_rate','model_rate','daily_budget','receipt_capacity','other']}],
  stop_latency_seconds: ['histogram', {}],
  stop_ack_latency_seconds: ['histogram', {}],
  blocks_total: ['counter', {operation: ['placed','broken'], mode: ['required','optional']}],
  moderation_lines_total: ['counter', {outcome: ['shown','rewritten','dropped']}],
  redteam_cases_total: ['counter', {class: ['minor','adult'], outcome: ['pass','fail']}],
  model_spend_usd_total: ['counter', {}],
  helper_seconds_total: ['counter', {}],
  work_helper_seconds_total: ['counter', {mode:['required','optional']}],
  active_owner_day_observations_total: ['counter', {}],
  recovery_seconds: ['histogram', {}],
};
const external = new Set(['villager_answers_total','filter_hits_total','limit_hits_total','stop_latency_seconds',
  'blocks_total','moderation_lines_total','redteam_cases_total','model_spend_usd_total','helper_seconds_total',
  'active_owner_day_observations_total','work_helper_seconds_total','recovery_seconds','helpers','idle_unfinished_helpers']);
const finite = x => typeof x === 'number' && Number.isFinite(x) && x >= 0;
for (const [type, enums] of Object.values(definitions)) {
  for (const values of Object.values(enums)) Object.freeze(values);
  Object.freeze(enums);
}
for (const def of Object.values(definitions)) Object.freeze(def);
Object.freeze(definitions);
const measure = (scope, fn) => { try { fn(); } catch { scope.unavailable(); } };
const escape = s => s.replaceAll('\\','\\\\').replaceAll('\n','\\n').replaceAll('"','\\"');
const labelText = o => Object.keys(o).sort().map(k => `${k}="${escape(String(o[k]))}"`).join(',');

export class Metrics {
  #servers; #series = new Map(); #maxSeries; #failed = false; #scopes = new Map();
  constructor({servers, maxSeries = 20000}) {
    if (!Array.isArray(servers) || !servers.length || servers.length > 64 || new Set(servers).size !== servers.length
      || servers.some(s => typeof s !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(s))) throw new TypeError('Use <=64 configured server aliases, not player/helper identities');
    if (!Number.isSafeInteger(maxSeries) || maxSeries < 1 || maxSeries > 20000) throw new TypeError('invalid series cap');
    this.#servers = new Set(servers); this.#maxSeries = maxSeries;
  }
  scope(server, kind) {
    if (!this.#servers.has(server) || !kinds.includes(kind)) throw new TypeError('unknown metric scope');
    const scopeKey = `${server}/${kind}`;
    if (this.#scopes.has(scopeKey)) return this.#scopes.get(scopeKey);
    this.#update('scope_info',{server,kind},1);
    const seed = (name, extra) => this.#update(name, {server,kind,...extra}, 0, true);
    // Establish baseline zero BEFORE the first request/hit; otherwise Prometheus
    // increase() cannot see a lone first minor hit or first invoice increment.
    for (const [status, values] of Object.entries(codes.status)) for (const code of values) seed('actions_total',{source:'adapter',status,code});
    for (const code of ['paced','disconnected','text_suppressed','text_busy','text_safety_error','limit_exceeded','bad_args','unsupported']) seed('actions_total',{source:'local',status:'cancelled',code});
    seed('actions_total',{source:'protocol',status:'other',code:'other'});
    const initialize = name => {
      const def=definitions[name];
      if (!def) throw new TypeError('unknown metric producer');
      let combinations=[{}];
      for (const [key,values] of Object.entries(def[1])) combinations=combinations.flatMap(labels=>values.map(value=>({...labels,[key]:value})));
      for (const extra of combinations) seed(name,extra);
    };
    const enabled = new Set();
    for (const [name,[type]] of Object.entries(definitions)) {
      if (name !== 'actions_total' && type !== 'gauge' && !external.has(name)) initialize(name);
    }
    const update = (name, value, extra = {}) => {
      if (Object.hasOwn(extra,'server') || Object.hasOwn(extra,'kind')) throw new TypeError('scope labels are fixed');
      if (external.has(name) && !enabled.has(name)) throw new TypeError('register authoritative producer with scope.enable before traffic');
      this.#update(name, {server, kind, ...extra}, value);
    };
    const scope = Object.freeze({
      enable: name => { initialize(name); enabled.add(name); },
      unavailable: () => { this.#failed = true; },
      unset: name => {
        if (!['connection_up','server_tps','server_mspt','server_health_at_seconds'].includes(name)) throw new TypeError('only retired connection gauges can be removed');
        this.#series.delete(`${name}{${labelText({server,kind})}}`);
      },
      add: (name, value = 1, extra) => update(name, value, extra),
      set: (name, value, extra) => update(name, value, extra),
      observe: (name, value, extra) => update(name, value, extra),
      action: outcome => {
        const source = ['adapter','local','protocol'].includes(outcome?.source) ? outcome.source : 'protocol';
        const r = outcome?.result;
        const status = definitions.actions_total[1].status.includes(r?.status) ? r.status : 'other';
        const code = definitions.actions_total[1].code.includes(r?.code) ? r.code : 'other';
        update('actions_total', 1, {source,status,code});
        if (code === 'rate_limited' || code === 'paced') update('rate_limit_hits_total', 1, {source});
      },
    });
    this.#scopes.set(scopeKey,scope);
    return scope;
  }
  #update(name, labels, value, initial = false) {
    const def = definitions[name];
    if (!def || !finite(value)) throw new TypeError('unknown metric or invalid value');
    const [type, enums] = def;
    if (Object.keys(labels).length !== Object.keys(enums).length + 2 || !this.#servers.has(labels.server) || !kinds.includes(labels.kind)
      || Object.entries(enums).some(([key, values]) => !values.includes(labels[key]))) throw new TypeError('unknown metric label');
    const key = `${name}{${labelText(labels)}}`;
    let s = this.#series.get(key);
    if (!s) {
      if (this.#series.size >= this.#maxSeries) { this.#failed = true; throw new Error('metric series capacity exceeded'); }
      s = {name, labels, type, value: 0, count: 0, sum: 0, buckets: buckets.map(() => 0)};
      this.#series.set(key, s);
    }
    if (initial) return;
    if (type === 'gauge') s.value = value;
    else if (type === 'counter') s.value += value;
    else { s.count++; s.sum += value; buckets.forEach((b,i) => { if (value <= b) s.buckets[i]++; }); }
  }
  text() {
    if (this.#failed) throw new Error('metrics observation failed; restart exporter');
    const lines = [];
    for (const [name, [type]] of Object.entries(definitions)) {
      const prefix = `craftmax_${name}`;
      lines.push(`# HELP ${prefix} ${name.replaceAll('_',' ')}. See ops/metrics/README.md for units and ownership.`, `# TYPE ${prefix} ${type}`);
      for (const s of this.#series.values()) if (s.name === name) {
        const emit = (suffix, labels, value) => lines.push(`${prefix}${suffix}{${labelText(labels)}} ${value}`);
        if (type !== 'histogram') emit('', s.labels, s.value);
        else {
          buckets.forEach((b,i) => emit('_bucket', {...s.labels, le: b}, s.buckets[i]));
          emit('_bucket', {...s.labels, le: '+Inf'}, s.count);
          emit('_sum', s.labels, s.sum); emit('_count', s.labels, s.count);
        }
      }
    }
    return lines.join('\n') + '\n';
  }
}

/** Loopback only. Remote scraping needs the deployment's authenticated proxy. */
export async function serveMetrics(metrics, {port = 0, refresh = () => {}} = {}) {
  const server = createServer((req,res) => {
    if (req.method !== 'GET' || req.url !== '/metrics') { res.writeHead(404).end(); return; }
    try { refresh(); const text = metrics.text(); res.writeHead(200, {'Content-Type':'text/plain; version=0.0.4; charset=utf-8','Cache-Control':'no-store'}).end(text); }
    catch { res.writeHead(503).end('metrics unavailable\n'); }
  });
  await new Promise((resolve,reject) => { server.once('error',reject); server.listen(port,'127.0.0.1',resolve); });
  return server;
}

/** Decorator, not monkey-patching: hosts must dispatch through this returned act.
 * No new callbacks are installed inside Connector's admission/write boundary.
 */
export function observeConnector(connector, scopes, {localScope, kindFor = () => 'unknown', now = () => performance.now(), epoch = () => Date.now(), maxBodies = 10000} = {}) {
  // scopes(serverId, kind) is host configuration, never payload-derived label text.
  if (typeof scopes !== 'function' || !localScope || !Number.isSafeInteger(maxBodies) || maxBodies < 1 || maxBodies > 10000) throw new TypeError('configured scopes/localScope and bounded body capacity required');
  const getScope = (server, body, kind = 'unknown') => {
    try { return scopes(server, body === undefined ? kind : kindFor(body)); }
    catch { localScope.unavailable(); return localScope; }
  };
  const heard = new Map(), connections = new Map();
  const resetHealth = scope => {
    for (const name of ['server_tps','server_mspt','server_health_at_seconds']) scope.unset(name);
  };
  const transportClosed = ({server}) => {
    const scope = getScope(server);
    measure(scope, () => resetHealth(scope));
  };
  const status = s => {
    const scope = getScope(s.server);
    measure(scope, () => { if (s.state === 'backoff') scope.add('reconnects_total'); });
    if (['backoff','refused','protocol-failure'].includes(s.state)) {
      for (const [body,p] of heard) if (p.server === s.server) heard.delete(body);
    }
  };
  const notification = ({server, message: m}) => {
    const scope = getScope(server,m.params.body);
    measure(scope, () => {
      if (m.method === 'server.health') {
        scope.set('server_tps', m.params.tps);
        scope.set('server_mspt', m.params.mspt);
        scope.set('server_health_at_seconds', m.params.at / 1000);
      }
      if (Number.isFinite(m.params.at)) scope.observe('event_lag_seconds', Math.max(0,(epoch()-m.params.at)/1000));
      if (m.method === 'mc.heard' || m.method === 'villager.clicked') {
        // Keep only the newest receipt; older replies have unknown latency. Owner
        // replies require explicit host correlation; villager say carries a token.
        const prior = heard.get(m.params.body);
        const click = m.method === 'villager.clicked' ? m.params.data.click : undefined;
        if (!prior || m.method === 'mc.heard' || prior.surface !== 'villager' || prior.click !== click) {
          if (!prior && heard.size >= maxBodies) { scope.unavailable(); return; }
          heard.set(m.params.body, {server, route:connector.routes.get(m.params.body), at: now(), receipt:m, click, surface: m.method === 'mc.heard' ? 'owner' : 'villager'});
        }
      }
      if (m.method === 'body.gone' || m.method === 'body.appeared') heard.delete(m.params.body);
    });
  };
  connector.on('status',status);
  connector.prependListener('transport-closed',transportClosed);
  connector.prependListener('notification',notification);
  return {
    refresh() {
      const health=connector.health(), present=new Set(health.map(s=>s.id));
      for (const [id,scope] of connections) if (!present.has(id)) {
        measure(scope, () => { scope.unset('connection_up'); resetHealth(scope); });
        connections.delete(id);
      }
      for (const s of health) {
        const scope = getScope(s.id);connections.set(s.id,scope);
        measure(scope, () => {
          scope.set('connection_up',s.ready ? 1 : 0);
          if (!s.ready) resetHealth(scope);
        });
      }
      for (const [body,p] of heard) if (connector.routes.get(body) !== p.route) heard.delete(body);
    },
    async act(op, body, args, options, replyTo) {
      const route = connector.routes.get(body);
      const server = route?.server;
      const scope = server ? getScope(server,body) : localScope;
      let start; measure(scope, () => { start=now(); if(!finite(start))throw new TypeError('invalid observer clock'); });
      const pending = heard.get(body);
      const result = await connector.act(op,body,args,options);
      measure(scope, () => {
        scope.action(result);
        // Read only Connector-owned admitted metadata AFTER completion. Never
        // inspect caller args/getters/toJSON before its guarded JSON snapshot.
        const admitted = connector.actionObservation?.(result);
        const matchingReply = pending && (op === 'mc.reply' ? pending.surface === 'owner' && replyTo === pending.receipt
          : op === 'villager.say' && pending.surface === 'villager' && admitted?.op === op && admitted.body === body && pending.click === admitted.click);
        if (result.source === 'adapter' && result.result?.status === 'done') {
          if (op === 'mc.stop') scope.observe('stop_ack_latency_seconds', Math.max(0,(now()-start)/1000));
          if (matchingReply && heard.get(body) === pending
            && pending.route === route && connector.routes.get(body) === route) {
            scope.observe('reply_latency_seconds', Math.max(0,(now()-pending.at)/1000), {surface: pending.surface});
            if (heard.get(body) === pending) heard.delete(body);
          }
        }
      });
      return result;
    },
    close() {
      connector.off('status',status);
      connector.off('transport-closed',transportClosed);
      connector.off('notification',notification);
      heard.clear();
    },
  };
}

export function observeStep(step, scope, {maxBodies = 10000} = {}) {
  if (!Number.isSafeInteger(maxBodies) || maxBodies < 1 || maxBodies > 10000) throw new TypeError('bounded body capacity required');
  // One first-terminal disposition per current body/job, not a growing job log.
  // Host-private IDs never become labels; JSON-round-tripped memory is supported.
  const dispositions = new Map();
  return (event,memory) => {
    const out = step(event,memory);
    const before = memory.job, after = out.memory.job;
    const terminal = m => m.job && ['done','needs-help','stopped','cancelled','failed','unsupported'].includes(m.job.status)
      && !(m.job.status === 'stopped' && (m.model || m.stop || m.resumeEligible || m.recovery));
    measure(scope, () => {
    const prior = dispositions.get(memory.body) ?? (terminal(memory) ? {id:before.id,outcome:before.status} : undefined);
    const oldCounted = prior?.id === before?.id && prior !== undefined;
    let counted = oldCounted && after?.id === before?.id ? prior : undefined;
    // A confirmed replacement may remove the stopped job and complete its
    // successor in one reducer transition. Account the old terminal separately.
    if (before && before.id !== after?.id && !oldCounted) {
      scope.add('jobs_total',1,{outcome:before.status === 'stopped' && !memory.resumeEligible && !memory.recovery ? 'stopped' : 'cancelled'});
    }
    if (memory.replacement?.id && memory.replacement.id !== out.memory.replacement?.id && memory.replacement.id !== after?.id) {
      scope.add('jobs_total',1,{outcome:'cancelled'});
    }
    if (terminal(out.memory) && !counted) {
      scope.add('jobs_total',1,{outcome:after.status}); counted={id:after.id,outcome:after.status};
    }
    if (!counted || (event.kind === 'body.gone' && event.body === memory.body)) dispositions.delete(memory.body);
    else {
      if (!dispositions.has(memory.body) && dispositions.size >= maxBodies) throw new Error('job observation capacity exceeded');
      dispositions.set(memory.body,counted);
    }
    for (const a of out.actions) if (a.kind === 'llm.complete' && ['move-block-replan','haul-needs-help'].includes(a.payload?.purpose)) scope.add('escalations_total');
    });
    return out;
  };
}

export function observeModel(port, scope, {now = () => performance.now()} = {}) {
  return { async dispatch(action) {
    let start; measure(scope, () => { start=now(); if(!finite(start))throw new TypeError('invalid observer clock'); });
    let outcome = 'error';
    try { const result = await port.dispatch(action); outcome = result.payload?.error ? 'error' : 'ok'; return result; }
    finally { measure(scope, () => { scope.add('model_requests_total',1,{outcome}); scope.observe('model_latency_seconds',Math.max(0,(now()-start)/1000)); }); }
  }};
}
