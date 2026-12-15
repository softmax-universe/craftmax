// Portable synchronous reducer. All clock/entropy and I/O belong to its host.
import { buildStep } from './build.js';
import { discoveryStep } from './discovery.js';
export { discoveryStep, walkedReturnPath, returnSupportProtected } from './discovery.js';
import {basementStep} from './basement.js';
export {basementStep, initialBasementMemory, basementPlan} from './basement.js';
import { remainingStep, remainingKinds, ownsRemaining } from './remaining-resume.js';
import { observedHaulStep } from './haul-resume.js';
export { initialGuardMemory, guardStep } from './guard.js';
export { initialTeamMemory, teamStep } from './team.js';
export { expandBuild } from './build-shapes.js';
export {surveyFootprint,planRoad,prepareSurveyBuild} from './build-survey.js';
import { haulStep } from './haul.js';
import { walkingHaulStep } from './walk-haul.js';
export { walkingHaulStep } from './walk-haul.js';
import { mineStep } from './mine.js';
export { mineStep } from './mine.js';
export { initialForestryMemory, forestryStep, forestryTree } from './forestry.js';
export { initialHaulMemory, haulStep } from './haul.js';
const copy = value => JSON.parse(JSON.stringify(value));
const same = (a, b) => canonical(a) === canonical(b);
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
const keys = (v, required, optional = []) => v && typeof v === 'object' && !Array.isArray(v)
  && required.every(k => Object.hasOwn(v, k)) && Object.keys(v).every(k => [...required, ...optional].includes(k));
const pos = v => keys(v, ['x', 'y', 'z']) && Object.values(v).every(Number.isSafeInteger);
const block = v => typeof v === 'string' && /^[a-z0-9_]+:[a-z0-9_]+$/.test(v);
const faces = ['top', 'bottom', 'north', 'south', 'east', 'west', 'side'];
const coordinates = p => ({ x: p.x, y: p.y, z: p.z });
const actionKey = a => canonical({ kind: a.kind, payload: a.payload });

// Only numeric facts and closed enums are needed for a remaining route. Never
// serialize raw state, task evidence, names, messages or custom item components.
const observedPoint = p => p && ['x','y','z'].every(k => Number.isFinite(p[k])) ? coordinates(p) : null;
function modelObservation(o) {
  if (!o) return null;
  return {pos:observedPoint(o.pos),inventory:Array.isArray(o.inventory) ? o.inventory.slice(0,64)
    .filter(i=>block(i?.item) && Number.isSafeInteger(i.count) && i.count>0)
    .map(i=>({item:i.item,count:i.count})) : []};
}
function modelFailure(f) {
  const r = f.reason;
  const code = ['blocked','stuck','not_in_claim','out_of_reach','target_changed','inventory_full','no_item','interrupted','killed','unsupported','timeout'].includes(r?.code) ? r.code : 'unknown';
  return {action:{kind:f.action.kind,payload:f.action.payload},expected:f.expected,
    reason:{status:['done','failed','rejected'].includes(r?.status) ? r.status : 'failed',code}};
}

export function initialMemory(body) {
  if (typeof body !== 'string' || !body) throw new TypeError('body must be nonempty');
  return { version: 1, body, sequence: 0, job: null, inFlight: null, stop: null, model: null,
    banned: [], seenJobs: [], history: [], available: true };
}

function planSchema() {
  const xyz = { x: { type: 'integer' }, y: { type: 'integer' }, z: { type: 'integer' } };
  const variant = (kind, properties, required) => ({ type: 'object', additionalProperties: false,
    required: ['kind', 'payload'], properties: { kind: { const: kind }, payload: {
      type: 'object', additionalProperties: false, required, properties } } });
  return { type: 'object', additionalProperties: false, required: ['plan'], properties: { plan: {
    type: 'array', maxItems: 16, items: { oneOf: [
      variant('mc.goto', { ...xyz, r: { const: 1 } }, ['x', 'y', 'z', 'r']),
      variant('mc.dig', { ...xyz, expectedBlock: { type: 'string' } }, ['x', 'y', 'z', 'expectedBlock']),
      variant('mc.place', { ...xyz, block: { type: 'string' }, face: { enum: faces } }, ['x', 'y', 'z', 'block']),
    ] } } } };
}

function prediction(a) {
  const p = a.payload;
  if (a.kind === 'mc.goto') return { status: 'done', code: 'arrived', goal: coordinates(p), r: p.r };
  if (a.kind === 'mc.dig') return { status: 'done', code: 'broken', changed: [{ pos: coordinates(p), from: p.expectedBlock, to: 'minecraft:air' }] };
  if (a.kind === 'mc.place') return { status: 'done', code: 'placed', changed: [{ pos: coordinates(p), from: 'minecraft:air', to: p.block }] };
  if (a.kind === 'mc.stop') return { status: 'done', code: 'stopped' };
  if (a.kind === 'mc.reply') return { status: 'done', code: 'shown' };
  return { kind: 'llm.reply', schema: copy(p.schema) };
}

