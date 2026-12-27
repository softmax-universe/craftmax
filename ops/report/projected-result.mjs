// Validate the observable v1 privacy projection, not invented/unhashed raw text.
import { createRequire } from 'node:module';
import { schemas } from '../../driver/src/schema.mjs';
import { privatePayload } from '../../connector/wire-log.mjs';
// Reporting already requires the driver's validator dependencies (see README).
const require = createRequire(new URL('../../driver/src/schema.mjs', import.meta.url));
const Ajv2020Module = require('ajv/dist/2020.js');
const Ajv2020 = Ajv2020Module.default ?? Ajv2020Module;
const ajv = new Ajv2020({ strict: false, allErrors: true });
const byId = new Map([...schemas.values()].map(s => [s.$id, s]));
const digestSchema = { type: 'object', additionalProperties: false, required: ['sha256'],
  properties: { sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' } } };
const projectedKey = (key, path) => Object.keys(privatePayload({ [key]: null }, '', path))[0];
function project(schema, base, key = 'result', path = '.result') {
  if (typeof schema === 'boolean') return schema;
  const supported = new Set(['$schema', '$id', '$ref', 'title', 'description', 'type', 'const', 'enum',
    'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'minItems', 'maxItems', 'minProperties', 'maxProperties',
    'minLength', 'maxLength', 'pattern', 'additionalProperties', 'properties', 'required', 'items', 'oneOf', 'anyOf', 'allOf', 'not', 'if', 'then', 'else']);
  if (Object.keys(schema).some(k => !supported.has(k))) throw Error('unsupported result schema constraint');
  if (schema.$ref) {
    const url = new URL(schema.$ref, base), fragment = url.hash.slice(1); url.hash = '';
    let target = byId.get(url.href);
    for (const part of fragment.split('/').slice(1)) target = target?.[part.replace(/~1/g, '/').replace(/~0/g, '~')];
    if (!target) throw Error('unknown result schema reference');
    return project(target, url.href, key, path);
  }
  // Constants/enums remain exactly checkable, even when the projection hashes them.
  const out = {};
  if (Object.hasOwn(schema, 'const')) out.const = privatePayload(schema.const, key, path);
  if (schema.enum) out.enum = schema.enum.map(v => privatePayload(v, key, path));
  if (schema.type === 'string' && !['.result.status', '.result.code'].includes(path)) {
    if (!schema.enum && !Object.hasOwn(schema, 'const')) {
      // Original string bounds/patterns are irreversibly lost. Validate only the
      // digest shape plus the projection's two permitted literal exceptions.
      const literals = schema.minLength > 0 ? [] : [''];
      if (key === 'note') literals.push('block rule refused');
      return { anyOf: [digestSchema, ...(literals.length ? [{ enum: literals }] : [])] };
    }
  } else {
    if (schema.type) out.type = schema.type;
    for (const name of ['minLength', 'maxLength', 'pattern']) if (Object.hasOwn(schema, name)) out[name] = schema[name];
  }
  for (const name of ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'minItems', 'maxItems', 'minProperties', 'maxProperties']) {
    if (Object.hasOwn(schema, name)) out[name] = schema[name];
  }
  if (Object.hasOwn(schema, 'additionalProperties')) {
    if (typeof schema.additionalProperties === 'boolean') out.additionalProperties = schema.additionalProperties;
    else {
      // A map (e.g. mc.query legend): its keys are free text, so only hashed keys
      // are accepted, and each value is projected like any other field. Declared
      // properties beside a map are not supported.
      if (schema.properties) throw Error('unsupported result schema');
      out.propertyNames = { pattern: '^sha256_[0-9a-f]{64}$' };
      out.additionalProperties = project(schema.additionalProperties, base, '*', `${path}.*`);
    }
  }
  if (schema.properties) out.properties = Object.fromEntries(Object.entries(schema.properties).map(([k, v]) =>
    [projectedKey(k, path), project(v, base, k, `${path}.${k}`)]));
  if (schema.required) out.required = schema.required.map(k => projectedKey(k, path));
  if (schema.items) out.items = project(schema.items, base, key, path);
  for (const name of ['oneOf', 'anyOf', 'allOf']) if (schema[name]) out[name] = schema[name].map(s => project(s, base, key, path));
  for (const name of ['not', 'if', 'then', 'else']) if (Object.hasOwn(schema, name)) out[name] = project(schema[name], base, key, path);
  return out;
}
const resultSchema = schemas.get('result.schema.json');
const general = project(resultSchema, resultSchema.$id);
// Every op is projected at load, so an unsupported schema fails the import. Ajv
// compilation is most of the load time, so each op is compiled on first use.
const projected = new Map();
for (const [name, schema] of schemas) if (name.startsWith('ops/')) {
  const done = project(schema.$defs.done, schema.$id);
  projected.set(name.slice(4, -5), { allOf: [general, { if: { properties: { status: { const: 'done' } }, required: ['status'] }, then: done }] });
}
const validators = new Map();
export function validProjectedResult(op, result) {
  if (!validators.has(op) && projected.has(op)) validators.set(op, ajv.compile(projected.get(op)));
  return validators.get(op)?.(result) === true;
}
