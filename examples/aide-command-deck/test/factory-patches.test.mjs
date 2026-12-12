// Factory patch lifecycle: Factory proposes, Fast Loop applies, audit trail records both.
// Pure Node: fake clock and fake Fast Loop applier; no Wasm, Paper or network.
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
    { kind: 'coglet', target: 'nope', summary: 'x' }, { kind: 'memory', target: 'etc', summary: 'x' },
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
  plan('goto'); plan('goto');
  for (const id of ['a', 'b']) telemetry.actionResult('h_pip', { id, op: 'mc.goto', receipt: { status: 'failed', code: 'blocked' }, ms: 4 });
  const view = factory();
  assert.equal(view.skills.used, 1);
  assert.deepEqual(view.skills.installed.find(s => s.id === 'goto'), { id: 'goto', op: 'mc.goto', uses: 2, failures: 2 });
  assert.deepEqual(view.skills.candidates.map(c => [c.op, c.target]).slice(0, 1), [['update', 'goto']]);
});

test('capability gaps surface as skill add candidates', () => {
  const { factory } = fixture({ factoryTickets: () => [{ id: 'cap-1', op: 'mc.dance', body: 'h_pip', missing_primitive: { op: 'mc.dance', code: 'not_advertised' } }] });
  const view = factory();
  assert.deepEqual(view.skills.candidates[0], { id: 'cap-1', kind: 'skill', op: 'add', target: 'mc.dance',
    reason: 'missing primitive mc.dance', code: 'not_advertised' });
});

test('proposed patch is routed to Fast Loop, applied via receipt, and visible end to end', async () => {
  const applied = [];
  const { sidecar, telemetry, factory } = fixture({ patchApplier: async patch => { applied.push(patch); return { status: 'applied' }; } });
  telemetry.proposePatch('p1', proposal());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(applied.length, 1);
  assert.deepEqual([applied[0].kind, applied[0].target, applied[0].op], ['coglet', 'fast', 'update']);
  const patches = factory().patches;
  assert.deepEqual([patches.patches[0].stage, patches.counts.done], ['applied', 1]);
  assert.deepEqual([patches.receipts[0].status, patches.receipts[0].target], ['applied', 'fast']);
  assert.deepEqual(patches.audit.map(a => a.event).reverse(), ['proposed', 'routed', 'applying', 'applied']);
  assert.deepEqual(factory().results[0], { kind: 'patch', ticket: 'p1', outcome: 'applied', summary: 'Raise goto retry budget', op: 'fast', at: factory().results[0].at });
  const bus = sidecar.view.recent_events.filter(e => e.type === 'bus').map(e => e.data.event.type);
  assert.ok(bus.indexOf('patch.proposal') >= 0 && bus.indexOf('patch.receipt') > bus.indexOf('patch.proposal'));
});

test('without a Fast Loop applier the patch stays awaiting_fast, and applier failure is a rejected receipt', async () => {
  const idle = fixture();
  idle.telemetry.proposePatch('p1', proposal({ kind: 'memory', target: 'world' }));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([idle.factory().patches.patches[0].stage, idle.factory().patches.receipts.length], ['awaiting_fast', 0]);
  const broken = fixture({ patchApplier: async () => { throw new Error('target unavailable'); } });
  broken.telemetry.proposePatch('p2', proposal({ kind: 'skill', target: 'goto' }));
  await new Promise(resolve => setImmediate(resolve));
  const patches = broken.factory().patches;
  assert.deepEqual([patches.patches[0].stage, patches.receipts[0].code, patches.counts.failed], ['rejected', 'target unavailable', 1]);
  assert.throws(() => idle.telemetry.proposePatch('p3', { kind: 'coglet', target: 'ghost', summary: 'x' }), /Unknown target coglet/);
});

test('a Factory ticket carrying a patch becomes a patch task and moves with the ticket record', async () => {
  const applied = [];
  const { telemetry, factory } = fixture({ patchApplier: async patch => { applied.push(patch.id); return { status: 'applied' }; } });
  const ticket = 'a'.repeat(32), request = { goal: 'Patch fast', patch: proposal() };
  telemetry.factoryRecord(ticket, { state: 'building', request, completion: null, failure: null }, 2);
  assert.equal(factory().patches.patches[0].stage, 'generating');
  assert.deepEqual(factory().tasks[0].patch, { kind: 'coglet', target: 'fast', summary: 'Raise goto retry budget' });
  telemetry.factoryRecord(ticket, { state: 'done', request, completion: 'patch ready', failure: null }, 3);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(applied, [ticket]);
  assert.equal(factory().patches.patches[0].status, 'done');
  const bad = 'b'.repeat(32);
  telemetry.factoryRecord(bad, { state: 'building', request: { goal: 'x', patch: proposal({ target: 'ghost' }) }, completion: null, failure: null }, 1);
  assert.equal(factory().patches.patches.length, 1, 'invalid ticket patch is ignored, not tracked');
  const failed = 'c'.repeat(32);
  telemetry.factoryRecord(failed, { state: 'building', request: { goal: 'x', patch: proposal() }, completion: null, failure: null }, 1);
  telemetry.factoryRecord(failed, { state: 'failed', request: { goal: 'x', patch: proposal() }, completion: null, failure: 'gate rejected' }, 1);
  assert.equal(factory().patches.patches[0].status, 'failed');
});
