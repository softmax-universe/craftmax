#!/usr/bin/env node
// Usage: node evals/arenas/report.mjs <result.json>... --html <out.html>
// Offline reporting leaf: validates persisted arena results (strict, fail-closed) and
// renders them. It never recomputes, caps, or upgrades a score and never touches the network.
//
// Result schema v1 (one JSON object per file):
//   {version:1, task:string, reward:number[0,1]|null, subRewards:{name:number[0,1]|null},
//    owner?:string, splits?:[{milestone:string, tick:int>=0|null}],
//    chat?:{coordinateLeaks:int>=0|null, internalIdLeaks:int>=0|null, messages?:[{speaker,text}]}}
// null means "recorded as unknown"; an omitted optional section means "absent".
import { readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { renderReport } from './report-render.mjs';
import { parseStrictJson } from './strict-json.mjs';

const identity = path => { try { const s = statSync(path); return `${s.dev}:${s.ino}`; } catch { return null; } };

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
function fields(value, required, optional, where) {
  if (!isObject(value)) throw new Error(`${where}: expected object`);
  for (const k of required) if (!Object.hasOwn(value, k)) throw new Error(`${where}: missing ${k}`);
  for (const k of Object.keys(value)) {
    if (!required.includes(k) && !optional.includes(k)) throw new Error(`${where}: unexpected field ${k}`);
  }
}
const str = (v, where) => {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${where}: expected non-empty string`);
  return v;
};
const score = (v, where) => {
  if (v === null) return v;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) throw new Error(`${where}: expected number in [0,1] or null`);
  return v;
};
const count = (v, where) => {
  if (v === null) return v;
  if (!Number.isSafeInteger(v) || v < 0) throw new Error(`${where}: expected non-negative integer or null`);
  return v;
};

/** Validate one persisted result without altering any value. Throws on malformed input. */
export function validateResult(result, where = 'result') {
  fields(result, ['version', 'task', 'reward', 'subRewards'], ['owner', 'splits', 'chat'], where);
  if (result.version !== 1) throw new Error(`${where}: unsupported version`);
  str(result.task, `${where}.task`);
  score(result.reward, `${where}.reward`);
  if (result.owner !== undefined) str(result.owner, `${where}.owner`);
  if (!isObject(result.subRewards)) throw new Error(`${where}.subRewards: expected object`);
  for (const [k, v] of Object.entries(result.subRewards)) score(v, `${where}.subRewards.${k}`);
  if (result.splits !== undefined) {
    if (!Array.isArray(result.splits)) throw new Error(`${where}.splits: expected array`);
    const seen = new Set();
    result.splits.forEach((s, i) => {
      fields(s, ['milestone', 'tick'], [], `${where}.splits[${i}]`);
      if (seen.has(str(s.milestone, `${where}.splits[${i}].milestone`))) throw new Error(`${where}.splits: duplicate milestone ${s.milestone}`);
      seen.add(s.milestone);
      count(s.tick, `${where}.splits[${i}].tick`);
    });
  }
  if (result.chat !== undefined) {
    const chat = result.chat;
    fields(chat, ['coordinateLeaks', 'internalIdLeaks'], ['messages'], `${where}.chat`);
    count(chat.coordinateLeaks, `${where}.chat.coordinateLeaks`);
    count(chat.internalIdLeaks, `${where}.chat.internalIdLeaks`);
    if (chat.messages !== undefined) {
      if (!Array.isArray(chat.messages)) throw new Error(`${where}.chat.messages: expected array`);
      chat.messages.forEach((m, i) => {
        fields(m, ['speaker', 'text'], [], `${where}.chat.messages[${i}]`);
        str(m.speaker, `${where}.chat.messages[${i}].speaker`);
        if (typeof m.text !== 'string') throw new Error(`${where}.chat.messages[${i}].text: expected string`);
      });
    }
  }
  return result;
}

export function parseArgs(argv) {
  const files = [];
  let html;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--html') {
      if (html !== undefined || i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error('--html requires exactly one output path');
      html = argv[++i];
    } else if (argv[i].startsWith('--')) throw new Error(`Unknown option ${argv[i]}`);
    else files.push(argv[i]);
  }
  if (!files.length) throw new Error('Usage: report.mjs <result.json>... --html <out.html>');
  if (html === undefined) throw new Error('--html <out.html> is required');
  if (files.some(f => resolve(f) === resolve(html))) throw new Error('--html path must not be an input file');
  return { files, html };
}

export function loadCards(files) {
  return files.map(file => {
    let parsed;
    try { parsed = parseStrictJson(new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file))); } catch (e) { throw new Error(`${file}: ${e.message}`); }
    try { return { file, result: validateResult(parsed) }; } catch (e) { throw new Error(`${file}: ${e.message}`); }
  });
}

export function main(argv) {
  const { files, html } = parseArgs(argv);
  const out = identity(html);
  if (out !== null && files.some(f => identity(f) === out)) throw new Error('--html path aliases an input file (symlink/hardlink)');
  const cards = loadCards(files); // validate everything before writing anything
  writeFileSync(html, renderReport(cards));
  return `Wrote ${html} (${cards.length} scorecard${cards.length === 1 ? '' : 's'})`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try { console.log(main(process.argv.slice(2))); } catch (e) { console.error(`error: ${e.message}`); process.exitCode = 1; }
}
