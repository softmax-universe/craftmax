import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv2020Module from 'ajv/dist/2020.js';
import { SPEC_DIR, schemas } from '../src/schema.mjs';

const Ajv2020 = Ajv2020Module.default ?? Ajv2020Module;
const ajv = new Ajv2020({ strict: true, allErrors: true });
for (const s of schemas.values()) ajv.addSchema(s);
const ID = 'https://softmax.com/craftmax/spec/v0.1/link/';
const table = JSON.parse(readFileSync(join(SPEC_DIR, 'link/codes.json'), 'utf8'));
const ref = (file, pointer = '') => ajv.getSchema(`${ID}${file}${pointer}`);
const split = (s) => s.split(/(?=#)/);

// The schema for one example, by route and kind.
function schemaFor({ route, kind }) {
  if (kind === 'error') return ref('error.json');
  if (route === 'POST /v1/link/status') return ref('status.json', `#/$defs/${kind}`);
  if (route === 'PUT /v1/link') return ref('link.json', `#/$defs/put_${kind}`);
  if (route === 'DELETE /v1/link' && kind === 'response') return ref('link.json', '#/$defs/delete_response');
  throw new Error(`no schema for ${route} ${kind}`);
}

const load = (group) => readdirSync(join(SPEC_DIR, 'examples/link', group)).sort()
  .map((file) => ({ file, ...JSON.parse(readFileSync(join(SPEC_DIR, 'examples/link', group, file), 'utf8')) }));
const valid = load('valid'), invalid = load('invalid');

test('link schemas are registered and compile', () => {
  for (const f of ['status.json', 'link.json', 'error.json']) assert.ok(schemas.has(`link/${f}`), f);
  for (const p of ['status.json#/$defs/request', 'status.json#/$defs/response', 'link.json#/$defs/put_request',
    'link.json#/$defs/put_response', 'link.json#/$defs/delete_response', 'error.json']) assert.ok(ref(...split(p)), p);
});

for (const ex of valid) test(`link valid/${ex.file} validates`, () => {
  const check = schemaFor(ex);
  assert.ok(check(ex.message), JSON.stringify(check.errors));
  if (ex.kind === 'error') assert.equal(ex.http_status, table.errors[ex.message.error].http_status);
  if (ex.kind === 'response') assert.equal(ex.http_status, 200);
});

for (const ex of invalid) test(`link invalid/${ex.file} is refused`, () => {
  assert.equal(schemaFor(ex)(ex.message), false, ex.why);
});

test('link examples cover every route, shape and error code', () => {
  const has = (pred) => valid.some(pred);
  for (const route of Object.keys(table.routes)) {
    if (route !== 'DELETE /v1/link') assert.ok(has((e) => e.route === route && e.kind === 'request'), `${route} request`);
    assert.ok(has((e) => e.route === route && e.kind === 'response'), `${route} response`);
    assert.ok(invalid.some((e) => e.route === route), `${route} invalid`);
  }
  for (const code of Object.keys(table.errors)) assert.ok(has((e) => e.kind === 'error' && e.message.error === code), `error ${code}`);
  for (const cogent of schemas.get('link/status.json').$defs.response.properties.cogent.enum)
    assert.ok(has((e) => e.message.cogent === cogent), `cogent ${cogent}`);
  assert.ok(has((e) => e.message.undelivered_code), 'undelivered_code');
  assert.ok(has((e) => e.message.known), 'known');
});

test('link error table matches the error schema and routes only cite listed codes', () => {
  assert.deepEqual(Object.keys(table.errors).sort(), [...schemas.get('link/error.json').properties.error.enum].sort());
  for (const [route, r] of Object.entries(table.routes)) {
    assert.ok(['none', 'bearer'].includes(r.auth), route);
    for (const code of r.errors) assert.ok(table.errors[code], `${route} cites ${code}`);
    for (const s of r.schemas) assert.ok(ref(...split(s)), s);
  }
  assert.equal(table.routes['POST /v1/link/status'].auth, 'none', 'status carries no credential');
});

test('link examples never hold a credential-shaped field', () => {
  for (const ex of valid) assert.ok(!('token' in ex.message) && !('authorization' in ex.message), ex.file);
});
