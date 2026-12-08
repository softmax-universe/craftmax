// Opt-in storage executor for an owner's collective. No host I/O or model text.
import {copy, keys, positive, itemId, point, coordinateKey, total, same, inventory,
  observe, reserve, route, reconcile} from './storage-accounting.js';
const token = s => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9_:-]{0,63}$/.test(s);
const inside = (p, c) => ['x', 'y', 'z'].every(k => p[k] >= c.min[k] && p[k] <= c.max[k]);
const ops = ['mc.stop', 'mc.query', 'mc.goto', 'mc.view_container', 'mc.take', 'mc.store'];
const codes = {'mc.stop':'stopped', 'mc.query':'queried', 'mc.goto':'arrived',
  'mc.view_container':'container_viewed', 'mc.take':'taken', 'mc.store':'stored'};
function arrived(p, g) {
  if (!point(p)) return false;
  const d = ['x', 'y', 'z'].reduce((n, k) => n + Math.max(p[k] - g[k], g[k] - (p[k] + 1), 0) ** 2, 0);
  return d < 1 || d === 1 && ['x', 'y', 'z'].every(k => g[k] < p[k] + 1);
}
export function initialStorageMemory({owner, session, claimRevision, custodyRevision, claim, members, sources, destinations, stackLimits, delegation}) {
  if (![owner, session, claimRevision, custodyRevision].every(token) || !keys(claim, ['min', 'max'])
    || !point(claim.min) || !point(claim.max) || !['x','y','z'].every(k => claim.min[k] <= claim.max[k])
    || !Array.isArray(members) || !members.length || members.length > 8 || new Set(members.map(h => h.body)).size !== members.length
    || !members.every(h => keys(h, ['body', 'owner', 'inventoryStacks', 'ops']) && token(h.body) && h.owner === owner
      && positive(h.inventoryStacks) && h.inventoryStacks <= 9 && Array.isArray(h.ops) && ops.every(op => h.ops.includes(op)))
    || ![sources, destinations].every(cs => Array.isArray(cs) && cs.length > 0 && cs.length <= 16
      && cs.every(c => keys(c, ['pos', 'slots']) && point(c.pos) && inside(c.pos, claim)
        && inside({...c.pos, y:c.pos.y + 1}, claim) && [27,54].includes(c.slots)))
    || new Set([...sources, ...destinations].map(c => coordinateKey(c.pos))).size !== sources.length + destinations.length
    || !stackLimits || Array.isArray(stackLimits) || typeof stackLimits !== 'object' || !Object.keys(stackLimits).length
    || Object.keys(stackLimits).length > 128 || !Object.entries(stackLimits).every(([i,n]) => itemId(i) && [1,16,64].includes(n))) throw TypeError('trusted owner storage context required');
  return {version:1, owner, session, sessions:[session], claimRevision, custodyRevision, claim:copy(claim), members:copy(members),
    sources:copy(sources), destinations:copy(destinations), stackLimits:copy(stackLimits), index:{}, reservations:{}, jobs:[],
    ...(delegation ? {delegation:copy(delegation)} : {}),
    active:null, sequence:0, status:'idle', connected:true, pending:null, scan:null, stops:[]};
}
export function storageDispatchable(action, m) {
  if (!action || !m.connected) return false;
  if (m.stops.some(s => same(s, action))) return true;
  return ['refreshing','running'].includes(m.status) && same(m.pending, action);
}
export function storageStep(event, memory) {
  const m = copy(memory), actions = [];
  const active = () => m.jobs.find(j => j.id === m.active);
  const authorized = player => player === m.owner || typeof player === 'string' && m.delegation?.enabled === true
    && typeof m.delegation.epoch === 'string' && m.delegation.epoch.length > 0
    && (m.delegation.dataClass === 'adult' || m.delegation.allowMinors === true)
    && m.delegation.delegates?.includes(player);
  const emit = (kind, body, payload) => {
    const j=active();
    const a = {kind, body, correlation_id:`storage:${m.session.length}:${m.session}:${++m.sequence}`, payload:copy(payload),
      ...(kind!=='mc.stop' && j?.player && j.player!==m.owner ? {delegation:{player:j.player,epoch:j.epoch}} : {})};
    actions.push(a); return a;
  };
  const send = (kind, body, payload, phase) => { m.phase = phase; m.pending = emit(kind, body, payload); };
  const release = j => { delete m.reservations[j.id]; };
  const halt = reason => {
    m.reason = reason; m.status = 'halted'; m.pending = null; m.scan = null;
    for (const j of m.jobs) { if (['queued','running'].includes(j.status)) { j.status = 'parked'; release(j); } }
    if (m.connected && !m.stops.length) for (const h of m.members) m.stops.push(emit('mc.stop', h.body, {}));
  };
  const approach = (body, pos, phase) => send('mc.goto', body, {...pos, y:pos.y + 1, r:1}, phase);
  const scanNext = () => {
    const c = [...m.sources, ...m.destinations][m.scan.cursor];
    if (c) approach(m.scan.body, c.pos, 'scan-approach');
    else {
      m.scan = null;
      const j = active();
      if (!j) { m.status = 'ready'; return; }
      if (!j.baseline) {
        if (j.cargo.length) { halt('preexisting-cargo'); return; }
        j.baseline = copy(m.index); j.observed = copy(m.index);
      }
      const ledger = reconcile(m, j, j.cargo);
      if (!ledger) { halt('unaccounted-items'); return; }
      // Material-only observations cannot prove component compatibility. A refused
      // destination is excluded only after fresh holdings prove zero movement.
      if (j.mutation?.refused) j.blockedStores.push({item:j.mutation.item, pos:copy(j.mutation.pos)});
      j.ledger = ledger; j.observed = copy(m.index); j.mutation = null;
      m.reservations[j.id] = ledger.map(l => ({item:l.item, count:l.intendedCount - l.confirmedTaken}));
      for (const item of Object.keys(m.stackLimits)) {
        const stock = m.sources.reduce((n, c) => n + total(m.index[coordinateKey(c.pos)].items, item), 0);
        const promised = Object.values(m.reservations).flat().filter(s => s.item === item).reduce((n, s) => n + s.count, 0);
        if (stock < promised) { halt('reserved-source-shortfall'); return; }
      }
      next();
    }
  };
  const scan = body => { m.scan = {body, cursor:0}; scanNext(); };
  const next = () => {
    const j = active();
    if (j.ledger.every(l => l.confirmedStored === l.intendedCount)) {
      j.status = 'done'; release(j); m.active = null; m.status = 'ready'; return;
    }
    const held = j.cargo[0];
    const row = j.ledger.find(l => l.confirmedTaken < l.intendedCount);
    const kind = held ? 'mc.store' : 'mc.take', item = held?.item ?? row.item;
    const count = held ? total(j.cargo, item) : row.intendedCount - row.confirmedTaken;
    const target = route(m, kind, item, count, j.blockedStores);
    if (!target) { halt(kind === 'mc.take' ? 'source-shortfall' : 'capacity-exhausted'); return; }
    // Persist the intended mutation BEFORE emitting even its navigation action.
    j.mutation = {kind, item, count:target.count, pos:target.pos, actual:null};
    approach(j.body, target.pos, 'transfer-approach');
  };
  const start = j => {
    m.active = j.id; j.status = 'running'; m.status = 'running';
    send('mc.query', j.body, {what:'inventory'}, 'inventory');
  };
  if (!event || event.owner !== m.owner || event.session !== m.session) return {actions, memory:m};
  if (event.kind === 'storage.authority') {
    // Authenticated host snapshot only, never a storage/model instruction.
    m.delegation = copy(event.payload);
    for (const j of m.jobs) if ((!authorized(j.player ?? m.owner) || j.player && j.player!==m.owner && j.epoch!==m.delegation?.epoch) && ['queued','suspended','running'].includes(j.status)) {
      j.status='parked'; j.reason='authority-revoked'; release(j);
      if (m.active === j.id) {
        j.uncertainAction=copy(m.pending); j.receipts ??= []; j.reconciliation='required'; j.stopConfirmedSession=null;
        m.pending=null; m.scan=null; m.status='parked';
        if(m.connected && !m.stops.length) m.stops.push(emit('mc.stop',j.body,{}));
      }
    }
    return {actions,memory:m};
  }
  // A parked act's late receipt/state is evidence, never permission to advance.
  for (const j of m.jobs.filter(j=>j.status==='parked' && j.uncertainAction)) {
    if(event.kind==='mc.result' && event.correlation_id===j.uncertainAction.correlation_id && event.body===j.body
      && !(j.receipts ?? []).some(r=>r.correlation_id===event.correlation_id)) (j.receipts ??= []).push(copy(event));
    if(event.kind==='mc.state' && event.body===j.body) {j.freshState=copy(event.payload); j.reconciliation='observed-needs-review';}
  }
  if (event.kind === 'storage.reconcile') {
    // Host-only observations collected AFTER the revocation stop acknowledgement.
    // Never accept receipt totals as inventory, and never resume the parked job.
    const p=event.payload, j=m.jobs.find(j=>j.id===p?.id && j.status==='parked');
    const h=m.members.find(h=>h.body===j?.body), containers=[...m.sources,...m.destinations];
    if (m.connected && !m.stops.length && j?.stopConfirmedSession===m.session
      && j?.baseline && inventory(p.inventory,h.inventoryStacks,m.stackLimits)
      && Array.isArray(p.containers) && p.containers.length===containers.length) {
      const index={};
      try {
        for(const c of containers) {
          const matches=p.containers.filter(v=>same(v.pos,c.pos));
          if(matches.length!==1) throw TypeError('missing fresh container');
          observe(index,c,matches[0].items,m.stackLimits);
        }
        const ledger=reconcile({...m,index},j,p.inventory);
        if(ledger) {
          j.reconciled={ledger,inventory:copy(p.inventory),containers:copy(index)};
          j.reconciliation='reconciled';
        } else j.reconciliation='uncertain';
      } catch { j.reconciliation='uncertain'; }
    }
    return {actions,memory:m};
  }
  if (event.kind === 'storage.reconnect') {
    const p = event.payload;
    if (m.status !== 'disconnected' || !keys(p, ['session','claimRevision','custodyRevision']) || !token(p.session)
      || m.sessions.includes(p.session) || m.sessions.length >= 128) return {actions, memory:m};
    m.session = p.session; m.sessions.push(p.session); m.connected = true;
    if (p.claimRevision !== m.claimRevision || p.custodyRevision !== m.custodyRevision) halt('changed-custody');
    else {
      m.status = 'recovering'; m.stops = [];
      // A fresh connection's stop acknowledgement fences every old physical task.
      for (const h of m.members) m.stops.push(emit('mc.stop', h.body, {}));
    }
    return {actions, memory:m};
  }
  if (['owner.offline','owner.context','safety.kill','body.gone'].includes(event.kind)) {
    halt(event.kind); return {actions, memory:m};
  }
  if (event.kind === 'transport.disconnected') {
    // Retire dispatch authority even when revocation already made work terminal.
    m.connected = false; m.pending = null; m.scan = null; m.stops = [];
    for (const j of m.jobs.filter(j=>j.status==='parked' && Object.hasOwn(j,'stopConfirmedSession'))) {
      j.stopConfirmedSession=null; j.reconciliation='required';
    }
    if (['idle','ready','running','refreshing','recovering','parked'].includes(m.status)) {
      m.status = 'disconnected';
    }
    return {actions, memory:m};
  }
  if (['storage.cancel','storage.park'].includes(event.kind)) {
    const j = m.jobs.find(j => j.id === event.payload?.id);
    if (j && ['queued','running'].includes(j.status)) {
      j.status = event.kind === 'storage.cancel' ? 'cancelled' : 'parked'; release(j);
      if (m.active === j.id) halt(j.status);
    }
    return {actions, memory:m};
  }
  if (event.kind === 'storage.refresh' && ['idle','ready'].includes(m.status) && !m.active) {
    m.status = 'refreshing'; scan(m.members[0].body);
  } else if (event.kind === 'storage.admit' && ['ready','running'].includes(m.status) && !m.scan && !active()?.mutation) {
    const p = event.payload;
    if (keys(p, ['id','body','supplies',...(Object.hasOwn(p ?? {},'player') ? ['player'] : [])])
      && authorized(p.player ?? m.owner) && token(p.id) && m.members.some(h => h.body === p.body)
      && m.jobs.length < 128 && !m.jobs.some(j => j.id === p.id) && reserve(m, p.id, p.supplies)) {
      m.jobs.push({id:p.id, body:p.body, ...(p.player ? {player:p.player,epoch:m.delegation?.epoch ?? null} : {}), supplies:copy(p.supplies), status:'queued', baseline:null, observed:null,
        ledger:p.supplies.map(s => ({item:s.item, intendedCount:s.count, confirmedTaken:0, confirmedStored:0})), cargo:[], blockedStores:[], mutation:null});
    }
  } else if (event.kind === 'storage.run' && m.status === 'ready' && !m.active && !m.pending) {
    const queued=m.jobs.filter(j=>j.status==='queued' && authorized(j.player ?? m.owner));
    const j=queued.find(j=>(j.player ?? m.owner)===m.owner) ?? queued[0]; if(j) start(j);
  } else if (event.kind === 'mc.result') {
    const stop = m.stops.find(a => a.body === event.body && a.correlation_id === event.correlation_id);
    if (stop) {
      if (event.payload?.status !== 'done' || event.payload.code !== 'stopped') { halt('stop-failed'); return {actions, memory:m}; }
      m.stops = m.stops.filter(a => a !== stop);
      for (const j of m.jobs.filter(j=>j.status==='parked' && j.body===stop.body && Object.hasOwn(j,'stopConfirmedSession'))) j.stopConfirmedSession=m.session;
      if (!m.stops.length && m.status === 'recovering') {
        const j = active();
        if (j?.status === 'parked') m.status = 'parked';
        else if (j) start(j); else { m.status = 'refreshing'; scan(m.members[0].body); }
      }
      return {actions, memory:m};
    }
    const a = m.pending, r = event.payload;
    if (!a || a.body !== event.body || a.correlation_id !== event.correlation_id || !['running','refreshing'].includes(m.status)) return {actions, memory:m};
    m.pending = null;
    if (['disconnected','timed_out'].includes(r?.code)) {
      // Timed-out requests are uncertain; never blindly resend, even with new IDs.
      m.status = 'disconnected'; m.connected = false; m.scan = null; m.stops = []; return {actions, memory:m};
    }
    if (a.kind === 'mc.store' && r?.status === 'rejected' && r.code === 'container_full') {
      const j = active(); j.mutation.refused = true; j.mutation.actual = 0;
      send('mc.query', j.body, {what:'inventory'}, 'inventory');
      return {actions, memory:m};
    }
    if (r?.status !== 'done' || r.code !== codes[a.kind]) { halt('failed-receipt'); return {actions, memory:m}; }
    const e = r.evidence, j = active();
    if (a.kind === 'mc.goto') {
      if (!arrived(e?.pos, a.payload)) halt('invalid-arrival');
      else if (m.phase === 'scan-approach') send('mc.view_container', a.body, [...m.sources,...m.destinations][m.scan.cursor].pos, 'scan-view');
      else { const t = j.mutation; send(t.kind, j.body, {...t.pos, item:t.item, count:t.count}, 'transfer'); }
    } else if (a.kind === 'mc.view_container') {
      try { observe(m.index, [...m.sources,...m.destinations][m.scan.cursor], e?.items, m.stackLimits); }
      catch { halt('invalid-container'); return {actions, memory:m}; }
      m.scan.cursor++; scanNext();
    } else if (a.kind === 'mc.query') {
      const h = m.members.find(h => h.body === a.body);
      if (e?.what !== 'inventory' || !inventory(e.inventory, h.inventoryStacks, m.stackLimits)) halt('invalid-inventory');
      else { j.cargo = copy(e.inventory); scan(j.body); }
    } else {
      const t = j.mutation;
      if (!positive(e?.count) || e.count > t.count || e.item !== t.item) halt('invalid-transfer');
      else { t.actual = e.count; send('mc.query', j.body, {what:'inventory'}, 'inventory'); }
    }
  }
  return {actions:actions.filter(a => storageDispatchable(a, m)), memory:m};
}
