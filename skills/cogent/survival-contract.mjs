// Survival seam: craft/smelt use canonical spec; remaining verbs are offline-only.
// Argument concepts come from coworld-minecraft/bot/skills/oss-acts.js.
import { contract, validate, validateReceipt } from './schema.mjs';
const d = contract('defs.json').$defs;
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });
const xyz = d.pos.properties;
// State has no aggression bit. Exclude conditionally hostile spiders as well as
// wolves/endermen/piglins rather than infer aggression from species or daylight.
export const hostilePattern = '^minecraft:(zombie|husk|drowned|skeleton|stray|wither_skeleton|creeper|witch|slime|magma_cube|silverfish|endermite|pillager|vindicator|evoker|phantom|blaze|ghast|hoglin|zoglin|piglin_brute|warden|wither)$';
// Retained vanilla examples for consumers; never recipe authority at runtime.
export const smeltOutputs = Object.freeze(Object.fromEntries([
  ['raw_iron', 'iron_ingot'], ['beef', 'cooked_beef'], ['porkchop', 'cooked_porkchop'],
  ['chicken', 'cooked_chicken'], ['mutton', 'cooked_mutton'], ['rabbit', 'cooked_rabbit'],
  ['cod', 'cooked_cod'], ['salmon', 'cooked_salmon'], ['potato', 'baked_potato'],
].map(([a, b]) => [`minecraft:${a}`, `minecraft:${b}`])));
export const optionalArgs = Object.freeze({
  'mc.torch': object(xyz, ['x', 'y', 'z']),
  'mc.harvest': object({ crop: { enum: ['minecraft:wheat', 'minecraft:carrot', 'minecraft:potato', 'minecraft:beetroot'] }, count: integer(1, 64) }, ['crop', 'count']),
  'mc.till_sow': object({ ...xyz, seed: d.resource_id }, ['x', 'y', 'z', 'seed']),
  'mc.explore': object({ goal: { enum: ['search', 'descend', 'surface'] }, y: xyz.y, distance: integer(1, 32) }, ['goal', 'distance']),
  'mc.attack': object({ mob: { type: 'string', pattern: hostilePattern } }, ['mob']),
  'mc.eat': object({ item: d.resource_id }, ['item']),
  'mc.sleep': object(xyz, ['x', 'y', 'z']),
});
export const CANONICAL_SURVIVAL_OPERATIONS = Object.freeze(['mc.craft', 'mc.smelt']);
export const OPTIONAL_OPERATIONS = Object.freeze([...CANONICAL_SURVIVAL_OPERATIONS, ...Object.keys(optionalArgs)]);
export function optionalPayload(op) {
  if (CANONICAL_SURVIVAL_OPERATIONS.includes(op)) return contract(`ops/${op}.json`);
  return object({ body: d.body_id, deadline_s: d.deadline_s, args: optionalArgs[op] }, ['body', 'deadline_s', 'args']);
}
// These fields are optional observations, never inferred from wall time or body kind.
export const survivalStateSchema = object({ body: d.body_id, food: integer(0, 20), daylight: { type: 'boolean' }, light: integer(0, 15), sky: integer(0, 15) }, ['body']);
export function validateOptionalReceipt(r, op, payload) {
  const canonical = CANONICAL_SURVIVAL_OPERATIONS.includes(op);
  if (canonical) validateReceipt(r, op, payload);
  else validate(r, object({ status: { enum: ['done', 'failed', 'rejected', 'timed_out'] }, code: { type: 'string', minLength: 1, maxLength: 80 }, note: { type: 'string', maxLength: 2000 }, evidence: object({ item: d.resource_id, count: integer(0, 64), pos: d.pos, mob: d.resource_id }) }, ['status', 'code', 'note', 'evidence']));
  const e = r.evidence, a = payload.args;
  if (r.status === 'rejected' && Object.keys(e).length) throw new Error('rejected optional receipt cannot claim progress');
  if (!canonical && r.status === 'done' && r.code !== op.slice(3)) throw new Error('optional receipt belongs to another operation');
  if (['mc.craft', 'mc.smelt', 'mc.harvest'].includes(op) && (r.status === 'done' || e.item !== undefined || e.count !== undefined)) {
    // Smelting output comes from the server's recipe registry, not this pack's
    // vanilla examples. Without authoritative recipe metadata, only structure
    // and count can be checked; fresh inventory determines strategy progress.
    const expected = op === 'mc.smelt' ? e.item : op === 'mc.harvest' ? a.crop : a.item;
    // Craft requests output items, rounded up to a whole recipe batch. The
    // registration has no recipe yield (servers may supply custom recipes), so
    // reject impossible batch totals, not valid rounding to an unknown yield.
    const craftCount = op !== 'mc.craft' || Array.from({ length: 64 }, (_, i) => i + 1)
      .some(yieldCount => Math.ceil(a.count / yieldCount) * yieldCount === e.count);
    const maxCount = op === 'mc.craft' ? a.count + 63 : op === 'mc.smelt' ? a.count * 64 : a.count;
    if (e.item !== expected || !Number.isSafeInteger(e.count) || e.count < 1 || e.count > maxCount || r.status === 'rejected') throw new Error('optional receipt contradicts item/count intent');
    if (!craftCount) throw new Error('optional receipt contradicts craft output intent');
    if (op === 'mc.smelt' && r.status === 'done' && (e.count < a.count || e.count % a.count !== 0)) throw new Error('optional receipt contradicts smelt output intent');
  }
  if (op === 'mc.attack' && (r.status === 'done' || e.mob !== undefined) && e.mob !== a.mob) throw new Error('optional receipt contradicts attack intent');
  if (['mc.eat', 'mc.till_sow'].includes(op) && (r.status === 'done' || e.item !== undefined || e.count !== undefined)) {
    if (e.item !== (a.item || a.seed) || e.count !== 1 || r.status === 'rejected') throw new Error('optional receipt contradicts consumed item intent');
  }
  if (['mc.sleep', 'mc.torch', 'mc.till_sow'].includes(op) && (r.status === 'done' || e.pos !== undefined)) {
    if (!e.pos || !['x', 'y', 'z'].every(k => e.pos[k] === a[k])) throw new Error('optional receipt contradicts position intent');
  }
  if (op === 'mc.explore' && r.status === 'done' && !e.pos) throw new Error('explore receipt missing terminal position');
  return r;
}
