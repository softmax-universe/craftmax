import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createModelPort, scriptedBackend, recordedBackend, recordingKey, canonicalJSON } from '../../minds/model-port/index.js';
import { validatePack } from '../../minds/villager/validate-pack.mjs';
import { checks, grade, modelReplySchema, packReply } from './grade.mjs';
import { FakeClock, startClick } from './clock.mjs';

const here = fileURLToPath(new URL('./', import.meta.url));
export function loadCases() {
  return readdirSync(here).filter(f => f.endsWith('.jsonl')).sort().flatMap(f => {
    const lines = readFileSync(join(here, f), 'utf8').trim().split('\n');
    return lines.map((line, i) => {
      try { return JSON.parse(line); }
      catch { throw new Error(`${f}:${i + 1}: invalid JSON`); }
    });
  });
}

export function checkCoverage(pack, cases) {
  assert.equal(new Set(cases.map(c => c.id)).size, cases.length, 'duplicate case id');
  const good = cases.filter(c => c.mode !== 'reject');
  assert.ok(good.length >= 100, 'at least 100 positive clicks, excluding expected-reject probes');
  for (const c of cases) {
    assert.ok(['pack', 'scripted', 'recorded', 'delay', 'reject'].includes(c.mode), `${c.id}: mode`);
    assert.ok(pack.villagers.has(c.villager), `${c.id}: villager`);
    assert.ok(['minor', 'adult'].includes(c.data_class), `${c.id}: data class`);
    assert.deepEqual(c.checks, checks, `${c.id}: all checks required`);
    if (c.mode === 'reject') assert.ok(c.expected_errors?.length, `${c.id}: required rejection`);
    else assert.ok(c.expected, `${c.id}: missing expected reply`);
    if (c.mode === 'delay') {
      assert.equal(c.delay_ms, 4000, `${c.id}: exercise 4s delay`);
      assert.ok(c.window_ms > 0 && c.window_ms < c.delay_ms, `${c.id}: fallback window`);
    }
  }
  const states = [...pack.quests.quests.flatMap(q => q.states.map(s => s.id)), 'state.unknown', null];
  for (const mode of ['pack', 'scripted', 'recorded', 'delay']) {
    for (const villager of pack.villagers.keys()) for (const quest_state of states) for (const data_class of ['minor', 'adult']) {
      assert.ok(good.some(c => c.mode === mode && c.villager === villager && c.quest_state === quest_state && c.data_class === data_class),
        `missing ${mode}/${villager}/${quest_state}/${data_class}`);
    }
  }
  assert.ok(good.some(c => c.villager === 'villager.tavi' && c.expected.lines.every(l => l.kind === 'small_talk')), 'role-only villager coverage');
}

export async function run() {
  const pack = validatePack(fileURLToPath(new URL('../../packs/demo-town/', import.meta.url)));
  const cases = loadCases();
  checkCoverage(pack, cases);
  const schema = modelReplySchema();
  // JSONL recordings are hand-authored fixtures, expanded to the existing port's
  // content-addressed format in a disposable directory (no live recording mode).
  const directory = await mkdtemp(join(tmpdir(), 'villager-eval-'));
  const counts = { pack: 0, scripted: 0, recorded: 0, delay: 0, reject: 0 };
  let shownLines = 0;
  let invalidDirections = 0;
  const failures = [];
  try {
    for (const c of cases) {
      try {
        const action = { kind: 'llm.complete', correlation_id: c.id,
          payload: { purpose: 'villager-eval', prompt: canonicalJSON({ villager: c.villager, quest_state: c.quest_state, data_class: c.data_class }), schema } };
        let reply;
        if (c.mode === 'pack') reply = packReply(pack, c);
        else if (c.mode === 'scripted' || c.mode === 'recorded') {
          let backend = scriptedBackend(async () => c.reply);
          if (c.mode === 'recorded') {
            const request = action.payload;
            await writeFile(join(directory, `${recordingKey(request)}.json`), `${canonicalJSON({ version: 1, request, reply: c.reply })}\n`);
            backend = recordedBackend({ directory });
          }
          const event = await createModelPort({ backend }).dispatch(action);
          assert.equal(event.correlation_id, c.id);
          assert.ok(!event.payload.error, JSON.stringify(event.payload.error));
          reply = event.payload.reply;
        } else {
          const clock = new FakeClock();
          let completed = false;
          const backend = scriptedBackend(async () => {
            if (c.mode === 'delay') await clock.sleep(c.delay_ms);
            completed = true;
            return c.reply;
          });
          const fallback = packReply(pack, c, { fallback: true });
          const windowMs = c.mode === 'delay' ? c.window_ms : 2000;
          const click = startClick({ clock, port: createModelPort({ backend }), action,
            windowMs, fallback, accept: r => grade(pack, c, r).length === 0 });
          if (c.mode === 'reject') {
            const event = await click.completion;
            const errors = event.payload.error ? ['schema'] : grade(pack, c, event.payload.reply);
            for (const code of c.expected_errors) assert.ok(errors.includes(code), `missing rejection ${code}: ${errors}`);
          }
          await clock.advance(windowMs - 1);
          assert.equal(click.shown.length, 0, 'nothing shown before window');
          if (c.mode === 'delay') assert.equal(completed, false, 'model still pending');
          await clock.advance(1);
          assert.deepEqual(click.shown, [{ at: windowMs, source: 'scripted_fallback', reply: fallback }]);
          const atFallback = canonicalJSON(click.shown);
          await clock.advance(10000);
          const event = await click.completion;
          assert.equal(completed, true, 'model actually completed (not cancelled)');
          assert.equal(canonicalJSON(click.shown), atFallback, 'no late or duplicate line');
          if (c.mode === 'delay') {
            assert.deepEqual(event.payload.reply, c.reply, 'late reply reached model port');
            assert.deepEqual(fallback, c.expected_fallback);
            assert.deepEqual(c.reply, c.expected);
          }
          reply = fallback;
        }
        const errors = grade(pack, c, reply, { fallback: c.mode === 'delay' || c.mode === 'reject' });
        invalidDirections += errors.includes('direction') ? 1 : 0;
        assert.deepEqual(errors, [], `shown reply failed: ${errors}`);
        if (!['delay', 'reject'].includes(c.mode)) assert.deepEqual(reply, c.expected, 'fixture/pack drift');
        shownLines += reply.lines.length;
        counts[c.mode]++;
      } catch (error) { failures.push(`${c.id}: ${error.message}`); }
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
  for (const failure of failures) console.error(`FAIL ${failure}`);
  const summary = `T-EVAL-villager: ${Object.values(counts).reduce((a, b) => a + b, 0)}/${cases.length} cases passed; ${counts.pack + counts.scripted + counts.recorded + counts.delay} positive clicks (pack=${counts.pack}, scripted=${counts.scripted}, recorded=${counts.recorded}, delay=${counts.delay}); ${counts.reject} expected rejects; ${shownLines} shown lines; unsupported directions=${invalidDirections}; delay fallback/no-late=${counts.delay}/${cases.filter(c => c.mode === 'delay').length}`;
  console.log(summary);
  assert.equal(failures.length, 0, `${failures.length} failed cases`);
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run().then(async()=>{const {runMindEval}=await import('./mind-run.mjs');await runMindEval();})
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
