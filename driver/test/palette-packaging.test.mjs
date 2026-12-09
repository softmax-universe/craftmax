// Source-layout guard; actual jar/class initialization is exercised by
// scripts/test-palette-packaging.py without requiring a Docker daemon.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const palette = 'minds/core/build-palette.json';
test('both adapter image stages copy the canonical palette at Gradle-relative location', () => {
  for (const file of ['demo/quickstart.Dockerfile', 'demo/kit-selftest.Dockerfile']) {
    assert.ok(read(file).split('\n').includes(`COPY ${palette} ${palette}`), file);
  }
  assert.ok(read('demo/kit-selftest.sh').includes(`archive HEAD adapter spec ${palette}`));
  assert.ok(read('.dockerignore').split('\n').includes(`!${palette}`));
});
test('quickstart exact context admits palette data, mind module and adapter classes', () => {
  const rules = read('demo/quickstart.Dockerfile.dockerignore').split('\n');
  for (const file of [palette, 'minds/core/build-palette.js',
    'adapter/src/main/java/com/softmax/craftmax/adapter/paper/BuildPalette.java',
    'adapter/src/test/java/com/softmax/craftmax/adapter/paper/BuildPaletteTest.java']) {
    assert.ok(rules.includes(`!${file}`), file);
  }
});
