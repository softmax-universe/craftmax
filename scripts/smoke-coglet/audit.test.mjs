// Mutant checks: the S8 field audit must reject every placeholder/legacy value the dogfood run found.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findViolations, FORBIDDEN } from './audit.mjs';

const scan = (text, opts) => findViolations([{ label: 't', text }], opts);

test('clean Flightdeck text passes', () => {
  assert.deepEqual(scan('L1 · Standing Policy\nspeaker sha: 3f2a9c1\n/code: 9ab81c2\nGrants: mc.goto, mc.query\np95 12ms\nHUD ok'), []);
});

for (const [name, text] of Object.entries({
  'unknown': 'speaker sha: unknown',
  'available: false': 'available: false',
  'not observed': 'Standing policy not observed (native /code or non-v4 workspace)',
  'non-v4': 'native /code or non-v4 workspace',
  'refs/heads/speaker': 'refs/heads/speaker; not proof of running code',
  'AIDE v4': 'AIDE v4 coglet topology',
  '-> AIDE': '-> AIDE',
  'Historical configured store': 'Historical configured store · not maintained by native runtime',
  'unrounded decimal ms': 'p95 12.5ms',
})) test(`rejects ${name}`, () => {
  const hits = scan(text);
  assert.ok(hits.some(h => h.rule === name), `${name} flagged in ${JSON.stringify(text)}: ${JSON.stringify(hits)}`);
});

test('every forbidden rule has a mutant above', () => assert.equal(FORBIDDEN.length, 9));
test('allowlist entries need a matching rule id and pattern', () => {
  const allow = [{ id: 'unknown', pattern: /^Owner said: /, reason: 'user-authored chat text' }];
  assert.deepEqual(scan('Owner said: I know unknown things', { allowlist: allow }), []);
  assert.equal(scan('Coglet /code: unknown', { allowlist: allow }).length, 1);
});
test('integer and sub-millisecond latencies pass', () => assert.deepEqual(scan('12ms · <1ms · 1.5 s'), []));
