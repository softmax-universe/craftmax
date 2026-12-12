// Survival operations use the same canonical schemas as the shipped connector.
// Argument concepts come from coworld-minecraft/bot/skills/oss-acts.js.
import { contract, validateReceipt } from './schema.mjs';
const d = contract('defs.json').$defs;
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const object = (properties, required = []) => ({ type: 'object', additionalProperties: false, properties, required });
// State has no aggression bit. Exclude conditionally hostile spiders as well as
// wolves/endermen/piglins rather than infer aggression from species or daylight.
export const hostilePattern = '^minecraft:(zombie|husk|drowned|skeleton|stray|wither_skeleton|creeper|witch|slime|magma_cube|silverfish|endermite|pillager|vindicator|evoker|phantom|blaze|ghast|hoglin|zoglin|piglin_brute|warden|wither)$';
// Retained vanilla examples for consumers; never recipe authority at runtime.
export const smeltOutputs = Object.freeze(Object.fromEntries([
  ['raw_iron', 'iron_ingot'], ['beef', 'cooked_beef'], ['porkchop', 'cooked_porkchop'],
  ['chicken', 'cooked_chicken'], ['mutton', 'cooked_mutton'], ['rabbit', 'cooked_rabbit'],
  ['cod', 'cooked_cod'], ['salmon', 'cooked_salmon'], ['potato', 'baked_potato'],
].map(([a, b]) => [`minecraft:${a}`, `minecraft:${b}`])));
export const CANONICAL_SURVIVAL_OPERATIONS = Object.freeze(['mc.craft', 'mc.smelt', 'mc.torch', 'mc.harvest', 'mc.till_sow', 'mc.explore', 'mc.attack', 'mc.eat', 'mc.sleep']);
export const OPTIONAL_OPERATIONS = Object.freeze([...CANONICAL_SURVIVAL_OPERATIONS, 'mc.view_container']);
export function optionalPayload(op) {
  if (!OPTIONAL_OPERATIONS.includes(op)) throw new Error('unknown survival operation');
  return contract(`ops/${op}.json`);
}
export const optionalArgs = Object.freeze(Object.fromEntries(OPTIONAL_OPERATIONS.map(op => [op, optionalPayload(op).properties.args])));
// These are optional strategy observations, not a copied operation contract.
export const survivalStateSchema = object({ body: d.body_id, food: integer(0, 20), daylight: { type: 'boolean' }, light: integer(0, 15), sky: integer(0, 15) }, ['body']);
export function validateOptionalReceipt(r, op, payload) {
  optionalPayload(op); // Reject unsupported operations before schema lookup.
  validateReceipt(r, op, payload);
  const e = r.evidence, a = payload.args;
  const zeroHarvest = op === 'mc.harvest' && Object.keys(e).length === 2 && e.changed === 0 && e.replanted === 0;
  if (r.status === 'rejected' && Object.keys(e).length && !zeroHarvest) throw new Error('rejected optional receipt cannot claim progress');
  if (['mc.craft', 'mc.smelt'].includes(op) && (r.status === 'done' || e.item !== undefined || e.count !== undefined)) {
    const expected = op === 'mc.smelt' ? e.item : a.item;
    if (e.item !== expected || !Number.isSafeInteger(e.count) || e.count < 1 || e.count > 4096 || r.status === 'rejected') throw new Error('optional receipt contradicts item/count intent');
    if (op === 'mc.craft' && r.status === 'done' && e.count < a.count) throw new Error('optional receipt contradicts craft output intent');
    // Recipes are server-defined; never infer a vanilla yield or output item.
    if (op === 'mc.smelt' && r.status === 'done' && (e.count < a.count || e.count % a.count !== 0)) throw new Error('optional receipt contradicts smelt output intent');
  }
  if (op === 'mc.attack' && (r.status === 'done' || e.mob !== undefined) && e.mob !== a.mob) throw new Error('optional receipt contradicts attack intent');
  if (op === 'mc.eat' && (r.status === 'done' || e.item !== undefined || e.count !== undefined)) {
    if ((a.item !== undefined && e.item !== a.item) || !Number.isSafeInteger(e.count) || e.count < 1 || e.count > 64 || r.status === 'rejected') throw new Error('optional receipt contradicts consumed item intent');
  }
  if (op === 'mc.till_sow' && (r.status === 'done' || e.seed !== undefined || e.pos !== undefined)) {
    if (e.seed !== a.seed || !e.pos || !['x', 'y', 'z'].every(k => e.pos[k] === a[k])) throw new Error('optional receipt contradicts sow intent');
  }
  if (op === 'mc.harvest' && (e.changed !== undefined || e.replanted !== undefined)) {
    if (!Number.isSafeInteger(e.changed) || e.changed < 0 || e.changed > a.count || !Number.isSafeInteger(e.replanted) || e.replanted < 0 || e.replanted > e.changed) throw new Error('optional receipt contradicts harvest intent');
  }
  return r;
}
