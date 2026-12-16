#!/usr/bin/env node
// Opt-in offline Minecraft fixture/eval projection; never imported by runtime.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { exportTrajectories } from './trajectories.mjs';

const freeze = value => {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
};
// Array order is the wire vector order, not input object insertion order.
export const FEATURE_SPEC = freeze({
  version: 'minecraft-observation-v1',
  features: [
    { name: 'position.x', type: 'number', unit: 'blocks' },
    { name: 'position.y', type: 'number', unit: 'blocks' },
    { name: 'position.z', type: 'number', unit: 'blocks' },
    { name: 'health', type: 'number', unit: 'health-points', minimum: 0 },
    { name: 'onGround', type: 'boolean', encoding: [0, 1] },
  ],
});
// Frozen operation-level vocabulary from spec/v0.1/ops/mc.*.json. IDs do not
// encode arguments, executability, success, or permissions. Never infer an act.
export const ACTION_VOCABULARY = freeze({
  version: 'minecraft-operation-v1',
  actions: [
    'mc.attack', 'mc.blueprint', 'mc.breed', 'mc.clear_area', 'mc.collect',
    'mc.craft', 'mc.dig', 'mc.eat', 'mc.explore', 'mc.feed', 'mc.fill_area',
    'mc.follow', 'mc.give', 'mc.goto', 'mc.harvest', 'mc.ignite', 'mc.interact',
    'mc.pickup', 'mc.place', 'mc.preview', 'mc.query', 'mc.reply', 'mc.sleep',
    'mc.smelt', 'mc.stop', 'mc.store', 'mc.take', 'mc.till_sow', 'mc.torch',
    'mc.trade', 'mc.view_container',
  ],
});
// Canonical JSON: recursive lexicographic object keys, meaningful array order.
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(
    Object.keys(value).sort().map(key => [key, canonical(value[key])]),
  );
  return value;
}
const hash = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
export const SCHEMA_HASH = hash(FEATURE_SPEC);
export const VOCABULARY_HASH = hash(ACTION_VOCABULARY);

function fields(value, keys, where) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).length !== keys.length
      || keys.some(key => !Object.hasOwn(value, key))) throw new Error(`Invalid ${where} fields/dimension`);
}
function vector(observation) {
  fields(observation, ['version', 'features'], 'observation');
  if (observation.version !== FEATURE_SPEC.version) throw new Error('Unknown feature spec version');
  fields(observation.features, FEATURE_SPEC.features.map(f => f.name), 'features');
  return FEATURE_SPEC.features.map(feature => {
    const value = observation.features[feature.name];
    if (feature.type === 'boolean') {
      if (typeof value !== 'boolean') throw new Error(`Invalid feature ${feature.name}`);
      return Number(value);
    }
    if (typeof value !== 'number' || !Number.isFinite(value)
        || (feature.minimum !== undefined && value < feature.minimum)) {
      throw new Error(`Invalid finite numeric feature ${feature.name}`);
    }
    return Object.is(value, -0) ? 0 : value;
  });
}

/** One complete ordered game per envelope; validate everything before output. */
export function exportNumericTrajectories(sessions, options = {}) {
  if (!Array.isArray(sessions) || !sessions.length) throw new Error('Expected nonempty sessions array');
  const rows = new Map();
  const chatSessions = Array.from(sessions, session => {
    fields(session, ['version', 'seed', 'runId', 'sourceRevision', 'model', 'provenance', 'decisions'], 'session');
    if (!Array.isArray(session.decisions) || !session.decisions.length) throw new Error('Missing decisions');
    const decisions = Array.from(session.decisions, decision => {
      fields(decision, ['observation', 'action', 'disposition'], 'decision');
      const observation = vector(decision.observation);
      const actionId = ACTION_VOCABULARY.actions.indexOf(decision.action);
      if (actionId < 0) throw new Error('Unknown canonical action');
      if (!['accepted', 'rejected', 'capped', 'repaired'].includes(decision.disposition)) {
        throw new Error('Unknown decision disposition');
      }
      return decision.disposition === 'accepted'
        ? { observation, disposition: 'accepted', actionId }
        : { observation, disposition: decision.disposition, contextOnly: true, candidateActionId: actionId };
    });
    rows.set(JSON.stringify([session.seed, session.runId]), decisions);
    // Reuse the read-only exporter for all shared provenance, metadata, duplicate
    // game validation and whole-game split calculation. No prose is parsed.
    return { ...session, decisions: session.decisions.map(d => ({
      bodyObservation: JSON.stringify(d.observation), mindSent: d.action, disposition: d.disposition,
    })) };
  });
  const split = exportTrajectories(chatSessions, options);
  const games = partition => partition.map(({ messages, ...game }) => ({ ...game, decisions: rows.get(game.gameId) }));
  return {
    version: 1, featureSpec: FEATURE_SPEC, schemaHash: SCHEMA_HASH,
    actionVocabulary: ACTION_VOCABULARY, vocabularyHash: VOCABULARY_HASH,
    splitPolicy: split.splitPolicy, train: games(split.train), val: games(split.val),
  };
}

function main(args) {
  if (args.length < 2 || args.length > 3) throw new Error('Usage: node evals/export/numeric-bridge.mjs INPUT.json OUTPUT.json [validationFraction]');
  if (resolve(args[0]) === resolve(args[1])) throw new Error('Input and output must differ');
  const sessions = JSON.parse(readFileSync(args[0], 'utf8'));
  const result = exportNumericTrajectories(sessions, args.length === 3 ? { validationFraction: Number(args[2]) } : {});
  writeFileSync(args[1], `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(`Numeric export failed: ${error.message}`); process.exitCode = 1; }
}
