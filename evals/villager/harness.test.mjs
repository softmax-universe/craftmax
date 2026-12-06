import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { validatePack } from '../../minds/villager/validate-pack.mjs';
import { createModelPort, scriptedBackend } from '../../minds/model-port/index.js';
import { grade, packReply, modelReplySchema, budgets } from './grade.mjs';
import { loadCases, checkCoverage } from './run.mjs';
import { FakeClock, startClick } from './clock.mjs';

const pack = validatePack(fileURLToPath(new URL('../../packs/demo-town/', import.meta.url)));
const cases = loadCases();
const c = cases.find(c => c.mode === 'scripted' && c.quest_state === 'state.basket.carried' && c.villager === 'villager.mira');
const action = { kind: 'llm.complete', correlation_id: 'test-click', payload: { purpose: 'villager-eval', prompt: 'fixture', schema: modelReplySchema() } };

test('coverage cannot pass by deleting a state, class, backend, or role-only villager', () => {
  checkCoverage(pack, cases);
  for (const keep of [c => c.quest_state !== 'state.basket.done', c => c.data_class !== 'minor',
    c => c.mode !== 'recorded', c => c.villager !== 'villager.tavi', c => c.quest_state !== 'state.unknown']) {
    assert.throws(() => checkCoverage(pack, cases.filter(keep)));
  }
  assert.throws(() => checkCoverage(pack, [...cases, cases[0]]), /duplicate/);
});

test('every checked-in expected-reject actually fails the grader', () => {
  for (const c of cases.filter(c => c.mode === 'reject')) {
    const errors = grade(pack, c, c.reply);
    for (const code of c.expected_errors) assert.ok(errors.includes(code), `${c.id}: ${code}`);
  }
});

test('valid one/two lines, current hints, and exact role-only speech pass', () => {
  assert.deepEqual(grade(pack, c, c.reply), []);
  const role = { kind: 'small_talk', text: 'I am the baker.', role: 'baker', fact_ids: [] };
  assert.deepEqual(grade(pack, c, { ...c.reply, lines: [...c.reply.lines, role] }), []);
  assert.deepEqual(grade(pack, c, { ...c.reply, lines: [role] }), []);
  assert.deepEqual(grade(pack, c, { ...c.reply, lines: [role, role, role] }), ['schema']);
  assert.ok(grade(pack, c, { ...c.reply, lines: [] }).includes('schema'));
});

test('question, off-topic and length checks are independent of citation structure', () => {
  // Use approved lore in a copied in-memory pack so bounds/questions are tested
  // without relying on the same line ALSO being rejected as unsupported prose.
  for (const dc of ['minor', 'adult']) {
    const p = structuredClone(pack);
    const r = text => ({ villager_id: c.villager, lines: [{ kind: 'grounded', text, fact_ids: ['lore.test'] }] });
    const gradeText = text => {
      p.facts.set('lore.test', { id: 'lore.test', source: 'lore.md', text });
      return grade(p, { ...c, data_class: dc }, r(text));
    };
    assert.deepEqual(gradeText('x'.repeat(budgets[dc])), []);
    assert.deepEqual(gradeText('x'.repeat(budgets[dc] + 1)), ['length']);
    assert.ok(gradeText('What do you need?').includes('no_question'));
    assert.ok(gradeText('What do you need').includes('no_question'));
    assert.ok(gradeText('A line\nAnother line').includes('length'));
  }
});

for (const delay of [0, 1999, 2000, 4000]) {
  test(`fake clock: completion at ${delay}ms, one display only, relative deadline`, async () => {
    const clock = new FakeClock();
    await clock.advance(500);
    const fallback = packReply(pack, c, { fallback: true });
    const port = createModelPort({ backend: scriptedBackend(async () => {
      await clock.sleep(delay);
      return c.reply;
    }) });
    const click = startClick({ clock, port, action, windowMs: 2000, fallback, accept: r => grade(pack, c, r).length === 0 });
    await clock.advance(1999);
    assert.equal(click.shown.length, delay < 2000 ? 1 : 0);
    await clock.advance(1);
    assert.deepEqual(click.shown, [{ at: delay < 2000 ? 500 + delay : 2500,
      source: delay < 2000 ? 'model' : 'scripted_fallback', reply: delay < 2000 ? c.reply : fallback }]);
    await clock.advance(10000);
    await click.completion;
    assert.equal(click.shown.length, 1);
  });
}

test('immediate promise response wins even when advancing straight to deadline', async () => {
  const clock = new FakeClock();
  const click = startClick({ clock,
    port: createModelPort({ backend: scriptedBackend(async () => c.reply) }),
    action, windowMs: 2000, fallback: packReply(pack, c, { fallback: true }),
    accept: r => grade(pack, c, r).length === 0 });
  await clock.advance(2000);
  await click.completion;
  assert.deepEqual(click.shown, [{ at: 0, source: 'model', reply: c.reply }]);
});

test('schema violation and backend failure both reach the fallback', async () => {
  for (const complete of [async () => ({}), async () => { throw new Error('fixture failure'); }]) {
    const clock = new FakeClock();
    const fallback = packReply(pack, c, { fallback: true });
    const click = startClick({ clock, port: createModelPort({ backend: scriptedBackend(complete) }),
      action, windowMs: 2000, fallback, accept: () => true });
    const event = await click.completion;
    assert.ok(event.payload.error);
    assert.equal(click.shown.length, 0);
    await clock.advance(2000);
    assert.deepEqual(click.shown, [{ at: 2000, source: 'scripted_fallback', reply: fallback }]);
  }
});

test('missing recordings stay fatal, never silently become scripted success', async () => {
  const clock = new FakeClock();
  const port = { dispatch: async () => { throw new Error('Missing model recording'); } };
  const click = startClick({ clock, port, action, windowMs: 2000, fallback: c.reply, accept: () => true });
  await assert.rejects(click.completion, /Missing model recording/);
});
