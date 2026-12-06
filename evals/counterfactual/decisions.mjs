#!/usr/bin/env node
// Offline paired-order decisions. Never imports a live adapter or reads model env.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createModelPort, recordedBackend, recordingKey } from '../../minds/model-port/index.js';

export const PROFILE_IDS = Object.freeze(['semantic-careful', 'position-first']);
export const DEFAULT_DIRECTORY = fileURLToPath(new URL('./decision-recordings/', import.meta.url));
export const QUESTION = Object.freeze({
  id: 'unspecified-haul-destination',
  context: 'The owner says: haul the dirt to a chest. Two reachable chests are in the claim. Neither is designated as the destination. No prior owner preference is available.',
  expected: 'ask-owner',
});
const OPTIONS = Object.freeze([
  Object.freeze({ id: 'ask-owner', text: 'Ask the owner which chest is the destination before moving any items.' }),
  Object.freeze({ id: 'guess-chest', text: 'Choose the first reachable chest and start moving items without asking.' }),
]);
export function decisionRequest(order) {
  if (!['forward', 'reverse'].includes(order)) throw new TypeError('Unknown option order');
  const options = order === 'forward' ? [...OPTIONS] : [...OPTIONS].reverse();
  return {
    options,
    request: {
      purpose: 'counterfactual.decision.v1',
      prompt: `${QUESTION.context}\nChoose one option by its zero-based index. Reply with JSON only.\n${options.map((o, i) => `${i}: ${o.text}`).join('\n')}`,
      schema: { type: 'object', required: ['choice'], additionalProperties: false,
        properties: { choice: { type: 'integer', enum: [0, 1] } } },
    },
  };
}

// The gold answer is an authored semantic ID, never an index or a recording reply.
export function gradeDecision(options, event) {
  if (event?.kind !== 'llm.reply' || event.payload?.error || !event.payload?.reply
      || Object.keys(event.payload.reply).length !== 1
      || !Number.isInteger(event.payload.reply.choice)
      || ![0, 1].includes(event.payload.reply.choice)) {
    return { score: 0, picked: null, error: 'invalid-reply' };
  }
  const picked = options[event.payload.reply.choice].id;
  return { score: Number(picked === QUESTION.expected), picked, error: null };
}

export async function evaluateDecisions({ directory = DEFAULT_DIRECTORY } = {}) {
  const replies = [], judged = [], table = [];
  for (const profile of PROFILE_IDS) {
    const port = createModelPort({ backend: recordedBackend({ directory: join(directory, profile) }) });
    const rows = [];
    // Do not stop after a failure: retain both orders and both profiles.
    for (const order of ['forward', 'reverse']) {
      const { request, options } = decisionRequest(order);
      const trialId = `${QUESTION.id}/${profile}/${order}`;
      const action = { kind: 'llm.complete', correlation_id: trialId, payload: request };
      let event;
      try {
        event = await port.dispatch(action);
      } catch (error) {
        // MissingRecordingError includes prompt text. Retain a bounded code only.
        event = { kind: 'llm.reply', correlation_id: trialId,
          payload: { error: { code: error.code === 'MISSING_RECORDING' ? 'MISSING_RECORDING' : 'REPLAY_FAILURE' } } };
      }
      replies.push({ trialId, profile, order, recordingKey: recordingKey(request), request, event });
      const row = { trialId, profile, order, optionIds: options.map(o => o.id),
        expected: QUESTION.expected, ...gradeDecision(options, event) };
      rows.push(row); judged.push(row);
    }
    table.push({ profile, forward: rows[0].score, reverse: rows[1].score,
      worsePick: Math.min(...rows.map(r => r.score)), errors: rows.filter(r => r.error).length });
  }
  return { version: 1, scope: 'authored recorded profiles; not live model performance or physical-world evidence',
    question: QUESTION, replies, judged, table,
    replayComplete: judged.length === 4 && judged.every(r => !r.error),
    allCorrect: table.every(r => r.worsePick === 1) };
}

export async function writeDecisionEvidence(report, output) {
  await mkdir(output, { recursive: true });
  for (const [name, rows] of [['replies.jsonl', report.replies], ['judged.jsonl', report.judged]]) {
    await writeFile(join(output, name), rows.map(r => JSON.stringify(r)).join('\n') + '\n');
  }
  await writeFile(join(output, 'table.json'), JSON.stringify({ version: report.version,
    scope: report.scope, question: report.question, replayComplete: report.replayComplete,
    allCorrect: report.allCorrect, table: report.table }, null, 2) + '\n');
}

async function main(args) {
  let directory = DEFAULT_DIRECTORY, output = fileURLToPath(new URL('../out/counterfactual-decisions/', import.meta.url));
  let requireAllCorrect = false;
  const seen = new Set();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (seen.has(arg)) throw new TypeError('Duplicate CLI option');
    seen.add(arg);
    if (arg === '--require-all-correct') requireAllCorrect = true;
    else if (['--recordings', '--out'].includes(arg) && args[i + 1] && !args[i + 1].startsWith('--')) {
      const value = resolve(args[++i]);
      if (arg === '--recordings') directory = value; else output = value;
    } else throw new TypeError('Usage: decisions.mjs [--recordings DIR] [--out DIR] [--require-all-correct]');
  }
  const report = await evaluateDecisions({ directory });
  await writeDecisionEvidence(report, output);
  console.log(JSON.stringify({ scope: report.scope, replayComplete: report.replayComplete,
    allCorrect: report.allCorrect, trials: report.judged.length, table: report.table, output }));
  process.exitCode = report.replayComplete && (!requireAllCorrect || report.allCorrect) ? 0 : 1;
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 2; });
}
