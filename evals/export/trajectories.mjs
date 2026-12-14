#!/usr/bin/env node
// Offline, explicit-provenance session export. No runtime/model dependencies.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function object(value, keys, where) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).some(k => !keys.includes(k))
      || keys.some(k => !Object.hasOwn(value, k))) {
    throw new Error(`Invalid ${where} fields`);
  }
}
function text(value, where) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing ${where}`);
  return value;
}
function known(value, where) {
  text(value, where);
  if (/^(unknown|private|unspecified|n\/a|null|none)$/i.test(value.trim())) {
    throw new Error(`Unknown ${where}`);
  }
  return value;
}
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;

/** Validate all inputs before returning any output; one session is one whole game. */
export function exportTrajectories(sessions, { validationFraction = 0.2 } = {}) {
  if (!Array.isArray(sessions) || !sessions.length) throw new Error('Expected nonempty sessions array');
  if (!Number.isFinite(validationFraction) || validationFraction < 0 || validationFraction > 1) {
    throw new Error('validationFraction must be between 0 and 1');
  }
  const seen = new Set();
  const games = sessions.map(session => {
    object(session, ['version', 'seed', 'runId', 'sourceRevision', 'model', 'provenance', 'decisions'], 'session');
    if (session.version !== 1) throw new Error('Unsupported session version');
    const seed = text(session.seed, 'seed');
    const runId = known(session.runId, 'runId');
    const sourceRevision = known(session.sourceRevision, 'sourceRevision');
    object(session.model, ['provider', 'name', 'revision'], 'model');
    const model = Object.fromEntries(Object.entries(session.model).map(([k, v]) => [k, known(v, `model.${k}`)]));
    object(session.provenance, ['source', 'visibility', 'realPlayers'], 'provenance');
    const p = session.provenance;
    if (!['eval', 'fixture'].includes(p.source) || p.visibility !== 'public' || p.realPlayers !== false) {
      throw new Error('Refusing non-public, real-player or unknown provenance');
    }
    // Tuple encoding prevents delimiter collisions. Model/revision never affect the split.
    const gameId = JSON.stringify([seed, runId]);
    if (seen.has(gameId)) throw new Error('Duplicate game: supply one whole session per seed/runId');
    seen.add(gameId);
    if (!Array.isArray(session.decisions) || !session.decisions.length) throw new Error('Missing decisions');
    const messages = [];
    for (const decision of session.decisions) {
      object(decision, ['bodyObservation', 'mindSent', 'disposition'], 'decision');
      text(decision.bodyObservation, 'bodyObservation');
      text(decision.mindSent, 'mindSent');
      if (!['accepted', 'rejected', 'capped', 'repaired'].includes(decision.disposition)) {
        throw new Error('Unknown decision disposition');
      }
      messages.push({ role: 'user', content: decision.bodyObservation });
      if (decision.disposition === 'accepted') {
        messages.push({ role: 'assistant', content: decision.mindSent });
      } else {
        // Never represent unsafe plans as assistant messages, even with a loss mask.
        messages.push({ role: 'user', content: JSON.stringify({
          contextOnly: true, disposition: decision.disposition, mindSent: decision.mindSent,
        }) });
      }
    }
    const bucket = createHash('sha256').update(gameId).digest().readUInt32BE(0) / 2 ** 32;
    return {
      gameId, seed, runId, sourceRevision, model: { provider: model.provider, name: model.name, revision: model.revision },
      provenance: { source: p.source, visibility: p.visibility, realPlayers: p.realPlayers },
      split: bucket < validationFraction ? 'val' : 'train', messages,
    };
  }).sort((a, b) => compare(a.gameId, b.gameId));
  return {
    version: 1, splitPolicy: { key: ['seed', 'runId'], hash: 'sha256-first-u32-be', validationFraction },
    train: games.filter(g => g.split === 'train'), val: games.filter(g => g.split === 'val'),
  };
}

function main(args) {
  if (args.length < 2 || args.length > 3) throw new Error('Usage: node evals/export/trajectories.mjs INPUT.json OUTPUT.json [validationFraction]');
  if (resolve(args[0]) === resolve(args[1])) throw new Error('Input and output must differ');
  const sessions = JSON.parse(readFileSync(args[0], 'utf8'));
  const result = exportTrajectories(sessions, args.length === 3 ? { validationFraction: Number(args[2]) } : {});
  // Exclusive creation: invalid input never writes output; never overwrite prior exports.
  writeFileSync(args[1], `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error(`Trajectory export failed: ${error.message}`); process.exitCode = 1; }
}
