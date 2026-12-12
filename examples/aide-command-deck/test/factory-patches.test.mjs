// Factory patch lifecycle: Factory proposes, Fast Loop applies, audit trail records both.
// Pure Node ledger and projection tests.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PatchLedger, normalizePatch } from '../factory-patches.mjs';
import { Sidecar } from '../sidecar.mjs';
import { actionOutcome } from '../outcome.mjs';
import { NativeTelemetry } from '../native-telemetry.mjs';

const skills = [{ id: 'goto', op: 'mc.goto' }, { id: 'dig', op: 'mc.dig' }, { id: 'place', op: 'mc.place' }, { id: 'query', op: 'mc.query' }];
function fixture(extra = {}) {
  let now = 1_800_000_000_000;
  const sidecar = new Sidecar();
  const telemetry = new NativeTelemetry({ emit: (type, data) => sidecar.emit(type, data), body: () => 'h_pip', outcome: actionOutcome,
    clock: () => ++now, skills, ...extra });
  telemetry.ready();
  return { sidecar, telemetry, factory: () => sidecar.view.native.factory };
}
const proposal = (extra = {}) => ({ kind: 'coglet', target: 'fast', op: 'update', summary: 'Raise goto retry budget', ...extra });

test('normalizePatch allowlists kind, target and op and bounds text', () => {
  assert.deepEqual(normalizePatch({ kind: 'skill', target: 'goto', summary: ' fix args ', evil: 1 }, { skills: ['goto'] }),
    { kind: 'skill', target: 'goto', op: 'update', summary: 'fix args' });
  assert.equal(normalizePatch({ kind: 'skill', target: 'newskill', op: 'add', summary: 'x' }, { skills: ['goto'] }).op, 'add');
  assert.equal(normalizePatch({ kind: 'memory', target: 'world', summary: 'x' }).kind, 'memory');
  assert.equal(normalizePatch({ kind: 'coglet', target: 'fast', summary: 'y'.repeat(500) }).summary.length, 160);
  for (const bad of [null, [], { kind: 'shell', target: 'a', summary: 'x' }, { kind: 'coglet', target: '../x', summary: 'x' },
    { kind: 'coglet', target: 'nope', summary: 'x' }, { kind: 'memory', target: '/etc', summary: 'x' },
    { kind: 'skill', target: 'missing', summary: 'x' }, { kind: 'coglet', target: 'fast', summary: '  ' },
    { kind: 'coglet', target: 'fast', op: 'exec', summary: 'x' }])
    assert.throws(() => normalizePatch(bad, { coglets: ['fast'], skills: ['goto'] }), TypeError);
});

test('ledger lifecycle: generating -> awaiting_fast -> applying -> applied, with audit', () => {
  const ledger = new PatchLedger({ coglets: ['fast'] });
  ledger.propose('p1', proposal(), { generated: false });
  assert.deepEqual([ledger.patches.get('p1').stage, ledger.patches.get('p1').status], ['generating', 'queued']);
  assert.equal(ledger.applying('p1'), undefined, 'cannot apply before it is routed');
  ledger.generated('p1');
  assert.equal(ledger.patches.get('p1').stage, 'awaiting_fast');
  ledger.applying('p1');
  assert.equal(ledger.patches.get('p1').status, 'running');
  const { receipt } = ledger.receipt('p1', { status: 'applied', ms: 11.6 });
  assert.deepEqual([receipt.status, receipt.ms], ['applied', 12]);
  assert.deepEqual([ledger.patches.get('p1').stage, ledger.patches.get('p1').status], ['applied', 'done']);
  assert.equal(ledger.receipt('p1', { status: 'failed' }), undefined, 'terminal patches ignore later receipts');
  assert.deepEqual(ledger.audit.map(a => [a.actor, a.event]),
    [['factory', 'proposed'], ['factory', 'routed'], ['fast', 'applying'], ['fast', 'applied']]);
  assert.equal(ledger.snapshot().counts.done, 1);
});

