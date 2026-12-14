import { actWithApproach } from './native-approach.mjs';

const axes = ['x', 'y', 'z'];
const areaOps = new Set(['mc.fill_area', 'mc.clear_area']);
const done = receipt => ['adapter', 'coordinator'].includes(receipt?.source) && receipt.result?.status === 'done';
const stopped = () => ({ source: 'local', result: { status: 'cancelled', code: 'parcel_interrupted' } });

export function areaBox(op, args, maxVolume = op === 'mc.clear_area' ? 6144 : 96) {
  if (!areaOps.has(op) || !args || args.hollow === true) return;
  const box = { ...args };
  let volume = 1;
  for (const axis of axes) {
    const end = axis + '2', a = args[axis], b = args[end];
    const min = axis === 'y' ? -2048 : -30000000, max = axis === 'y' ? 2047 : 30000000;
    if (![a, b].every(n => Number.isInteger(n) && n >= min && n <= max)) return;
    box[axis] = Math.min(a, b);
    box[end] = Math.max(a, b);
    volume *= box[end] - box[axis] + 1;
  }
  if (volume <= maxVolume) return box;
}

// Without flight/path proof, delegate only parcels already within local reach.
export function canReachParcel(worker, boxes) {
  if (worker.bodyObservation?.moves === 'fly') return true;
  let pos;
  try { pos = JSON.parse(worker.observation).params.data.pos; } catch { return false; }
  if (!axes.every(axis => Number.isFinite(pos?.[axis]))) return false;
  return boxes.every(box => [box.x, box.x2].every(x => [box.y, box.y2].every(y =>
    [box.z, box.z2].every(z => Math.hypot(x + .5 - pos.x, y + .5 - pos.y, z + .5 - pos.z) <= 3))));
}

const intersects = (a, b) => ['x', 'z'].every(k => a[k] <= b[k + '2'] && b[k] <= a[k + '2']);

const pointOps = new Set(['mc.place', 'mc.dig']);

function effectBox(op, args) {
  // Collision bounds are independent of the conservative parcel-size budget.
  if (areaOps.has(op)) return areaBox(op, { ...args, hollow: false }, Infinity);
  if (!pointOps.has(op) && op !== 'mc.blueprint') return;
  const box = {};
  for (const axis of axes) {
    box[axis] = args[axis];
    box[axis + '2'] = args[axis] + (op === 'mc.blueprint' ? args.size[axis] - 1 : 0);
  }
  return box;
}

function divide(boxes, count) {
  const parts = [...boxes];
  while (parts.length < count) {
    const spans = parts.flatMap((box, i) => ['x', 'z'].map(axis => ({ i, axis, span: box[axis + '2'] - box[axis] })));
    const { i, axis, span } = spans.sort((a, b) => b.span - a.span)[0];
    if (!span) break;
    const box = parts[i], middle = box[axis] + Math.floor(span / 2);
    parts.splice(i, 1, { ...box, [axis + '2']: middle }, { ...box, [axis]: middle + 1 });
  }
  return parts;
}

function aggregate(rows) {
  const failure = rows.find(row => !done(row.receipt));
  const evidence = { parcels: rows.map(({ body, args, receipt }) => ({
    body, args, id: receipt.id, source: receipt.source, status: receipt.result?.status,
    code: receipt.result?.code, completed: receipt.result?.evidence?.completed,
  })) };
  for (const key of ['skipped', 'changed'])
    evidence[key] = rows.flatMap(row => row.receipt.result?.evidence?.[key] ?? []);
  evidence.skipped_summary = {};
  for (const row of rows) {
    const e = row.receipt.result?.evidence;
    for (const [code, count] of Object.entries(e?.skipped_summary ?? {}))
      evidence.skipped_summary[code] = (evidence.skipped_summary[code] ?? 0) + count;
    if (!e?.skipped_summary) for (const skip of e?.skipped ?? [])
      evidence.skipped_summary[skip.code] = (evidence.skipped_summary[skip.code] ?? 0) + 1;
  }
  evidence.completed = rows.reduce((sum, row) => sum + (row.receipt.result?.evidence?.completed ?? 0), 0);
  return { source: 'coordinator', result: { status: failure ? (failure.receipt.result?.status ?? 'timed_out') : 'done',
    code: failure ? 'parcel_incomplete' : 'parcels_done', evidence } };
}

export class NativeParcels {
  constructor({ workers, changed }) {
    Object.assign(this, { workers, changed });
    this.active = new Map();
    this.regions = new Map();
    this.leaders = new Map();
    this.assignments = new WeakMap();
  }
  hasWorkers(leader) {
    return [...areaOps].some(op => leader.advertisedOps?.includes(op) && this.workers(leader, op).length);
  }
  assigned(body) { return this.active.has(body); }
  goal(body) { return this.active.get(body)?.goal; }
  correlation(body) { return this.active.get(body)?.turn; }
  admitEffect(body, op, args) {
    const box = effectBox(op, args);
    if (!box) return {};
    for (const region of this.regions.values()) {
      if (intersects(region, box) && box.y <= region.y2 && region.y <= box.y2) return;
    }
    if (!this.assigned(body) || !areaOps.has(op)) return {};
    // Reserve at final admission so interruption or a lost receipt leaves the
    // region fenced even after the assignment and its leader have moved on.
    if (this.regions.has(body)) return;
    this.regions.set(body, box);
    return { release: () => {
      if (this.regions.get(body) === box) this.regions.delete(body);
    } };
  }
  recovered(body) { this.regions.delete(body); }
  interrupt(body) {
    for (const leader of this.leaders.values()) leader.members.delete(body) && leader.excluded.add(body);
    this.active.get(body)?.interrupt();
    this.leaders.get(body)?.retire();
  }

