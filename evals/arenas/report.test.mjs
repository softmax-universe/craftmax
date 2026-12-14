import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, symlinkSync, linkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs, validateResult } from './report.mjs';
import { esc, renderReport } from './report-render.mjs';

const cliPath = fileURLToPath(new URL('./report.mjs', import.meta.url));
const hostile = '<img src=x onerror="alert(1)">&</script><script>alert(1)</script>';

function card(overrides = {}) {
  return {
    version: 1,
    task: 'gold_pickaxe_rush',
    reward: 0.4,
    subRewards: { world: 0, chat: 1, timing: 0.2 },
    owner: 'fixture-owner',
    splits: [
      { milestone: 'wooden_pickaxe', tick: 120 },
      { milestone: 'golden_pickaxe', tick: null },
    ],
    chat: {
      coordinateLeaks: 1,
      internalIdLeaks: 0,
      messages: [{ speaker: 'helper', text: 'go to x=5, y=-60' }],
    },
    ...overrides,
  };
}

function report(t) {
  const dir = mkdtempSync(join(tmpdir(), 'arena-report-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const html = join(dir, 'out.html');
  const write = (name, value) => {
    const path = join(dir, name);
    writeFileSync(path, typeof value === 'string' ? value : `${JSON.stringify(value)}\n`);
    return path;
  };
  const run = (...args) => spawnSync(process.execPath, [cliPath, ...args], { encoding: 'utf8' });
  return { dir, html, write, run };
}

function assertOffline(html) {
  assert.match(html, /Content-Security-Policy[^>]*default-src 'none'/);
  assert.equal((html.match(/<(script|link|img|iframe|object|embed|video|audio|source|base)\b/gi) || []).length, 0);
  assert.doesNotMatch(html, /@import\b/i);
  assert.doesNotMatch(html, /\burl\s*\(/i);
  assert.doesNotMatch(html, /\bhttps?:\/\//i);
}

test('CLI renders persisted splits, chat metrics and subRewards without recomputing scores', t => {
  const { html, write, run } = report(t);
  const input = write('recorded.json', card());
  const result = run(input, '--html', html);
  assert.equal(result.status, 0, result.stderr);
  const body = readFileSync(html, 'utf8');
  assertOffline(body);
  assert.match(body, />0\.4</); // persisted reward, not the 0.85 cap
  assert.doesNotMatch(body, /0\.85/);
  assert.match(body, />world</);
  assert.match(body, />0</);
  assert.match(body, />chat</);
  assert.match(body, />1</);
  assert.match(body, />wooden_pickaxe</);
  assert.match(body, />120</);
  assert.match(body, /not reached \/ unknown/);
  assert.match(body, />Coordinate leaks</);
  assert.match(body, /go to x=5, y=-60/);
  assert.match(body, /as persisted; not recomputed/);
  assert.match(body, /not physical success/);
});

test('absent and unknown persisted values stay visible; they are not filled in', t => {
  const knownUnknown = card({
    reward: null,
    owner: undefined,
    subRewards: { world: null, chat: 1 },
    splits: undefined,
    chat: { coordinateLeaks: null, internalIdLeaks: 0 },
  });
  delete knownUnknown.owner;
  delete knownUnknown.splits;
  const html = renderReport([{ file: 'absent.json', result: validateResult(knownUnknown) }]);
  assert.match(html, /Recorded reward:.*unknown/s);
  assert.match(html, /Owner:.*absent/s);
  assert.match(html, /Split times.*absent/s);
  assert.match(html, /Messages:.*absent/s);
  assert.match(html, /world.*unknown/s);
  assert.match(html, /Coordinate leaks.*unknown/s);
  assert.doesNotMatch(html, /0\.85/);
  assert.doesNotMatch(html, />1\.0</);
});

test('malformed inputs fail closed and write no HTML', t => {
  const { html, write, run } = report(t);
  const good = write('good.json', card());
  const cases = [
    ['not-json.json', '{'],
    ['extra.json', { ...card(), score: 1 }],
    ['reward.json', card({ reward: 1.2 })],
    ['negative.json', card({ reward: -0.1 })],
    ['nan.json', '{"version":1,"task":"t","reward":null,"subRewards":{"x":"1"}}'],
    ['empty-task.json', card({ task: '  ' })],
    ['version.json', card({ version: 2 })],
    ['dup-split.json', card({ splits: [{ milestone: 'a', tick: 1 }, { milestone: 'a', tick: 2 }] })],
    ['bad-chat.json', card({ chat: { coordinateLeaks: -1, internalIdLeaks: 0 } })],
    ['array.json', [card()]],
    ['dup-reward.json', '{"version":1,"task":"t","reward":null,"rewar\\u0064":1,"subRewards":{}}'],
    ['dup-sub.json', '{"version":1,"task":"t","reward":null,"subRewards":{"a":0,"a":1}}'],
    ['round-up.json', '{"version":1,"task":"t","reward":0.99999999999999999,"subRewards":{}}'],
    ['over-one.json', '{"version":1,"task":"t","reward":1.0000000000000001,"subRewards":{}}'],
    ['frac-tick.json', '{"version":1,"task":"t","reward":null,"subRewards":{},"splits":[{"milestone":"a","tick":1.0000000000000001}]}'],
    ['trailing.json', '{"version":1,"task":"t","reward":null,"subRewards":{}} x'],
  ];
  for (const [name, value] of cases) {
    const bad = write(name, value);
    const failed = run(good, bad, '--html', html);
    assert.notEqual(failed.status, 0, name);
    assert.match(failed.stderr, /error:/, name);
    assert.equal(existsSync(html), false, name);
  }
  assert.notEqual(run('--html', html).status, 0);
  assert.equal(existsSync(html), false);
  assert.notEqual(run(good).status, 0);
  assert.throws(() => parseArgs(['a.json', '--html']), /--html/);
});

test('CLI rejects malformed UTF-8 and missing output values, and works via a symlink', t => {
  const { dir, html, write, run } = report(t);
  const bad = join(dir, 'bad-utf8.json');
  writeFileSync(bad, Buffer.concat([
    Buffer.from('{"version":1,"task":"'), Buffer.from([0xff]),
    Buffer.from('","reward":1,"subRewards":{}}'),
  ]));
  const refused = run(bad, '--html', html);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /error:/);
  assert.equal(existsSync(html), false);
  const input = write('valid.json', card());
  assert.throws(() => parseArgs([input, '--html', '--bogus']), /--html/);
  const link = join(dir, 'report-link.mjs');
  symlinkSync(cliPath, link);
  const invoked = spawnSync(process.execPath, [link, input, '--html', html], { encoding: 'utf8' });
  assert.equal(invoked.status, 0, invoked.stderr);
  assert.match(readFileSync(html, 'utf8'), /gold_pickaxe_rush/);
});

test('output aliasing an input (path, symlink, hardlink) is refused and leaves the input intact', t => {
  const { dir, write, run } = report(t);
  const input = write('in.json', card());
  const before = readFileSync(input, 'utf8');
  const sym = join(dir, 'sym.html');
  const hard = join(dir, 'hard.html');
  symlinkSync(input, sym);
  linkSync(input, hard);
  for (const alias of [input, sym, hard]) {
    const failed = run(input, '--html', alias);
    assert.notEqual(failed.status, 0, alias);
    assert.match(failed.stderr, /error:/, alias);
    assert.equal(readFileSync(input, 'utf8'), before, alias);
  }
});

test('exact numeric literals and 0/1 boundaries are preserved', t => {
  const { html, write, run } = report(t);
  const input = write('edge.json', '{"version":1,"task":"t","reward":1.0,"subRewards":{"a":0.0,"b":1e0,"c":0.5}}');
  assert.equal(run(input, '--html', html).status, 0);
  const body = readFileSync(html, 'utf8');
  assert.match(body, />0\.5</);
  assert.match(body, /<strong>1<\/strong>/);
});

test('hostile owner, chat, file and field strings are escaped in the HTML', t => {
  const { dir, html, write, run } = report(t);
  const name = 'owner&chat.json';
  const input = write(name, card({
    task: `task${hostile}`,
    owner: hostile,
    subRewards: { [hostile]: 0.5 },
    splits: [{ milestone: hostile, tick: 3 }],
    chat: {
      coordinateLeaks: 0,
      internalIdLeaks: 0,
      messages: [{ speaker: hostile, text: hostile }],
    },
  }));
  assert.equal(run(input, '--html', html).status, 0);
  const body = readFileSync(html, 'utf8');
  assert.equal(body.includes(hostile), false);
  assert.equal(body.includes('<script>'), false);
  assert.equal(body.includes('<img '), false);
  assert.equal(body.includes(esc(hostile)), true);
  assert.equal(body.includes(esc(join(dir, name))), true);
  assertOffline(body);
});

test('CLI concatenates multiple synthetic scorecards in one self-contained file', t => {
  const { html, write, run } = report(t);
  const a = write('a.json', card({ task: 'gold_pickaxe_rush', reward: 1 }));
  const b = write('b.json', card({
    task: 'market_harvest_coop',
    reward: 0,
    owner: undefined,
    splits: [],
    chat: { coordinateLeaks: 0, internalIdLeaks: 2, messages: [] },
  }));
  const result = run(a, b, '--html', html);
  assert.equal(result.status, 0, result.stderr);
  const body = readFileSync(html, 'utf8');
  assert.match(body, /gold_pickaxe_rush/);
  assert.match(body, /market_harvest_coop/);
  assert.match(body, /No splits recorded/);
  assert.match(body, /No chat messages recorded/);
  assertOffline(body);
});
