import { readFileSync, readdirSync } from 'node:fs';
import { implementations } from './implementations.mjs';

const kinds = ['executors', 'graders', 'snapshots', 'capabilities'];
const expectedIds = ['parkour', 'blueprint', 'gauntlet', 'deep_dive', 'boat', 'kitchen',
  'spleef', 'cargo_hold', 'nightwatch', 'maze', 'blind_vault', 'wool'];
const fail = message => { throw new Error(`Invalid Colympics catalog: ${message}`); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim().length > 0;
function keys(value, required, label) {
  if (!object(value) || Object.keys(value).length !== required.length ||
      required.some(key => !Object.hasOwn(value, key))) fail(`${label} fields`);
}
function strings(value, label) {
  if (!Array.isArray(value) || !value.length || value.some(v => !text(v)) ||
      new Set(value).size !== value.length) fail(`${label} must be unique nonempty strings`);
}
function reference(registry, id, label) {
  if (!text(id) || !Object.hasOwn(registry, id)) fail(`dangling ${label}: ${id}`);
}

// Schema membership is vocabulary validation, not evidence of body support.
export function knownActs() {
  return new Set(readdirSync(new URL('../../spec/v0.1/ops/', import.meta.url))
    .filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)));
}
export function validateCatalog(catalog) {
  keys(catalog, ['schemaVersion', 'source', 'prerequisites', 'events'], 'catalog');
  if (catalog.schemaVersion !== 1) fail('schemaVersion');
  keys(catalog.source, ['repo', 'revision', 'catalog', 'timeLimit'], 'source');
  if (Object.values(catalog.source).some(v => !text(v)) ||
      !/^[a-f0-9]{40}$/.test(catalog.source.revision)) fail('source provenance');
  keys(catalog.prerequisites, kinds, 'prerequisites');
  for (const kind of kinds) {
    const registry = catalog.prerequisites[kind];
    if (!object(registry)) fail(`${kind} registry`);
    for (const [id, prerequisite] of Object.entries(registry)) {
      if (!/^[a-z][a-z0-9_]*$/.test(id)) fail(`${kind} id`);
      keys(prerequisite, ['missing'], `${kind}.${id}`);
      if (!text(prerequisite.missing)) fail(`${kind}.${id} missing reason`);
    }
  }
  if (!Array.isArray(catalog.events) || catalog.events.length !== 12) fail('expected exactly 12 events');
  const ids = new Set(), acts = knownActs();
  for (const event of catalog.events) {
    keys(event, ['id', 'brief', 'family', 'earning', 'timeLimitSeconds', 'requiredActs',
      'requiredCapabilities', 'executor', 'grader', 'snapshot'], 'event');
    if (!expectedIds.includes(event.id) || ids.has(event.id)) fail(`unknown/duplicate event ${event.id}`);
    ids.add(event.id);
    if (!text(event.brief) || !['builder_map', 'progressive'].includes(event.family)) fail(`${event.id} definition`);
    keys(event.earning, ['XP', 'Glory', 'Discovery', 'Connection', 'Wealth'], `${event.id} earning`);
    if (Object.values(event.earning).some(v => !text(v))) fail(`${event.id} earning text`);
    if (!Number.isSafeInteger(event.timeLimitSeconds) || event.timeLimitSeconds <= 0) fail(`${event.id} time limit`);
    strings(event.requiredActs, `${event.id} acts`);
    for (const act of event.requiredActs) if (!acts.has(act)) fail(`unknown act ${act}`);
    strings(event.requiredCapabilities, `${event.id} capabilities`);
    for (const cap of event.requiredCapabilities) reference(catalog.prerequisites.capabilities, cap, 'capability');
    for (const [field, kind] of [['executor', 'executors'], ['grader', 'graders'], ['snapshot', 'snapshots']]) {
      reference(catalog.prerequisites[kind], event[field], field);
    }
  }
  return catalog;
}
export function loadCatalog() {
  return validateCatalog(JSON.parse(readFileSync(new URL('./events.json', import.meta.url), 'utf8')));
}

// Bindings are deliberately code-owned. Future integration must supply real executors,
// independent graders and verified reset functions, plus qualified capability probes.
// No CLI flags or catalog fields can promote an entry to runnable.
export function listEvents(catalog, bindings = implementations) {
  validateCatalog(catalog);
  keys(bindings, kinds, 'implementation bindings');
  for (const kind of kinds) {
    if (!object(bindings[kind])) fail(`${kind} bindings`);
    for (const [id, binding] of Object.entries(bindings[kind])) {
      reference(catalog.prerequisites[kind], id, `${kind} implementation`);
      if (typeof binding !== 'function') fail(`${kind}.${id} must be implemented code`);
    }
  }
  return catalog.events.map(event => {
    const missing = [];
    const needs = [['executors', event.executor], ['graders', event.grader], ['snapshots', event.snapshot],
      ...event.requiredCapabilities.map(cap => ['capabilities', cap])];
    for (const [kind, id] of needs) {
      if (!Object.hasOwn(bindings[kind], id)) missing.push(catalog.prerequisites[kind][id].missing);
    }
    // An act schema is not an advertised/qualified capability. No current executor
    // provides a body profile, so enumerate this independently of the vocabulary.
    const executor = bindings.executors[event.executor];
    const supported = executor?.supportedActs;
    for (const act of event.requiredActs) {
      if (!(supported instanceof Set) || !supported.has(act)) missing.push(`Executor body capability ${act} is not qualified`);
    }
    return { ...event, status: missing.length ? 'deferred' : 'runnable', missing };
  });
}
