// Trusted host observation seam, not a wire event decoder or player-text parser.
import {createHash,randomUUID} from 'node:crypto';
import {parseProgram, checkKit, initialMemory, step as programStep} from './index.js';
const copy = v => structuredClone(v);
const point = p => ({x:p.x,y:p.y,z:p.z});
const xyz = p => p && ['x','y','z'].every(k => Number.isSafeInteger(p[k]))
  && Math.abs(p.x) <= 30000000 && Math.abs(p.z) <= 30000000 && p.y >= -2048 && p.y <= 2047;
const inside = (p,c) => xyz(p) && xyz(c?.min) && xyz(c?.max)
  && ['x','y','z'].every(k => c.min[k] <= p[k] && p[k] <= c.max[k]);
const material = s => typeof s === 'string' && s.length <= 128 && /^[a-z0-9_]+:[a-z0-9_]+$/.test(s);
const identity = s => typeof s === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(s);
const digest = p => createHash('sha256').update(JSON.stringify(p)).digest('hex');
const limits = (maxActions,maxFuel) => {
  if (!Number.isInteger(maxActions) || maxActions < 1 || maxActions > 16
    || !Number.isInteger(maxFuel) || maxFuel < 1 || maxFuel > 32) throw new TypeError('invalid demonstration limits');
};
function kit(context) {
  if (!inside(context?.claim?.min,context?.claim) || !inside(context?.claim?.max,context.claim)
    || !Array.isArray(context.capabilities) || !Array.isArray(context.allowed_blocks) || context.allowed_blocks.length > 256) throw new TypeError('invalid demonstration kit');
  return {claim:{min:point(context.claim.min),max:point(context.claim.max)},
    capabilities:context.capabilities.filter(a => ['mc.goto','mc.dig','mc.place'].includes(a)),
    allowed_blocks:context.allowed_blocks.filter(material)};
}

// Positive projection is shared by recording and compilation. Booleans here
// are attestations from an authenticated host, NEVER fields trusted from chat,
// an LLM or an unverified client prediction. Missing LOS/evidence fails closed.
function structural(e, owner, context) {
  if (e?.owner !== owner || e.verified !== true || e.visible !== true || !inside(e.pos,context.claim)) throw new TypeError('unverified or foreign demonstration');
  if (e.kind === 'position') return {act:'mc.goto',args:{...point(e.pos),r:1}};
  if (!['place','break'].includes(e.kind) || !material(e.from) || !material(e.to)) throw new TypeError('invalid structural change');
  const block = e.kind === 'place' ? e.to : e.from;
  if (block === 'minecraft:air' || !context.allowed_blocks.includes(block)
    || (e.kind === 'place' ? e.from : e.to) !== 'minecraft:air') throw new TypeError('invalid verified block delta');
  return e.kind === 'place' ? {act:'mc.place',args:{...point(e.pos),block}}
    : {act:'mc.dig',args:{...point(e.pos),expectedBlock:block}};
}
function compileNodes(nodes,context,maxFuel) {
  if (!nodes.length || nodes.length > maxFuel) throw new TypeError('demonstration fuel exhausted or empty');
  const join = list => {
    if (list.length === 1) return list[0];
    const middle = Math.floor(list.length / 2);
    return {join:'&&',left:join(list.slice(0,middle)),right:join(list.slice(middle))};
  };
  const last = nodes.at(-1), p = point(last.args);
  const until = last.act === 'mc.goto' ? {positionAt:p,radius:3}
    : {blockAt:p,is:last.act === 'mc.dig' ? 'minecraft:air' : last.args.block};
  const program = parseProgram({version:1,do:join(nodes),until});
  if (!checkKit(program,context)) throw new TypeError('demonstration outside current claim/capabilities');
  return program;
}
export function compileDemonstration(events, {owner,context,maxActions = 16,maxFuel = 32}) {
  limits(maxActions,maxFuel);
  if (!identity(owner) || !Array.isArray(events) || !events.length || events.length > maxActions) throw new TypeError('invalid bounded demonstration');
  const current = kit(context);
  let sequence = -1;
  const nodes = events.map(e => {
    if (!Number.isSafeInteger(e?.sequence) || e.sequence < 0 || e.sequence <= sequence) throw new TypeError('unordered demonstration');
    sequence = e.sequence;
    return structural(e,owner,current);
  });
  return compileNodes(nodes,current,maxFuel);
}

