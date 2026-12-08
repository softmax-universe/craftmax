// Pure, trusted-job reducer. Wire validation and all effects belong to the host.
import { remainingStep, remainingKinds, ownsRemaining } from './remaining-resume.js';
const copy = v => JSON.parse(JSON.stringify(v));
const object = v => v && typeof v === 'object' && !Array.isArray(v);
const exact = (v, keys) => object(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const position = p => exact(p, ['x', 'y', 'z']) && Number.isInteger(p.x) && Math.abs(p.x) <= 30000000
  && Number.isInteger(p.z) && Math.abs(p.z) <= 30000000 && Number.isInteger(p.y) && p.y >= -2048 && p.y <= 2047;
const resource = s => typeof s === 'string' && s.length <= 128 && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
const box = b => exact(b, ['min', 'max']) && position(b.min) && position(b.max)
  && ['x', 'y', 'z'].every(k => b.min[k] <= b.max[k]);
const inside = (p, boxes) => boxes.some(b => ['x', 'y', 'z'].every(k => p[k] >= b.min[k] && p[k] <= b.max[k]));
const at = p => `${p.x},${p.y},${p.z}`;
const distance2 = (a, b) => ['x', 'y', 'z'].reduce((n, k) => n + (a[k] - b[k]) ** 2, 0);
const heldCount = (inventory, item) => Array.isArray(inventory) && inventory.length <= 1
  && inventory.every(h => exact(h, ['item', 'count']) && h.item === item && Number.isInteger(h.count) && h.count >= 1 && h.count <= 64)
  ? inventory.reduce((n, h) => n + h.count, 0) : null;

/** config is host-owned authorization, NOT model output or raw chat. */
export function initialSmallJobsMemory(body, config) {
  if (typeof body !== 'string' || !/^h_[0-9A-Za-z_-]+$/.test(body) || body.length > 72
    || !object(config) || !/^p_[0-9A-Za-z_-]+$/.test(config.owner) || config.owner.length > 72
    || !Array.isArray(config.ops) || !config.ops.every(s => typeof s === 'string')
    || !Number.isInteger(config.deadline_s_max) || config.deadline_s_max < 1 || config.deadline_s_max > 60
    || !Array.isArray(config.claim) || config.claim.length > 64 || !config.claim.every(box)) throw new TypeError('invalid small-jobs host configuration');
  return { version: 1, body, config: copy(config), sequence: 0, available: true, online: null,
    job: null, pending: null, stop: null, replacement: null, seenJobs: [], banned: [], history: [], idle: true };
}

function validJob(j) {
  if (!exact(j, ['id', 'kind', 'params']) || typeof j.id !== 'string' || !j.id || j.id.length > 128) return false;
  if (['follow', 'come', 'wait'].includes(j.kind)) return exact(j.params, []);
  return ['collect', 'give'].includes(j.kind) && exact(j.params, [j.kind === 'collect' ? 'block' : 'item', 'count'])
    && resource(j.params.block ?? j.params.item) && Number.isInteger(j.params.count) && j.params.count >= 1 && j.params.count <= 64;
}

/** Same host event/action envelope as core/index.js. No ambient time or I/O. */
export function smallJobsStep(event, memory) {
  if (ownsRemaining(memory) || event.kind === 'resume.context'
    || memory.remainingObserved && remainingKinds.includes(memory.job?.kind) && event.kind !== 'job.start'
    || event.kind === 'job.start' && (memory.remainingContext || memory.remainingObserved)) return remainingStep(event,memory);
  const m = copy(memory), actions = [];
  if (event.body !== m.body || !m.available) return { actions, memory: m };
  const emit = (kind, payload, phase, deadline = m.config.deadline_s_max) => {
    if (!m.config.ops.includes(kind)) return false;
    const action = { kind, body: m.body, correlation_id: `${m.body}:small:${++m.sequence}`, payload: copy(payload), deadline_s: deadline };
    actions.push(action);
    m.history.push(copy(action));
    if (phase) m.pending = { action: copy(action), phase };
    return true;
  };
  const say = text => { if (m.online !== false) emit('mc.reply', { text }); };
  const stop = () => {
    if (m.stop) return;
    if (!emit('mc.stop', {})) { m.available = false; return; }
    m.stop = actions[actions.length - 1].correlation_id;
  };
  const fail = text => {
    if (m.job) m.job.status = 'needs-help';
    m.idle = false;
    if (m.pending) {
      const a = m.pending.action;
      m.banned.push({ kind: a.kind, payload: copy(a.payload) });
      stop();
    }
    say(text);
  };
  const send = (kind, payload, phase, deadline) => {
    if (m.banned.some(a => a.kind === kind && JSON.stringify(a.payload) === JSON.stringify(payload))) {
      fail('That action failed before. Please help me choose a safe job.'); return;
    }
    if (!emit(kind, payload, phase, deadline)) fail('This helper cannot do that job with its reported actions.');
  };
  const follow = () => {
    if (m.idle && !m.config.ops.includes('mc.follow')) { m.idle = false; return; }
    const seconds = Math.min(4, m.config.deadline_s_max);
    send('mc.follow', { player: m.config.owner, dist: 3, seconds }, 'follow', seconds);
  };
  const finishCollect = () => send('mc.goto', { player: m.config.owner, r: 2 }, 'return');
  const find = () => {
    if (m.job.collected >= m.job.params.count || m.job.baseline + m.job.collected >= 64) finishCollect();
    else send('mc.query', { what: 'nearest_blocks' }, 'scan');
  };
  const begin = j => {
    m.job = { ...copy(j), status: 'running' };
    m.idle = false;
    if (j.kind === 'wait') { m.job.status = 'done'; say('I will wait here.'); }
    else if (m.online !== true) { m.job.status = 'stopped'; }
    else if (j.kind === 'follow') follow();
    else if (j.kind === 'come') send('mc.goto', { player: m.config.owner, r: 2 }, 'come');
    else if (j.kind === 'give') {
      if (!m.config.ops.includes('mc.give') || m.config.ownerDelivery !== true) {
        m.job.status = 'unsupported';
      } else send('mc.goto', { player: m.config.owner, r: 2 }, 'give-return');
    } else {
      m.job.collected = 0; m.job.visited = [];
      if (!m.config.claim.length) fail('I need trusted claim bounds before collecting.');
      else send('mc.query', { what: 'inventory' }, 'baseline');
    }
  };

  if (event.kind === 'body.gone') {
    m.available = false; m.pending = null; m.stop = null; m.replacement = null; m.idle = false;
    if (m.job) m.job.status = 'stopped';
  } else if (event.kind === 'mc.state') {
    m.observation = copy(event.payload);
    m.online = event.payload?.owner?.online === true;
    if (!m.online) {
      m.idle = false; m.replacement = null;
      if (m.job?.status === 'running') m.job.status = 'stopped';
      if (m.pending) stop();
    } else if (m.idle && !m.pending && !m.stop) follow();
  } else if (event.kind === 'job.start') {
    const j = event.payload;
    if (!validJob(j) || m.seenJobs.includes(j.id)) return { actions, memory: m };
    m.seenJobs.push(j.id); m.idle = false;
    // New intent can replace queued intent, but never release the physical barrier.
    if (m.stop) { m.replacement = copy(j); return { actions, memory: m }; }
    if (m.pending) {
      m.replacement = copy(j);
      if (m.job) m.job.status = 'stopped';
      stop();
    } else begin(j);
  } else if (event.kind === 'mc.stuck' && !m.stop && m.pending && event.correlation_id === m.pending.action.correlation_id) {
    fail('I am stuck. Please help me choose a clear route.');
  } else if (event.kind === 'mc.result' && m.stop && event.correlation_id === m.stop) {
    if (event.payload?.status === 'done' && event.payload.code === 'stopped') {
      m.stop = null; m.pending = null;
      const replacement = m.replacement; m.replacement = null;
      if (replacement) begin(replacement);
    } else {
      m.replacement = null;
      if (m.job) m.job.status = 'needs-help';
      // Retain barrier: a rejected stop is not proof that the old task stopped.
      if (!m.stopFailed) { say('I could not confirm stopping. Please stop the helper.'); m.stopFailed = true; }
    }
  } else if (event.kind === 'mc.result' && !m.stop && m.pending && event.correlation_id === m.pending.action.correlation_id) {
    const p = m.pending, r = event.payload, e = r?.evidence, job = m.job;
    const codes = { follow: 'deadline_reached', come: 'arrived', return: 'arrived', 'give-return': 'arrived', give: 'given', approach: 'arrived', dig: 'broken', baseline: 'queried', inventory: 'queried', scan: 'queried' };
    if (r?.status !== 'done' || r.code !== codes[p.phase] || !object(e)) {
      // A follow's wire deadline is also a normal renewal boundary, not a failure.
      if (p.phase === 'follow' && r?.status === 'timed_out' && r.code === 'deadline' && position(e?.pos)) {
        m.pending = null;
        if (m.online === true && (m.idle || job?.status === 'running')) follow();
      } else fail('The job did not finish safely. I stopped; please help me.');
      return { actions, memory: m };
    }
    if (['follow', 'come', 'return', 'give-return', 'approach'].includes(p.phase) && !position(e.pos)) {
      fail('I could not confirm where I arrived. Please help me.'); return { actions, memory: m };
    }
    // Keep the failed action until every prediction below has been checked.
    const complete = () => { m.pending = null; };
    if (p.phase === 'follow') {
      complete();
      if (m.online === true && (m.idle || job?.status === 'running')) follow();
    } else if (p.phase === 'come') {
      complete(); job.status = 'done'; say('I am here.'); m.idle = true; follow();
    } else if (p.phase === 'baseline' || p.phase === 'inventory') {
      const count = e.what === 'inventory' ? heldCount(e.inventory, job.params.block) : null;
      if (count === null || (p.phase === 'inventory' && count !== job.baseline + job.collected + 1)) {
        fail('The carried items do not match the collection. Please help me.');
      } else {
        complete();
        if (p.phase === 'baseline') job.baseline = count;
        else job.collected = count - job.baseline;
        find();
      }
    } else if (p.phase === 'scan') {
      if (e.what !== 'nearest_blocks' || !Array.isArray(e.blocks) || e.blocks.length > 4096
        || !e.blocks.every(b => object(b) && position(b.pos) && resource(b.block))) {
        fail('I could not read the visible blocks safely.');
      } else {
        complete();
        const origin = m.observation?.pos ?? { x: 0, y: 0, z: 0 };
        const candidates = e.blocks.filter(b => b.block === job.params.block && inside(b.pos, m.config.claim)
          && b.pos.y < 2047 && inside({...b.pos,y:b.pos.y+1},m.config.claim) && !job.visited.includes(at(b.pos)))
          .sort((a, b) => distance2(a.pos, origin) - distance2(b.pos, origin) || a.pos.x - b.pos.x || a.pos.y - b.pos.y || a.pos.z - b.pos.z);
        if (!candidates.length) finishCollect();
        else {
          job.target = copy(candidates[0].pos); job.visited.push(at(job.target));
          send('mc.goto', { ...job.target, y: job.target.y + 1, r: 1 }, 'approach');
        }
      }
    } else if (p.phase === 'approach') {
      if (distance2(e.pos, p.action.payload) > 3) fail('I did not reach the collection target.');
      else { complete(); send('mc.dig', { ...job.target, expectedBlock: job.params.block }, 'dig'); }
    } else if (p.phase === 'dig') {
      const changed = e.changed;
      if (!Array.isArray(changed) || changed.length !== 1 || !position(changed[0].pos)
        || at(changed[0].pos) !== at(job.target) || changed[0].from !== job.params.block || changed[0].to !== 'minecraft:air') {
        fail('I could not confirm the collected block. Please help me.');
      } else { complete(); send('mc.query', { what: 'inventory' }, 'inventory'); }
    } else if (p.phase === 'return' || p.phase === 'give-return') {
      complete();
      if (job.kind === 'collect' && m.config.ownerDelivery !== true) {
        job.status = 'done';
        say(`I collected ${job.collected} of ${job.params.count} ${job.params.block.replace(/^minecraft:/, '')}.`
          + (job.collected < job.params.count ? ' That is all I could collect from the visible blocks in your claim.' : ''));
        m.idle = true; follow();
      } else if (job.kind === 'collect' && job.collected === 0) {
        job.status = 'done';
        say(`I collected 0 of ${job.params.count} oak_log. That is all I could collect from the visible blocks in your claim.`);
      } else send('mc.give', {item: job.params.item ?? job.params.block, count: job.kind === 'collect' ? job.collected : job.params.count}, 'give');
    } else if (p.phase === 'give') {
      const requested = p.action.payload;
      if (e.item !== requested.item || !Number.isInteger(e.given) || e.given < 0 || e.given > requested.count) {
        fail('The job did not finish safely. I stopped; please help me.'); return {actions, memory:m};
      }
      complete(); job.given = e.given;
      if (e.given !== requested.count) {
        fail('The job did not finish safely. I stopped; please help me.'); return {actions, memory:m};
      }
      job.status = 'done';
      if (job.kind === 'give') return {actions, memory:m};
      say(`I collected ${job.collected} of ${job.params.count} ${job.params.block.replace(/^minecraft:/, '')}.`
        + (job.collected < job.params.count ? ' That is all I could collect from the visible blocks in your claim.' : ''));
      // Product delivery is terminal; only explicit follow admission enables
      // following. The legacy held-inventory path above retains idle follow.
    }
  }
  return { actions, memory: m };
}
