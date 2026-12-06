// Explicit real-Paper exam; not part of the offline test glob. Private tapes
// live outside the checkout and are deleted, never uploaded as CI artifacts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { canonical } from './mind.mjs';
import { readWorldTape, replayWorld, openWorldHost } from './world.mjs';
import { requireDisposable } from '../jobs/safety.mjs';
requireDisposable(process.env);
const cli = resolve('evals/replay/run.mjs'), record = resolve('evals/replay/record-world.mjs');
const run = (script, args) => {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 90000, maxBuffer: 1024 * 1024 });
  // Never echo captured stderr/values into public TAP assertions.
  assert.equal(result.signal, null); assert.equal(result.error, undefined);
  return { code: result.status, result: result.stdout.trim() ? JSON.parse(result.stdout) : null };
};
function mutant(path, original, mutate) {
  const { data } = JSON.parse(original); mutate(data);
  writeFileSync(path, canonical({ data, sha256: createHash('sha256').update(canonical(data)).digest('hex') }) + '\n', { mode: 0o600 });
}
test('T-REPLAY-adapter: real owned start restore, exact results and independent final world, with negative controls', { timeout: 600000 }, async t => {
  const directory = mkdtempSync(join(tmpdir(), 'reference-world-exam-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const id of ['build-floor', 'haul-single']) await t.test(id, async t => {
    const path = join(directory, id + '.json');
    const capture = run(record, [path, id]); assert.equal(capture.code, 0);
    const tape = readWorldTape(path), original = readFileSync(path, 'utf8');
    assert.ok(tape.results.every(r => r.status === 'done'));
    assert.equal(tape.final_world.expectedWorld, true); assert.equal(tape.final_world.noDrops, true);
    assert.equal(tape.final_world.indices.length, 31213); assert.deepEqual(tape.final_world.hand, []);
    const host = await openWorldHost();
    try {
      await assert.rejects(openWorldHost(), 'concurrent destructive exam must be refused');
      // Dirty the owned footprint first: playback must restore, not assume the
      // previous run left a suitable world. Never change a foreign plot.
      const { r, p } = host.slots[0];
      await r.run(`setblock ${p.x + 20} 80 20 dirt`);
    } finally { await host.close(); }
    const replay = run(cli, ['world', path]);
    assert.deepEqual(replay, { code: 0, result: { status: 'passed', steps: tape.actions.length } });
    const altered = join(directory, id + '-mutant.json');
    mutant(altered, original, d => { d.actions[1].payload.item = 'minecraft:stone'; });
    assert.deepEqual(run(cli, ['world', altered]), { code: 1, result: { status: 'diverged', step: 2, field: 'results' } });
    mutant(altered, original, d => { d.results[1].note += ' changed'; });
    assert.deepEqual(run(cli, ['world', altered]), { code: 1, result: { status: 'diverged', step: 2, field: 'results' } });
    mutant(altered, original, d => { d.final_world.palette[0].block = 'minecraft:dirt'; });
    assert.deepEqual(run(cli, ['world', altered]), { code: 1, result: { status: 'diverged', step: tape.actions.length, field: 'final_world' } });
    mutant(altered, original, d => { d.starting_world.start.x++; });
    assert.deepEqual(run(cli, ['world', altered]), { code: 1, result: { status: 'diverged', step: 0, field: 'starting_world' } });
    // A REAL off-target block mutation with byte-identical receipts must fail
    // independent final-world equality. Not merely a changed expected label.
    for (const mutation of ['block', 'tile-nbt', 'helper-health']) {
    const injected = await replayWorld(tape, { open: async () => {
      const host = await openWorldHost(), execute = host.run;
      host.run = (task, options) => execute(task, { ...options, onReceipt: async (result, step) => {
        await options.onReceipt(result, step);
        if (step === tape.actions.length) {
          const { r, p } = host.slots[0];
          if (mutation === 'block') await r.run(`setblock ${p.x + 20} 80 20 dirt`);
          if (mutation === 'tile-nbt') await r.run(`data merge block ${p.x - 6} 78 0 {CustomName:'"replay mutant"'}`);
          if (mutation === 'helper-health') await r.run(`data merge entity ${host.slots[0].e.uuid} {Health:5f}`);
        }
      } });
      return host;
    } });
    assert.deepEqual(injected, { status: 'diverged', step: tape.actions.length, field: 'final_world' });
    }
    // Cleanup/reset after each negative; one mutant cannot poison another pass.
    assert.equal(run(cli, ['world', path]).code, 0);
  });
});