  run(leader, action, op, args, more, epoch) {
    if (!Array.isArray(more) || more.length > 7) throw Error('Invalid committed parcel group');
    const boxes = [args, ...more].map(args => areaBox(op, args));
    if (boxes.some((box, i) => !box || boxes.slice(0, i).some(other => intersects(box, other))))
      throw Error('Invalid committed parcel group');
    let mission = this.assignments.get(leader);
    if (mission?.turn !== action.correlation_id) {
      mission = { turn: action.correlation_id, members: new Set(), excluded: new Set() };
      this.assignments.set(leader, mission);
    }
    const goal = leader.activeGoal;
    const leaderCurrent = () => leader.current(epoch) && !leader.pausing && goal === leader.activeGoal;
    const mayDispatch = () => leaderCurrent() && !leader.needsRecovery;
    const eligible = () => this.workers(leader, op).filter(worker => !mission.excluded.has(worker.body) && canReachParcel(worker, boxes));
    const workers = [leader, ...eligible()];
    const parts = divide(boxes, workers.length);
    if (parts.length === 1) return;
    // Reserve the whole wave before any adapter hook or telemetry can reenter.
    const waves = async () => {
      const rows = [];
      for (let i = 0; i < parts.length; i += workers.length) {
        if (!mayDispatch()) {
          rows.push(...parts.slice(i).map(args => ({ args, receipt: stopped() })));
          break;
        }
        const wave = parts.slice(i, i + workers.length).map((box, j) => {
          const candidate = workers[j];
          const worker = j === 0 || eligible().includes(candidate) ? candidate : null;
          if (!worker) return Promise.resolve({ body: candidate.body, args: box, receipt: stopped() });
          mission.members.add(worker.body);
          return this.assign(worker, action, op, box, i + j, leaderCurrent, goal, worker !== leader)
            .then(row => { if (!done(row.receipt)) mission.excluded.add(worker.body); return row; });
        });
        rows.push(...await Promise.all(wave));
        if (rows.some(row => !done(row.receipt))) break;
      }
      return aggregate(rows);
    };
    let retire;
    const retired = new Promise((_, reject) => {
      retire = () => reject(Error('native product custody revoked'));
    });
    mission.retire = retire;
    this.leaders.set(leader.body, mission);
    return Promise.race([waves(), retired]).finally(() => {
      if (this.leaders.get(leader.body) === mission) this.leaders.delete(leader.body);
    });
  }

  assign(worker, action, op, args, index, leaderCurrent, goal, recover = false) {
    const { body, epoch, route } = worker;
    const id = action.id + '-' + index, turn = action.correlation_id;
    let interrupt;
    const interrupted = new Promise(resolve => { interrupt = () => resolve(stopped()); });
    const assignment = { interrupt, goal, turn };
    this.active.set(body, assignment);
    queueMicrotask(this.changed);
    const run = async () => {
      const current = () => worker.current(epoch) && !worker.pausing && this.active.get(body) === assignment;
      // An uncertain receipt fences its body. A sibling already reserved in this wave keeps its own lease.
      const admit = () => current() && !worker.needsRecovery && leaderCurrent();
      if (!admit() || !worker.advertisedOps?.includes(op)) return stopped();
      const start = performance.now();
      const detail = { id, op, args, body, message_id: turn };
      worker.observeAction('action.start', detail);
      worker.onAction('action.start', { ...detail, status: 'running', direction: '-> Minecraft' });
      worker.tel('actionStart', body, detail);
      const track = receipt => {
        if (current() && ((receipt.source !== 'adapter' && !worker.connector.definitelyNotSent?.(receipt)) ||
          receipt.result?.status === 'timed_out')) worker.needsRecovery = true;
        return receipt;
      };
      const unknown = () => track({ source: 'local', result: { status: 'timed_out', code: 'parcel_receipt_unknown' } });
      let receipt;
      try {
        worker.lease ??= worker.bodyBinding.acquire('slow');
        const binding = worker.bodyBinding, lease = worker.lease;
        const act = async (op, args, deadline_s) => {
          if (!admit()) return stopped();
          try { return track(await binding.act(lease, op, args, { deadline_s, admit })); }
          catch (error) { return error.steeringNotDispatched ? stopped() : unknown(); }
        };
        receipt = await actWithApproach({ act, op, args, deadline_s: 10,
          playProfile: worker.playProfile, shouldContinue: admit,
          onChunk: async (args, receipt) => {
            worker.observeBuild({ op, args, receipt, turn });
            if (receipt.source === 'adapter') await worker.rememberReceipt(op, args, receipt, current());
          } });
      } catch {
        receipt = unknown();
      }
      worker.timeline?.active.delete(id);
      worker.tel('actionResult', body, { id, op, receipt, ms: performance.now() - start });
      if (!worker.deckOpen() || worker.closed || worker.connector.routes.get(body) !== route) return stopped();
      worker.observeAction('action.result', { ...detail, receipt });
      worker.observeBuild({ op, args, receipt, turn });
      worker.onAction('action.result', { ...detail, receipt, direction: '<- Minecraft' });
      if (receipt.source === 'adapter') await worker.rememberReceipt(op, args, receipt, current());
      // Reconcile immediately, independently of slower siblings. Never release
      // an uncertain region without this body's confirmed Stop.
      if (recover && !done(receipt) && current() && leaderCurrent()) {
        try { await worker.pause(); } catch { /* retain region/recovery fence */ }
      }
      return receipt;
    };
    const pending = Promise.resolve().then(run);
    return Promise.race([pending, interrupted]).then(receipt => ({ body, args, receipt }))
      .finally(() => {
        worker.timeline?.active.delete(id);
        if (this.active.get(body) === assignment) this.active.delete(body);
        this.changed();
      });
  }
}