test('only a Fast Loop receipt can finish a patch; refusal and Factory failure are rejected', () => {
  const ledger = new PatchLedger({ coglets: ['fast'] });
  ledger.propose('p1', proposal());
  assert.equal(ledger.patches.get('p1').status, 'queued', 'proposal is never applied by itself');
  ledger.receipt('p1', { status: 'refused', code: 'bad_target' });
  assert.deepEqual([ledger.patches.get('p1').stage, ledger.receipts[0].code], ['rejected', 'bad_target']);
  ledger.propose('p2', proposal(), { generated: false });
  ledger.failed('p2', 'generator crashed');
  assert.equal(ledger.patches.get('p2').status, 'failed');
  assert.throws(() => ledger.propose('p2', proposal()), /already proposed/);
  assert.equal(ledger.snapshot().counts.failed, 2);
});

test('Factory coglet observes installed and used skills and failing ops become candidates', () => {
  const { telemetry, factory } = fixture();
  assert.deepEqual(factory().skills.installed.map(s => [s.id, s.uses]), skills.map(s => [s.id, 0]));
  const plan = skill => telemetry.planned('h_pip', JSON.stringify({ reply: 'ok', action: { skill, args_json: '{}' } }), 5);
  plan('goto');
  assert.equal(factory().skills.used, 0);
  for (const id of ['a', 'b']) {
    telemetry.actionStart('h_pip', { id, op: 'mc.goto', args: {} });
    telemetry.actionResult('h_pip', { id, op: 'mc.goto', receipt: { status: 'failed', code: 'blocked' }, ms: 4 });
  }
  const view = factory();
  assert.equal(view.skills.used, 1);
  assert.deepEqual(view.skills.installed.find(s => s.id === 'goto'), { id: 'goto', op: 'mc.goto', uses: 2, failures: 2 });
  assert.deepEqual(view.skills.candidates.map(c => [c.op, c.target]).slice(0, 1), [['update', 'goto']]);
});

test('failures are attributed only to the planned skill, not every skill sharing the op', () => {
  const shared = [{ id: 'goto', op: 'mc.goto' }, { id: 'goto-alt', op: 'mc.goto' }, { id: 'dig', op: 'mc.dig' }, { id: 'query', op: 'mc.query' }];
  const { telemetry, factory } = fixture({ skills: shared });
  telemetry.planned('h_pip', JSON.stringify({ reply: 'ok', action: { skill: 'goto', args_json: '{}' } }), 5);
  for (const id of ['a', 'b']) {
    telemetry.actionStart('h_pip', { id, op: 'mc.goto', args: {} });
    telemetry.actionResult('h_pip', { id, op: 'mc.goto', receipt: { status: 'failed', code: 'blocked' }, ms: 4 });
  }
  const byId = Object.fromEntries(factory().skills.installed.map(s => [s.id, s]));
  assert.deepEqual([byId.goto.uses, byId.goto.failures], [2, 2]);
  assert.deepEqual([byId['goto-alt'].uses, byId['goto-alt'].failures], [0, 0]);
  assert.deepEqual(factory().skills.candidates.map(c => c.target), ['goto']);
});

test('capability gaps surface as skill add candidates', () => {
  const { factory } = fixture({ factoryTickets: () => [{ id: 'cap-1', op: 'mc.dance', body: 'h_pip', missing_primitive: { op: 'mc.dance', code: 'not_advertised' } }] });
  const view = factory();
  assert.deepEqual(view.skills.candidates[0], { id: 'cap-1', kind: 'skill', op: 'add', target: 'mc.dance',
    reason: 'missing primitive mc.dance', code: 'not_advertised' });
});

test('payload bytes are retained for Fast Loop and omitted from the diagnostic snapshot', () => {
  const ledger = new PatchLedger();
  const input = proposal({ payload: { artifact: { sha256: 'a'.repeat(64) } } });
  ledger.propose('p1', input);
  input.payload.artifact.sha256 = 'replacement';
  assert.deepEqual(ledger.applying('p1').payload, { artifact: { sha256: 'a'.repeat(64) } });
  assert.equal(ledger.snapshot().patches[0].payload, undefined);
  assert.throws(() => normalizePatch(proposal({ payload: [] })), /must be an object/);
  assert.throws(() => normalizePatch(proposal({ payload: { text: 'x'.repeat(8192) } })), /too large/);
});
