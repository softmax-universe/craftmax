// @ts-check
// Description only: no transport, executor, upstream argument aliases or IO.
import Ajv2020Module from 'ajv/dist/2020.js';
import appeared from '../../spec/v0.1/events/body.appeared.json' with { type: 'json' };
import defs from '../../spec/v0.1/defs.json' with { type: 'json' };
import index from '../../spec/v0.1/index.json' with { type: 'json' };
import { MAPPINGS } from '../scripts/act-support.mjs';

const freeze = value => {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
};
// Snapshot the frozen correspondence; never call the matrix's IO catalog loader.
const mappings = freeze(MAPPINGS.map(({ act, support, ops, reason }) =>
  ({ act, support, ops: [...ops], reason })));
const catalog = freeze(structuredClone(index));
const Ajv2020 = /** @type {typeof import('ajv/dist/2020.js').Ajv2020} */ (Ajv2020Module.default ?? Ajv2020Module);
const ajv = new Ajv2020({ strict: true });
ajv.addSchema(defs);
const validate = /** @type {import('ajv').ValidateFunction<any>} */ (ajv.compile(appeared));

// Accept bounded, decoded JSON data, not executable object properties. Copy first
// so validation/projection neither mutates nor retains caller-owned objects.
function snapshot(value) {
  let nodes = 0;
  const copy = (v, depth = 0) => {
    if (++nodes > 2048 || depth > 8) throw Error('description input limit');
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v.length <= 1024) return v;
    if (!v || typeof v !== 'object') throw Error('not JSON');
    const array = Array.isArray(v);
    if (Object.getPrototypeOf(v) !== (array ? Array.prototype : Object.prototype)
        && !(Object.getPrototypeOf(v) === null && !array)) throw Error('not plain JSON');
    const keys = Reflect.ownKeys(v);
    if (keys.length > (array ? 257 : 32)) throw Error('description input limit');
    const result = array ? [] : Object.create(null);
    for (const key of keys) {
      const d = Object.getOwnPropertyDescriptor(v, key);
      if (array && key === 'length') {
        if (d.value > 256) throw Error('description input limit');
        continue;
      }
      if (typeof key !== 'string' || key.length > 64 || !d.enumerable || !('value' in d)
          || (array && !/^(0|[1-9][0-9]*)$/.test(key))) throw Error('not plain JSON');
      result[key] = copy(d.value, depth + 1);
    }
    if (array && result.length !== v.length) throw Error('sparse array');
    return result;
  };
  return copy(value);
}

const operation = name => {
  const file = catalog.ops[name].file;
  const base = new URL(file, appeared.$id.replace('events/body.appeared.json', '')).href;
  return {
    name,
    params: { $ref: base },
    args: { $ref: `${base}#/properties/args` },
    result: { $ref: new URL(catalog.result, base.replace(file, '')).href },
    done: { $ref: `${base}#/$defs/done` },
  };
};

/**
 * Project current authenticated body.appeared PARAMS (not a notification).
 * The caller owns current-connection/body custody and must discard this snapshot
 * on disappearance, reconnect or replacement. This function cannot prove that
 * an advertisement is authentic/current, nor authorize any later operation.
 * Returns a deeply frozen description, or null on invalid/non-allay input.
 */
export function describeAllaySkillApi(advertisement) {
  let event;
  try { event = snapshot(advertisement); } catch { return null; }
  if (!validate(event) || event.data.kind !== 'allay' || event.data.capabilities.moves !== 'fly') return null;
  const { inventory_stacks, ops } = event.data.capabilities;
  const supported = new Set(ops);
  const acts = mappings.filter(row =>
    (row.support === 'allay' || (row.act === 'till_sow' && inventory_stacks >= 2))
      && row.ops.every(op => supported.has(op) && catalog.ops[op]))
    .map(row => ({ act: row.act, operations: [...row.ops], adaptation: row.reason }));
  const operations = [...new Set(acts.flatMap(row => row.operations))].sort().map(operation);
  const serverOnly = supported.has('mc.reply') ? [{
    ...operation('mc.reply'), act: false, audience: 'owner-private', moderation: 'adapter',
    textLimits: 'negotiated minor/adult', retryRejectedText: false,
  }] : [];
  return freeze({
    version: 1, descriptionOnly: true, body: event.body,
    movement: 'fly', inventory_stacks,
    capacityProfile: inventory_stacks === 1 ? 'one-stack' : inventory_stacks > 1 ? 'expanded' : 'zero-stack',
    acts, operations, serverOnly,
  });
}
