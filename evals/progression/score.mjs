// ObtainDiamond ladder scorer (offline). Rungs unlock from RCON evidence only, never from a mind's own report.
import { readFileSync } from 'node:fs';

const doc = JSON.parse(readFileSync(new URL('./achievements.json', import.meta.url), 'utf8'));
export const RUNGS = Object.freeze(doc.rungs.map(r => Object.freeze({ ...r, checks: Object.freeze([...r.checks]) })));
export const RUNG_IDS = Object.freeze(RUNGS.map(r => r.id));
export const PASS_PATTERN = new RegExp(doc.passPattern);
const BODY = /^[A-Za-z0-9_-]{1,40}$/;
const isTick = v => Number.isSafeInteger(v) && v >= 0;

if (RUNGS.length !== 11 || RUNGS.some((r, i) => r.index !== i) || new Set(RUNG_IDS).size !== 11) {
  throw new Error('achievements.json must list 11 uniquely named rungs in index order');
}

export function rconCommand(check, body) {
  if (!BODY.test(body ?? '')) throw new TypeError('body must be a player name or UUID (letters, digits, _ and -)');
  return doc.commandTemplate.replace('{body}', body).replace('{item}', check);
}

export function rungCommands(rung, body) {
  const r = RUNGS.find(x => x.id === rung);
  return r ? r.checks.map(c => rconCommand(c, body)) : [];
}

// Pure: evidence = [{rung, tick, command, response}] taken from RCON. Returns the episode result.
export function scoreEpisode({ maxTicks, body, reported = [], evidence = [] }) {
  if (!Number.isSafeInteger(maxTicks) || maxTicks <= 0) throw new TypeError('maxTicks must be a positive integer');
  if (!Array.isArray(evidence) || !Array.isArray(reported)) throw new TypeError('evidence and reported must be arrays');
  const milestoneTick = Array(RUNGS.length).fill(null);
  const rcon = Array(RUNGS.length).fill(null);
  const rejectedEvidence = [];
  for (const e of evidence) {
    if (!e || typeof e !== 'object') throw new TypeError('evidence rows must be objects');
    const i = RUNG_IDS.indexOf(e.rung);
    const reject = reason => rejectedEvidence.push({ rung: e.rung, tick: e.tick, reason });
    if (i < 0) { reject('unknown rung'); continue; }
    if (!isTick(e.tick)) { reject('invalid tick'); continue; }
    if (!rungCommands(e.rung, body).includes(e.command)) { reject('command is not a check for this rung and body'); continue; }
    if (typeof e.response !== 'string' || !PASS_PATTERN.test(e.response)) { reject('RCON did not report a pass'); continue; }
    if (milestoneTick[i] === null || e.tick < milestoneTick[i]) {
      milestoneTick[i] = e.tick;
      rcon[i] = { command: e.command, response: e.response };
    }
  }
  const unlocked = RUNG_IDS.filter((_, i) => milestoneTick[i] !== null);
  const rungSum = RUNGS.reduce((s, _, i) => s + (milestoneTick[i] !== null ? 2 ** i : 0), 0);
  const deepestRung = unlocked.length ? RUNG_IDS.indexOf(unlocked.at(-1)) : -1;
  const deepestTick = deepestRung < 0 ? null : milestoneTick[deepestRung];
  const tickTerm = deepestTick === null ? 0 : Math.max(0, maxTicks - deepestTick);
  const unverifiedReported = [...new Set(reported)].filter(r => !unlocked.includes(r));
  return {
    score: 1000 * rungSum + tickTerm, rungSum, unlocked, deepestRung, deepestTick,
    milestoneTick, rcon, unverifiedReported, rejectedEvidence,
  };
}

// Authoritative ranking: more ladder first (rungSum), then earlier deepest tick. Negative when a is better.
// Raw `score` follows the same order only while maxTicks < 1000; rank with this function, not by raw score.
export function compareEpisodes(a, b) {
  if (a.rungSum !== b.rungSum) return b.rungSum - a.rungSum;
  return (a.deepestTick ?? 0) - (b.deepestTick ?? 0);
}
export const rankEpisodes = results => [...results].sort(compareEpisodes);