// Owner confirmation is private state, not a caller-set draft.confirmed flag.
// This wrapper is the only admission route for demos. Raw program.offer events
// are intentionally unavailable; ordinary program execution stays unchanged.
export class DemonstrationLearning {
  #enabled; #owner; #body; #kit; #max; #fuel; #nodes = []; #sequence = -1;
  #draft = null; #confirmed = null; #machine; #generation = 0; #closed = false;
  #session = randomUUID();
  constructor({enabled = false,owner,body,context,maxActions = 16,maxFuel = 32}) {
    limits(maxActions,maxFuel);
    if (!identity(owner) || !identity(body)) throw new TypeError('invalid demonstration binding');
    this.#enabled = enabled === true; this.#owner = owner; this.#body = body;
    this.#kit = kit(context); this.#max = maxActions; this.#fuel = maxFuel;
    this.#machine = initialMemory(body,owner,this.#kit);
  }
  observe(event) {
    if (!this.#enabled || this.#closed) throw new Error('demonstration disabled or closed');
    if (this.#machine.job) throw new Error('recording is closed after replay');
    if (this.#nodes.length >= this.#max || !Number.isSafeInteger(event?.sequence)
      || event.sequence < 0 || event.sequence <= this.#sequence) throw new TypeError('demonstration capacity or sequence');
    const node = structural(event,this.#owner,this.#kit);
    // Gate capabilities on capture too. Never retain any raw event, even briefly.
    compileNodes([node],this.#kit,this.#fuel);
    this.#nodes.push(node); this.#sequence = event.sequence;
    this.#draft = null; this.#confirmed = null;
  }
  draft() {
    if (!this.#enabled || this.#closed) throw new Error('demonstration disabled or closed');
    const program = compileNodes(this.#nodes,this.#kit,this.#fuel);
    if (!this.#draft) this.#draft = {id:`demo:${++this.#generation}:${digest({
      session:this.#session,owner:this.#owner,body:this.#body,program})}`,program};
    return copy(this.#draft);
  }
  confirm({owner,draftId}) {
    if (!this.#enabled || this.#closed || owner !== this.#owner || !this.#draft || draftId !== this.#draft.id) throw new Error('explicit owner confirmation required');
    this.#confirmed = draftId;
  }
  #checked(context) {
    if (!this.#enabled || this.#closed || !this.#draft || this.#confirmed !== this.#draft.id) throw new Error('unconfirmed demonstration');
    const current = kit(context), program = parseProgram(this.#draft.program);
    if (!checkKit(program,current)) throw new Error('demonstration authorization revoked');
    return {program,current};
  }
  save(context) { return copy(this.#checked(context).program); }
  replay(context) {
    const {program,current} = this.#checked(context);
    const updated = programStep({body:this.#body,kind:'program.context',payload:current},this.#machine);
    this.#machine = updated.memory;
    const out = programStep({body:this.#body,kind:'program.offer',payload:{player:this.#owner,id:this.#draft.id,program}},this.#machine);
    this.#machine = out.memory;
    return {actions:[...updated.actions,...out.actions]};
  }
  accept(event,context) {
    if (!['mc.result','mc.state','mc.stuck','owner.stop','safety.kill','body.gone'].includes(event?.kind)
      || event.body !== this.#body) return {actions:[]};
    // Lifecycle fencing precedes confirmation/kit checks: Stop can never be gated.
    if (event.kind === 'safety.kill' || event.kind === 'body.gone'
      || (event.kind === 'owner.stop' && event.payload?.player === this.#owner)) {
      this.#closed = true; this.#nodes = []; this.#draft = null; this.#confirmed = null;
      const out = programStep({kind:event.kind,body:this.#body,payload:{player:this.#owner}},this.#machine);
      this.#machine = out.memory;
      return {actions:out.actions};
    }
    const update = programStep({kind:'program.context',body:this.#body,payload:kit(context)},this.#machine);
    this.#machine = update.memory;
    const safe = {kind:event.kind,body:this.#body,payload:{}};
    if (event.kind === 'mc.state') {
      const p = event.payload ?? {};
      if (xyz(p.pos)) safe.payload.pos = point(p.pos);
      for (const key of ['near','scan']) if (Array.isArray(p[key]) && p[key].length <= 64) {
        safe.payload[key] = p[key].filter(b => xyz(b?.pos) && material(b.block))
          .map(b => ({pos:point(b.pos),block:b.block}));
      }
    } else if (['mc.result','mc.stuck'].includes(event.kind)) {
      if (event.correlation_id !== this.#machine.stop && event.correlation_id !== this.#machine.inFlight?.action.correlation_id) return {actions:update.actions};
      safe.correlation_id = event.correlation_id;
      if (event.kind === 'mc.result') {
        const p = event.payload ?? {};
        safe.payload = {status:['done','failed','rejected'].includes(p.status) ? p.status : 'rejected',
          code:['arrived','broken','placed','stopped'].includes(p.code) ? p.code : 'failed',evidence:{}};
        if (xyz(p.evidence?.pos)) safe.payload.evidence.pos = point(p.evidence.pos);
        const changes = p.evidence?.changed;
        if (Array.isArray(changes) && changes.length === 1 && xyz(changes[0]?.pos)
          && material(changes[0].from) && material(changes[0].to)) {
          safe.payload.evidence.changed = changes.map(c => ({pos:point(c.pos),from:c.from,to:c.to}));
        }
      }
    }
    const out = programStep(safe,this.#machine); this.#machine = out.memory;
    return {actions:[...update.actions,...out.actions]};
  }
}
