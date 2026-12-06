// @ts-check
// Loads the wire schemas in spec/v0.1/ and validates messages against them.
//
// Directions:
//   'to_adapter'  runtime -> adapter: a hello request or an action request.
//   'to_runtime'  adapter -> runtime: a hello result, an action result, an
//                 error response, or an event notification.
//
// Responses don't carry their method, so validateMessage routes a response by
// its shape (a `status` means an action result, otherwise a hello result). Pass
// {op} to say what the response answers: that also checks a done result's code
// and evidence against the op's schema.

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020Module from 'ajv/dist/2020.js';

const Ajv2020 = /** @type {typeof import('ajv/dist/2020.js').Ajv2020} */ (Ajv2020Module.default ?? Ajv2020Module);

export const VERSION = '0.1';
export const SPEC_DIR = fileURLToPath(new URL(`../spec/v${VERSION}/`, import.meta.url));
export const DIRECTIONS = Object.freeze(['to_adapter', 'to_runtime']);

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
    .filter((f) => f.endsWith('.json'))
    .sort();
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const rel = (file) => relative(SPEC_DIR, file).split(sep).join('/');

/** Every schema file in the spec, keyed by its path relative to spec/v0.1/. */
export const schemas = new Map();
for (const file of walk(SPEC_DIR)) {
  const r = rel(file);
  if (r.startsWith('examples/')) continue;
  const json = readJson(file);
  if (json.$schema) schemas.set(r, json);
}

export const codes = readJson(join(SPEC_DIR, 'codes.json'));
export const index = readJson(join(SPEC_DIR, 'index.json'));

const ajv = new Ajv2020({ strict: true, allErrors: true });
for (const s of schemas.values()) ajv.addSchema(s);

const compiled = new Map();
function validator(path) {
  let v = compiled.get(path);
  if (!v) {
    const s = schemas.get(path);
    if (!s) throw new Error(`no schema ${path}`);
    v = ajv.getSchema(s.$id);
    compiled.set(path, v);
  }
  return v;
}
function doneValidator(op) {
  const key = `ops/${op}.json#done`;
  let v = compiled.get(key);
  if (!v) {
    v = ajv.getSchema(`${schemas.get(`ops/${op}.json`).$id}#/$defs/done`);
    compiled.set(key, v);
  }
  return v;
}
// Compile everything now so a broken schema fails at import, not mid-run.
for (const path of schemas.keys()) validator(path);

const PREFIX_OPS = 'ops/';
const PREFIX_EVENTS = 'events/';
const names = (prefix) =>
  [...schemas.keys()]
    .filter((k) => k.startsWith(prefix))
    .map((k) => k.slice(prefix.length, -'.json'.length))
    .sort();

/** Action methods, derived from the files in spec/v0.1/ops/. */
export const opNames = () => names(PREFIX_OPS);
/** Event methods, derived from the files in spec/v0.1/events/. */
export const eventNames = () => names(PREFIX_EVENTS);
/** The params schema of an action (body, deadline_s, args); args is properties.args. */
export const actionSchema = (op) => schemas.get(`${PREFIX_OPS}${op}.json`);
/** The params schema of an event (seq, at, body, data). */
export const eventSchema = (name) => schemas.get(`${PREFIX_EVENTS}${name}.json`);
/** 'task' (one at a time per helper) or 'instant'. */
export const opKind = (op) => index.ops[op]?.kind;
/** The id of a schema file, for resolving its relative $refs. */
export const schemaId = (path) => schemas.get(path)?.$id;

function fmt(errors, prefix = '') {
  return (errors ?? []).map((e) => {
    const where = `${prefix}${e.instancePath}` || '/';
    const extra = e.params?.additionalProperty ? ` (${e.params.additionalProperty})` : '';
    return `${where} ${e.message}${extra}`;
  });
}

function check(path, data, prefix) {
  const v = validator(path);
  return v(data) ? [] : fmt(v.errors, prefix);
}

/** TLS framing controls are not helper events or actions. */
export function validateTransport(msg, direction) {
  const errors = check('transport/control.json', msg, '');
  const allowed = direction === 'to_adapter' ? ['transport.pong'] : ['transport.ping','transport.close'];
  if (!allowed.includes(msg?.method)) errors.push('/method wrong transport-control direction');
  return { ok: errors.length === 0, errors };
}

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

function out(ok, kind, method, errors, code = null) {
  return { ok, kind, method, code: ok ? null : code, errors };
}

