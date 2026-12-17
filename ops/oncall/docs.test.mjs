import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = path => readFileSync(resolve(root, path), 'utf8');
const anchors = text => new Set([...text.matchAll(/^## (.+)$/gm)].map(m => m[1].toLowerCase().replace(/[^a-z0-9 -]/g, '').replaceAll(' ', '-')));

test('every generated alert resolves through a stable triage anchor to its on-call runbook', () => {
  const rules = JSON.parse(read('ops/metrics/alerts.yml')).groups.flatMap(g => g.rules).filter(r => r.alert);
  const metrics = read('ops/metrics/README.md'), runbook = read('ops/oncall/README.md');
  assert.equal(rules.length, 10);
  for (const rule of rules) {
    const [path, anchor] = rule.annotations.runbook_url.split('#');
    assert.equal(path, 'ops/metrics/README.md');
    assert.ok(anchors(metrics).has(anchor), rule.alert);
    const section = metrics.split(`## ${anchor.replaceAll('-', ' ').replace(/^./, c => c.toUpperCase())}\n`)[1]?.split('\n## ')[0];
    assert.ok(section?.includes(`../oncall/README.md#${anchor}`), `${rule.alert} triage backlink`);
    assert.ok(anchors(runbook).has(anchor), `${rule.alert} runbook section`);
    assert.ok(runbook.includes(`| ${rule.alert} |`), `${rule.alert} index row`);
    const details = runbook.split(`## ${anchor.replaceAll('-', ' ').replace(/^./, c => c.toUpperCase())}\n`)[1]?.split('\n## ')[0];
    for (const n of [1, 2, 3]) assert.match(details, new RegExp(`\\n${n}\\. `));
    assert.match(details, /Contain:/);
    assert.match(details, /Tell|notify/);
  }
});

test('operator proposal passes the same forbidden-term boundary as existing partner docs', () => {
  const operator = read('docs/oncall/operator-process.md').toLowerCase();
  for (const term of ['aide-harness', 'cogletd', 'coglet', 'coworld']) assert.ok(!operator.includes(term), term);
  assert.match(operator, /proposal only/);
  assert.match(operator, /not agreed/);
  assert.match(operator, /joint agreement[\s\S]*pending/);
  assert.match(operator, /no[\s\S]*retention period/);
});

test('reference drill is opt-in; documentation does not certify production acceptance', () => {
  const source = read('ops/oncall/kill-all.test.mjs');
  assert.match(source, /skip: process.env.CRAFTMAX_ONCALL_PAPER !== '1'/);
  const idea = read('docs/ideas/oncall-runbook.md');
  assert.match(idea, /status: shipped/);
  assert.match(idea, /Descope host-server boxes from #83/);
  assert.match(idea, /removed from #83's[\s\S]*completion contract, not marked passed/);
  assert.match(idea, /operator process remains an unagreed[\s\S]*proposal/);
  assert.match(idea, /reference evidence must never certify operator agreement or a production run/);
  assert.match(read('docs/evidence/oncall/README.md'), /reference-only/i);
});