function fits(expected, result) {
  if (result?.status !== expected.status || result?.code !== expected.code) return false;
  if (expected.goal) {
    const p = result.evidence?.pos;
    if (!pos(p)) return false;
    const g = expected.goal;
    // Wire positions are floored block cells, not exact entity coordinates.
    // A cell adjoining the arrival sphere is compatible with `arrived`; comparing
    // its lower corner can incorrectly reject a legitimate diagonal arrival.
    const distance = ['x','y','z'].map(k=>Math.max(p[k]-g[k],g[k]-(p[k]+1),0));
    const squared = distance.reduce((sum,d)=>sum+d*d,0), radiusSquared=expected.r ** 2;
    // Cells are half-open. At exact tangency the nearest point must be attained:
    // touching only an excluded upper face is not an intersection.
    return squared < radiusSquared || (squared === radiusSquared
      && ['x','y','z'].every(k=>g[k]<p[k]+1));
  }
  if (expected.changed) return same(result.evidence?.changed, expected.changed);
  return true;
}

function validPlan(plan, job, banned) {
  if (!Array.isArray(plan) || plan.length === 0 || plan.length > 16) return false;
  let dug = job.dug;
  let placed = false;
  for (const a of plan) {
    if (!keys(a, ['kind', 'payload']) || placed || banned.includes(actionKey(a))) return false;
    const p = a.payload;
    if (a.kind === 'mc.goto') {
      if (!keys(p, ['x', 'y', 'z', 'r']) || !pos(coordinates(p)) || p.r !== 1) return false;
    } else if (a.kind === 'mc.dig') {
      if (dug || !keys(p, ['x', 'y', 'z', 'expectedBlock']) || !same(coordinates(p), job.params.from) || p.expectedBlock !== job.params.block) return false;
      dug = true;
    } else if (a.kind === 'mc.place') {
      if (!dug || !keys(p, ['x', 'y', 'z', 'block'], ['face']) || !same(coordinates(p), job.params.to)
        || p.block !== job.params.block || (Object.hasOwn(p, 'face') && !faces.includes(p.face))) return false;
      placed = true;
    } else return false;
  }
  return placed;
}