/** Validate a private log envelope, separate from endpoint message validation. */
export function validateLogRecord(record) {
  const errors = check('log/record.json', record, '');
  return { ok: errors.length === 0, errors };
}

/** Validate the params of an action request. */
export function validateParams(op, params) {
  if (!actionSchema(op)) return { ok: false, errors: [`unknown op ${op}`] };
  const errors = check(`${PREFIX_OPS}${op}.json`, params, '/params');
  return { ok: errors.length === 0, errors };
}

/** Validate the params of an event notification. */
export function validateEvent(name, params) {
  if (!eventSchema(name)) return { ok: false, errors: [`unknown event ${name}`] };
  const errors = check(`${PREFIX_EVENTS}${name}.json`, params, '/params');
  return { ok: errors.length === 0, errors };
}

/**
 * Validate the `result` member of an action's response. With an op, a done
 * result must also carry that op's done code and evidence.
 */
export function validateResult(op, result) {
  const errors = check('result.schema.json', result, '/result');
  if (op !== undefined && op !== null) {
    if (!actionSchema(op)) return { ok: false, errors: [...errors, `unknown op ${op}`] };
    if (isObject(result) && result.status === 'done') {
      const v = doneValidator(op);
      if (!v(result)) errors.push(...fmt(v.errors, '/result'));
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Validate one wire message.
 * Returns {ok, kind, method, code, errors}. kind is one of hello, action,
 * hello_result, result, error, event, or batch/invalid/unknown/request when
 * the message can't be routed. code (to_adapter only) is the data.code the
 * adapter answers a refused message with: bad_message, unknown_op or bad_args.
 */
/**
 * @param {string} direction
 * @param {any} msg
 * @param {{op?: string}} options
 */
export function validateMessage(direction, msg, { op } = {}) {
  if (direction === 'to_adapter') return toAdapter(msg);
  if (direction === 'to_runtime') return toRuntime(msg, op);
  throw new Error(`direction must be one of ${DIRECTIONS.join(', ')}, got ${direction}`);
}

function toAdapter(msg) {
  if (Array.isArray(msg)) return out(false, 'batch', null, ['/ batches are not used'], 'bad_message');
  if (!isObject(msg)) return out(false, 'invalid', null, ['/ must be an object'], 'bad_message');
  const method = typeof msg.method === 'string' ? msg.method : null;
  const framing = check('jsonrpc/request.json', msg, '');
  if (framing.length) return out(false, 'invalid', method, framing, 'bad_message');
  if (method === 'hello') {
    const errors = check('hello/params.json', msg.params, '/params');
    return out(errors.length === 0, 'hello', method, errors, 'bad_args');
  }
  if (actionSchema(method)) {
    const { ok, errors } = validateParams(method, msg.params);
    return out(ok, 'action', method, errors, 'bad_args');
  }
  return out(false, 'unknown', method, [`/method ${method} is not an operation in v${VERSION}`], 'unknown_op');
}

function toRuntime(msg, op) {
  if (Array.isArray(msg)) return out(false, 'batch', null, ['/ batches are not used']);
  if (!isObject(msg)) return out(false, 'invalid', null, ['/ must be an object']);
  const method = typeof msg.method === 'string' ? msg.method : null;
  if ('method' in msg) {
    if ('id' in msg) return out(false, 'request', method, ['/ the adapter never sends requests']);
    const framing = check('jsonrpc/notification.json', msg, '');
    if (framing.length) return out(false, 'event', method, framing);
    const { ok, errors } = validateEvent(method, msg.params);
    return out(ok, 'event', method, errors);
  }
  if ('error' in msg) {
    const errors = check('jsonrpc/error.json', msg, '');
    return out(errors.length === 0, 'error', null, errors);
  }
  if ('result' in msg) {
    const framing = check('jsonrpc/response.json', msg, '');
    if (framing.length) return out(false, 'invalid', op ?? null, framing);
    const helloShaped = op === 'hello' || (op === undefined && isObject(msg.result) && !('status' in msg.result));
    if (helloShaped) {
      const errors = check('hello/result.json', msg.result, '/result');
      return out(errors.length === 0, 'hello_result', 'hello', errors);
    }
    const { ok, errors } = validateResult(op, msg.result);
    return out(ok, 'result', op ?? null, errors);
  }
  return out(false, 'invalid', null, ['/ is not a response, an error or a notification']);
}