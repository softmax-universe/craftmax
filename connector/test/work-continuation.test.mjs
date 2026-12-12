// Fast catalog-contract regressions, not live-model or Paper behavior proof.
// Exercise the real assembled hello and tool grounding used by Speaker/Factory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registration, fileCapabilityGap } from '../capability-catalog.mjs';

const body = 'h_roof';
const ops = ['mc.query', 'mc.clear_area', 'mc.goto', 'mc.stop'];
const catalog = (advertised = ops, options = {}) => registration({
  routes: new Map([[body, { capabilities: { ops: advertised } }]]),
}, undefined, options);
const actuator = (hello, name) => hello.actuators.find(a => a.name === name);
const sensor = (hello, name) => hello.sensors.find(s => s.name === name);
const contains = (text, phrases) => {
  for (const phrase of phrases) assert.ok(text.includes(phrase), `Missing operational guidance: ${phrase}`);
};
const clearContexts = hello => [
  hello.guide,
  actuator(hello, 'mc_clear_area').description,
  actuator(hello, 'mc_clear').description,
  sensor(hello, 'mc_query').description,
];

test('assembled roof guidance delegates continued work instead of requesting renewed permission', () => {
  // Build opt-in must not gate continuation; typed and voice share this hello.
  for (const builds of [false, true]) {
    const hello = catalog(ops, { builds });
    contains(hello.guide, ['including typed chat', 'context.source is "voice"']);
    for (const text of clearContexts(hello)) contains(text, [
      '"Remove the roof" authorizes completing that grounded target, not just one tool call',
      'Do not ask "should I keep going?", "may I move closer?", or "want me to finish?"',
      'a promise without an issued action or accepted Factory task is not progress',
      'advertised Factory goal/task tools (goal_create/task_create)',
      'bounded dependent tasks for inspection, safe reach/navigation, clearing and verification',
      'Reuse the actual goal/task IDs from delegation receipts',
      'do not create duplicate goals on each batch or failure',
      'Continue the existing goal after each confirmed batch',
      'A completed batch or an accepted task is not a completed roof',
    ]);
  }
});

test('reach and batch recovery keep the grounded roof/floor and reconcile uncertainty', () => {
  for (const text of clearContexts(catalog())) contains(text, [
    'For out_of_reach or a reach-limited partial result, inspect fresh state and receipts',
    'safely reposition with advertised mc_goto within the claim and recheck reach/visibility',
    'fresh bounded action for remaining cells',
    '96-cell mc_clear_area limit, split the original box into legal batches',
    'when mc_clear is advertised for the selected body',
    'poll mc_clear_status',
    'Keep the original target and confirmed floor fixed',
    'do not widen the destructive scope, lower the floor',
    'or substitute blind mc_dig',
    'fresh-world reconciliation without replaying old action IDs',
    'transport uncertainty is not permission to retry',
  ]);
});

test('broken adapter capabilities escalate with evidence, not permission requests or success claims', () => {
  for (const text of clearContexts(catalog())) contains(text, [
    'This actuator cannot file bugs for operations that are already advertised: it returns filed:false',
    'advertised factory_ticket actuator with body and required_ops',
    'requested outcome, observed body/capabilities and source/status/code evidence',
    'Do not ask the owner for permission to file a missing-capability ticket or to keep working',
    'Track the blocked task and any actual ticket',
    'a ticket is not a repair, physical progress or completion',
    'Never invent an unadvertised operation, a ticket receipt or a successful fix',
    'If Factory tools are unavailable, report that concrete blocker honestly',
  ]);
});

test('advertised broken clear operation is honestly reported as a ticketing gap', () => {
  const records=[];
  const result=fileCapabilityGap({connector:{routes:new Map([[body,{capabilities:{ops}}]])},
    bodies:new Map([[body,{owner:{player:'p_roof'}}]]),body,owner:'p_roof',
    store:{record:r=>{records.push(r);return {ticket:'ticket'};}}},
    {body,required_ops:['mc.clear_area']});
  assert.equal(result.filed,false);
  assert.deepEqual(records,[]);
  for(const text of clearContexts(catalog()))contains(text,[
    'Do not call factory_ticket expecting it to file an advertised-operation bug',
    'in the existing Factory task and mark it blocked',
    'report the concrete capability bug and the ticketing gap honestly',
  ]);
});

test('missing capabilities retain escalation grounding without registering phantom world tools', () => {
  for (const advertised of [[], ['mc.query', 'mc.stop'], ['mc.clear_area', 'mc.stop']]) {
    const hello = catalog(advertised);
    assert.equal(actuator(hello, 'mc_clear'), undefined, 'controller requires all three operations');
    assert.equal(Boolean(actuator(hello, 'mc_clear_area')), advertised.includes('mc.clear_area'));
    assert.equal(actuator(hello, 'mc_goto'), undefined);
    contains(hello.guide, ['Only live advertised actuators exist']);
    for (const text of [hello.guide, sensor(hello, 'mc_query').description]) contains(text, [
      'For a broken advertised operation or persistent failure despite safe bounded recovery',
      'advertised factory_ticket actuator with body and required_ops',
      'Never invent an unadvertised operation',
    ]);
    assert.ok(hello.actuators.every(a => a.name.startsWith('mc_')), 'Factory is not a fake adapter capability');
  }
});

test('autonomy preserves genuine clarification, claim/authority gates and cancellation fences', () => {
  const hello = catalog();
  for (const text of clearContexts(hello)) contains(text, [
    'if target, scope or protected surface remains ambiguous, ask one plain visual/spatial question',
    'Claim/protection refusals, owner absence or revoked authority are not capability gaps to bypass',
    'Stop, cancellation or a replacement owner instruction fences the old goal and body work',
    'never automatically resume or recreate cancelled work',
    'Report only receipt-confirmed progress and verified outcomes',
  ]);
  for (const text of [hello.guide, actuator(hello, 'mc_stop').description]) contains(text, [
    'A status/how-to question is not a replacement and must not cancel work',
    'goal_update with status: "dropped"',
    'task_update with status: "cancelled"',
    'Sequentially await successful cancellation replies',
    'If Stop is refused or uncertain, do not dispatch replacement movement or claim success',
    'Never recreate the old goal or requeue its pending steps automatically',
  ]);
});