/** Host-normalized events/actions, NOT JSON-RPC frames. See README.md. */
export function step(event, memory) {
  if(event.kind==='build.survey') {
    if(memory.inFlight||memory.stop||memory.model||memory.recovery||memory.haulRecovery
      || ownsRemaining(memory)||memory.job&&!['done','stopped','needs-help'].includes(memory.job.status))return {actions:[],memory:copy(memory)};
    return buildStep(event,memory);
  }
  const discoveryOwns = memory.job?.kind === 'discover' && (memory.inFlight || memory.stop
    || !['done','stopped','needs-help'].includes(memory.job.status) || !memory.available);
  if (discoveryOwns || event.kind.startsWith('discovery.')
    || event.kind === 'job.start' && event.payload?.kind === 'discover'
    || memory.job?.kind === 'discover' && !['job.start','mine.context','haul.context','build.context','resume.context','basement.context'].includes(event.kind)) {
    if (memory.job?.kind !== 'discover' && (memory.inFlight || memory.stop || memory.model || memory.recovery
      || memory.haulRecovery || memory.haulResumeEligible || ownsRemaining(memory)
      || memory.job && !['done','stopped','needs-help','unsupported'].includes(memory.job.status))) return {actions:[],memory:copy(memory)};
    return discoveryStep(event,memory);
  }
  const basementOwns = memory.job?.kind === 'basement' && (!['done','stopped','needs-help'].includes(memory.job.status) || memory.stop || memory.inFlight);
  if (basementOwns || (memory.job?.kind === 'basement' && !['job.start','mine.context','haul.context','build.context','resume.context'].includes(event.kind)) || event.kind === 'basement.context'
    || (event.kind === 'job.start' && event.payload?.kind === 'basement')) {
    if (memory.job?.kind !== 'basement' && (memory.inFlight || memory.stop || memory.model || memory.recovery || memory.haulRecovery || memory.haulResumeEligible || ownsRemaining(memory) || memory.job && !['done','stopped','needs-help'].includes(memory.job.status))) return {actions:[],memory:copy(memory)};
    return basementStep(event,memory);
  }
  if (ownsRemaining(memory) || event.kind === 'job.start' && memory.remainingObserved && remainingKinds.includes(event.payload?.kind)) return remainingStep(event,memory);
  if (event.kind === 'resume.context') return remainingStep(event,memory);
  if (memory.remainingObserved && remainingKinds.includes(memory.job?.kind)
    && !['job.start','mine.context','build.context','haul.context'].includes(event.kind)) return remainingStep(event,memory);
  if (event.kind === 'job.start' && remainingKinds.includes(event.payload?.kind) && memory.remainingContext
    && !memory.inFlight && !memory.stop && !memory.model && !memory.recovery && !memory.haulRecovery
    && (!memory.job || ['done','stopped','needs-help','unsupported'].includes(memory.job.status))) return remainingStep(event,memory);
  const releaseRemaining = (out, fields) => {
    if (memory.remainingObserved && event.body === memory.body && fields.some(k=>out.memory[k] && same(out.memory[k],event.payload))) {
      out.memory.remainingObserved=false;out.memory.remainingContext=null;out.memory.remainingEligible=false;
    }
    return out;
  };
  if (event.kind === 'mine.context' && memory.remainingObserved) return releaseRemaining(mineStep(event,memory),['mineContext']);
  if (event.kind === 'haul.context') {
    if (memory.inFlight || memory.stop || memory.model || memory.recovery || memory.haulRecovery
      || memory.haulResumeEligible
      || memory.job && !['done','stopped','needs-help'].includes(memory.job.status)) return {actions:[],memory:copy(memory)};
    // Both contexts are strict, disjoint host contracts. Never retry a rejected
    // context through the other controller or silently downgrade recovery.
    const walking = Object.hasOwn(event.payload ?? {}, 'capabilities');
    const out = walking ? walkingHaulStep(event,memory) : observedHaulStep(event,memory);
    if (out.memory.haulContext !== undefined && !same(out.memory.haulContext,memory.haulContext)) {
      out.memory.haulObserved = false;
    }
    return releaseRemaining(out,['haulContext']);
  }
  // An opted-in haul owns recovery/barrier events and cannot be stolen by a
  // different skill. Legacy haul remains unchanged without trusted context.
  const observedHaul = memory.job?.kind === 'haul' && !memory.job.walking && memory.haulObserved;
  if (observedHaul && (memory.haulRecovery || memory.haulResumeEligible || memory.stop
    || ['running','recovering'].includes(memory.job.status)
    || event.kind === 'job.start' && event.payload?.kind === 'haul'
    || !['job.start','mine.context','build.context'].includes(event.kind))) return observedHaulStep(event,memory);
  if (event.kind === 'job.start' && event.payload?.kind === 'haul' && memory.haulContext
    && !Object.hasOwn(memory.haulContext, 'capabilities')) {
    if (memory.inFlight || memory.stop || memory.model || memory.recovery
      || ['running','recovering','waiting-material','stopping-material'].includes(memory.job?.status)) return {actions:[],memory:copy(memory)};
    return observedHaulStep(event,memory);

  }
  if (event.kind === 'build.context') {
    if (memory.job && memory.job.kind !== 'build' && memory.job.status !== 'done') return {actions:[],memory:copy(memory)};
    return releaseRemaining(buildStep(event,memory),['buildContext','buildRecoveryContext']);
  }
  if (memory.job?.kind === 'build' && memory.recovery) return buildStep(event,memory);
  // A material wait still owns the job: only its observations/ticks may resume it.
  if (['job.start','mine.context'].includes(event.kind) && memory.job?.kind === 'build'
    && ['running','waiting-material','stopping-material'].includes(memory.job.status)) return {actions:[],memory:copy(memory)};
  if (memory.job?.kind === 'build' && !['job.start','mine.context'].includes(event.kind)) return buildStep(event, memory);
  if (event.kind === 'job.start' && event.payload?.kind === 'build') return buildStep(event, memory);
  // Never let an incoming different-kind job steal an occupied controller.
  if (event.kind === 'mine.context' || (memory.job?.kind === 'mine' && event.kind !== 'job.start')
    || (event.kind === 'job.start' && event.payload?.kind === 'mine')) return mineStep(event, memory);
  if ((memory.job?.kind === 'haul' && memory.job.walking && event.kind !== 'job.start')
    || (event.kind === 'job.start' && event.payload?.kind === 'haul' && memory.haulContext)) return walkingHaulStep(event,memory);
  if (memory.job?.kind === 'haul' && event.kind !== 'job.start') return haulStep(event, memory);
  if (event.kind === 'job.start' && event.payload?.kind === 'haul') return haulStep(event, memory);
  const m = copy(memory);
  const actions = [];
  const emit = (kind, payload) => {
    const a = { kind, body: m.body, correlation_id: `${m.body}:${++m.sequence}`, payload: copy(payload) };
    const expected = prediction(a);
    m.history.push({ action: copy(a), expected: copy(expected) });
    actions.push(a);
    return { action: a, expected };
  };
  const help = () => {
    m.job.status = 'needs-help';
    m.model = null;
    emit('mc.reply', { text: 'I cannot safely move that block. Please help me choose a clear route or placement.' });
  };
  const advance = () => {
    if (!m.available || m.inFlight || m.stop || m.model || m.job?.status !== 'running') return;
    const job = m.job;
    if (job.cursor === job.plan.length) {
      job.status = 'done';
      emit('mc.reply', { text: 'I moved the block.' });
      return;
    }
    const a = job.plan[job.cursor];
    if (m.banned.includes(actionKey(a))) { help(); return; }
    m.inFlight = emit(a.kind, a.payload);
    job.expected = copy(m.inFlight.expected);
  };
  const surprise = reason => {
    const job = m.job;
    const failed = m.inFlight;
    if (!failed || job.status !== 'running') return;
    const key = actionKey(failed.action);
    if (!m.banned.includes(key)) m.banned.push(key);
    job.status = 'stopped';
    job.failure = { action: copy(failed.action), expected: copy(failed.expected), reason: copy(reason) };
    // Do not release the physical task slot until mc.stop itself confirms stopping.
    m.stop = emit('mc.stop', {});
    if (job.escalated) { help(); return; }
    job.escalated = true;
    const request = emit('llm.complete', { purpose: 'move-block-replan',
      prompt: canonical({ instruction: 'Return a remaining move-block plan, or an empty plan for owner help. Never repeat a banned action. Do not change the source, destination or block. Only goto waypoints and an optional placement face may change.',
        job: { kind: job.kind, params: job.params, dug: job.dug }, failure: modelFailure(job.failure),
        banned: m.banned, observation: modelObservation(m.observation) }), schema: planSchema() });
    m.model = { correlation_id: request.action.correlation_id };
  };

  if (event.body !== m.body) return { actions, memory: m };
  if (event.kind === 'body.gone') {
    m.available = false;
    m.inFlight = null;
    m.stop = null;
    m.model = null;
    if (m.job) m.job.status = 'stopped';
  } else if (event.kind === 'mc.state') {
    m.observation = copy(event.payload);
  } else if (event.kind === 'job.start') {
    const p = event.payload;
    if (!m.available || m.inFlight || m.stop || m.model || m.job?.status === 'running'
      || !keys(p, ['id', 'kind', 'params']) || typeof p.id !== 'string' || !p.id || m.seenJobs.includes(p.id)
      || p.kind !== 'move-block' || !keys(p.params, ['from', 'to', 'block']) || !pos(p.params.from)
      || !pos(p.params.to) || same(p.params.from, p.params.to) || !block(p.params.block)) return { actions, memory: m };
    m.seenJobs.push(p.id);
    const { from, to, block: material } = p.params;
    m.job = { id: p.id, kind: p.kind, params: copy(p.params), cursor: 0, expected: null,
      dug: false, escalated: false, status: 'running', plan: [
        { kind: 'mc.goto', payload: { ...from, r: 1 } },
        { kind: 'mc.dig', payload: { ...from, expectedBlock: material } },
        { kind: 'mc.goto', payload: { ...to, r: 1 } },
        { kind: 'mc.place', payload: { ...to, block: material } },
      ] };
    advance();
  } else if (event.kind === 'mc.stuck' && !m.stop && m.inFlight && event.correlation_id === m.inFlight.action.correlation_id) {
    surprise({ kind: 'mc.stuck', payload: event.payload ?? {} });
  } else if (event.kind === 'mc.result') {
    if (m.stop && event.correlation_id === m.stop.action.correlation_id) {
      if (fits(m.stop.expected, event.payload)) {
        m.stop = null;
        m.inFlight = null;
        advance();
      } else if (m.job.status !== 'needs-help') help();
    } else if (!m.stop && m.inFlight && event.correlation_id === m.inFlight.action.correlation_id) {
      if (fits(m.inFlight.expected, event.payload)) {
        if (m.inFlight.action.kind === 'mc.dig') m.job.dug = true;
        m.inFlight = null;
        m.job.cursor++;
        advance();
      } else surprise(event.payload ?? {});
    }
  } else if (event.kind === 'llm.reply' && m.model && event.correlation_id === m.model.correlation_id) {
    m.model = null;
    const reply = event.payload?.reply;
    if (!keys(reply, ['plan']) || !validPlan(reply.plan, m.job, m.banned)) help();
    else {
      m.job.plan = copy(reply.plan);
      m.job.cursor = 0;
      m.job.status = 'running';
      advance();
    }
  }
  return { actions, memory: m };
}
