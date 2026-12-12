import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,statSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// Permanent guard: the AIDE Harness V4 stack and the old `aide-command-deck`
// example name were purged. They must not return to active source files.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SELF = 'driver/test/anti-aide-guard.test.mjs';
const FORBIDDEN = [
  ['@softmax-universe/aide', /@softmax-universe\/aide(?![\w-])/i],
  ['aide2', /aide2/i],
  ['aide-v4', /aide-v4/i],
  ['refs/heads/speaker', /refs\/heads\/speaker/i],
  ['aide-command-deck', /aide-command-deck/i],
];
// Historical narrative, not active source.
const HISTORICAL = [/^docs\//, /^\.repopt\/notes\//, /^\.repopt\/pop-quiz\.jsonl$/];
// The published AIDE SDK is still the real transport of the per-owner cogent
// gateway. Only these files may name that package; nothing else may.
const SDK_USERS = new Set([
  'connector/gateway/cogent.mjs',
  'connector/gateway/gateway.mjs',
  'connector/gateway/episode.test.mjs',
  'connector/package.json',
  'connector/package-lock.json',
  'scripts/test-pack-connector.mjs',
  'driver/test-support/send-site-census/connector.json',
]);

// The smoke audit deliberately lists stale UI strings it must reject in the
// rendered Flightdeck, including the old speaker ref. Those literals are the
// denylist, not live usage.
const STALE_UI_DENYLIST = new Set([
  'scripts/smoke-coglet/audit.mjs',
  'scripts/smoke-coglet/audit.test.mjs',
]);

function activeFiles() {
  const out = execFileSync('git', ['ls-files', '-z'], {cwd: root, maxBuffer: 64 * 1024 * 1024}).toString('utf8');
  return out.split('\0').filter(Boolean).filter(file => file !== SELF && !HISTORICAL.some(re => re.test(file)));
}

test('active source files do not reintroduce purged AIDE V4 names', () => {
  const hits = [];
  for (const file of activeFiles()) {
    let bytes;
    try {
      if (!statSync(resolve(root, file)).isFile()) continue;
      bytes = readFileSync(resolve(root, file));
    } catch { continue; }
    if (bytes.includes(0)) continue;
    const text = bytes.toString('utf8');
    for (const [name, re] of FORBIDDEN) {
      if (name === '@softmax-universe/aide' && SDK_USERS.has(file)) continue;
      if (name === 'refs/heads/speaker' && STALE_UI_DENYLIST.has(file)) continue;
      if (re.test(text)) hits.push(`${file}: ${name}`);
    }
  }
  assert.deepEqual(hits, [], `forbidden AIDE V4 names in active source:\n${hits.join('\n')}`);
});

test('guard exempts only files that still exist', () => {
  const tracked = new Set(activeFiles());
  for (const file of [...SDK_USERS, ...STALE_UI_DENYLIST]) assert.ok(tracked.has(file), `stale SDK_USERS entry: ${file}`);
});

test('examples/aide-command-deck stays renamed', () => {
  const tracked = execFileSync('git', ['ls-files', 'examples'], {cwd: root}).toString('utf8').split('\n');
  assert.ok(tracked.some(file => file.startsWith('examples/flightdeck/')));
  assert.ok(!tracked.some(file => /aide-command-deck/i.test(file)));
});
