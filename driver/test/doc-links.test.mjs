import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

// Deleting a module must not strand relative markdown links to it (cutover #354 left nine).
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const skip = /^(docs\/evidence\/|connector\/runtime\/upstream\/)/;

test('relative markdown links in tracked docs resolve', () => {
  const files = execFileSync('git', ['ls-files', '*.md'], { cwd: root, encoding: 'utf8' }).split('\n').filter(f => f && !skip.test(f));
  const broken = [];
  for (const f of files) {
    const text = readFileSync(join(root, f), 'utf8').replace(/```[\s\S]*?```/g, '');
    for (const m of text.matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
      if (/^([a-z][a-z0-9+.-]*:|\/)/i.test(m[1])) continue;
      if (!existsSync(normalize(join(root, dirname(f), m[1])))) broken.push(`${f} -> ${m[1]}`);
    }
  }
  assert.deepEqual(broken, []);
});
