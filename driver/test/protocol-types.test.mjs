import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, mkdtempSync, cpSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {generateTypes} from '../bin/gen-types.mjs';

const driver = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tsc = join(driver, 'node_modules/typescript/bin/tsc');
const compile = args => spawnSync(process.execPath, [tsc, '--noEmit', ...args], {
  cwd: driver, encoding: 'utf8', timeout: 60_000,
});

test('protocol declarations are deterministic and byte-for-byte fresh', () => {
  const expected = readFileSync(join(driver, 'src/protocol.d.ts'), 'utf8');
  assert.equal(generateTypes(), expected);
  assert.equal(generateTypes(), expected);
  const stdout = spawnSync(process.execPath, ['bin/gen-types.mjs', '--stdout'], {cwd: driver, encoding: 'utf8'});
  assert.equal(stdout.status, 0, stdout.stderr);
  assert.equal(stdout.stdout, expected);
});

test('every driver source opts into JS checking, without checking unrelated imported minds', () => {
  for (const name of readdirSync(join(driver, 'src')).filter(n => n.endsWith('.mjs'))) {
    const source = readFileSync(join(driver, 'src', name), 'utf8');
    assert.match(source, /^\/\/ @ts-check\n/, name);
    assert.doesNotMatch(source, /@ts-nocheck|@ts-ignore/, name);
  }
});

test('tsc checks src and positive/negative JSDoc fixtures without emitting JS', () => {
  const result = compile(['-p', 'tsconfig.json']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('removing negative fixture directives really produces wire-contract errors', t => {
  // Outside the project include glob: concurrent checks never ingest this probe.
  const dir = mkdtempSync(join(tmpdir(), 'protocol-negative-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const source = readFileSync(join(driver, 'test/types/protocol.mjs'), 'utf8')
    .replaceAll('../../src/', `${driver}/src/`).replace(/^.*@ts-expect-error.*\n/gm, '');
  const file = join(dir, 'negative.mjs');
  writeFileSync(file, source);
  const config = join(dir, 'tsconfig.json');
  writeFileSync(config, JSON.stringify({extends: join(driver, 'tsconfig.json'),
    compilerOptions: {typeRoots: [join(driver, 'node_modules/@types')]}, include: [file]}));
  const result = compile(['-p', config]);
  assert.notEqual(result.status, 0, 'negative fixture unexpectedly compiled');
  for (const field of ['duration', 'click_token', 'options', 'items', 'mc.typo', 'Unapproved', 'Visit my website']) {
    assert.ok(result.stdout.includes(field), `missing diagnostic for ${field}:\n${result.stdout}${result.stderr}`);
  }
});

test('strict mc.query variants reject structure-only arguments and mixed evidence in both declarations', t => {
  const dir = mkdtempSync(join(tmpdir(), 'query-types-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const fixture = readFileSync(join(driver, 'test/types/query.mts'), 'utf8');
  const errorLines = fixture.split('\n').flatMap((line, i) => line.includes('@ts-expect-error') ? [i + 2] : []);
  for (const declaration of ['src/protocol.d.ts', '../sdk/js/src/protocol.d.ts']) {
    const source = fixture.replace('../../src/protocol.d.ts', resolve(driver, declaration));
    const file = join(dir, 'query.mts');
    const config = join(dir, 'tsconfig.json');
    writeFileSync(config, JSON.stringify({compilerOptions: {
      strict: true, noEmit: true, module: 'NodeNext', target: 'ES2023', types: [],
    }, files: [file]}));
    writeFileSync(file, source);
    const good = compile(['-p', config]);
    assert.equal(good.status, 0, `${declaration}:\n${good.stdout}${good.stderr}`);
    // Keep line numbers so every negative case must produce its own diagnostic.
    writeFileSync(file, source.replace(/^.*@ts-expect-error.*$/gm, ''));
    const bad = compile(['-p', config]);
    assert.notEqual(bad.status, 0, `${declaration}: negative cases unexpectedly compiled`);
    for (const line of errorLines) {
      assert.ok(bad.stdout.includes(`query.mts(${line},`), `${declaration}: missing error on line ${line}:\n${bad.stdout}${bad.stderr}`);
    }
  }
});

test('generation follows schema and label changes and rejects unsupported constructs', t => {
  const dir = mkdtempSync(join(tmpdir(), 'protocol-types-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const spec = join(dir, 'spec');
  cpSync(join(driver, '../spec/v0.1'), spec, {recursive: true});
  const rulesFile = join(dir, 'rules.json');
  const rules = JSON.parse(readFileSync(join(driver, '../minds/reply-filter/rules.json'), 'utf8'));
  rules.surfaces.menuTitles.push('New title');
  writeFileSync(rulesFile, JSON.stringify(rules));
  const file = join(spec, 'ops/mc.follow.json');
  const schema = JSON.parse(readFileSync(file, 'utf8'));
  schema.properties.args.properties.seconds = {const: 42};
  writeFileSync(file, JSON.stringify(schema));
  const output = generateTypes(spec, rulesFile);
  assert.match(output, /"seconds": 42/);
  assert.match(output, /New title/);
  assert.doesNotMatch(output, /\bany\b/);
  assert.match(generateTypes(spec, join(dir, 'absent.json')), /ApprovedMenuLabels = Record<string, string>/);
  schema.properties.args.if = {properties: {seconds: {const: 42}}};
  writeFileSync(file, JSON.stringify(schema));
  assert.throws(() => generateTypes(spec, rulesFile), /unsupported schema keyword if/);
});
