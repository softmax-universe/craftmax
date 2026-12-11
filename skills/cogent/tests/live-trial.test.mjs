// Pure Node boundary tests with explicitly synthetic IO, not Paper/live evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLiveTrialVerifier, LiveTrialError } from '../live-trial.mjs';
import { synthesizeSkill } from '../synthesizer.mjs';
import { sandboxSkill } from '../skill-sandbox.mjs';
import { reloadSynthesizedSkills, skills } from '../library.mjs';
import { FixtureAide, config } from './fixture.mjs';

const ops = ['mc.goto'];
let sequence = 0;
function source(id, x = 7, body = `
  if (obs.act) return {done:true};
  return {act:{kind:'goto',x:${x},y:64,z:3,tag:'visit'}};
`) {
  return `export default { id:'${id}', description:'Visit marker', requiredOps:['mc.goto'], phrases:['visit marker'], step(obs,mem) { ${body} } };`;
}
async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), 'cogent-live-'));
  t.after(async () => {
    await rm(dir, { recursive: true, force: true });
    await reloadSynthesizedSkills({ synthesizedDir: dir });
  });
  return dir;
}
function wiring({ io = new FixtureAide(), cleanup, verifyExpectedDelta, snapshot, maxTrials } = {}) {
  const events = [];
  const port = {
    snapshot: async context => {
      events.push(context.phase);
      return snapshot ? snapshot(context) : { position: structuredClone(io.position) };
    },
    verifyExpectedDelta: async context => {
      events.push('objective');
      return verifyExpectedDelta ? verifyExpectedDelta(context) : context.after.position.x === 7 && context.after.position.z === 3;
    },
    cleanup: async context => {
      events.push('cleanup');
      if (cleanup) return cleanup(context);
      io.position = structuredClone(context.before.position);
      return true;
    },
  };
  const verifyCandidate = createLiveTrialVerifier({ io, config: structuredClone(config), port, ...(maxTrials ? { maxTrials } : {}) });
  return { io, events, port, verifyCandidate };
}
async function synthesize(t, live, { provider, maxAttempts = 3, ...options } = {}) {
  const dir = await directory(t), id = `live-test-${++sequence}`;
  const result = await synthesizeSkill({
    request: { text: 'visit marker', requiredOps: ops }, advertisedOps: ops,
    provider: provider ?? (async () => source(id)), verifyCandidate: live.verifyCandidate,
    synthesizedDir: dir, maxAttempts, maxTicks: 4, ...options,
  });
  return { result, dir, id };
}
function actCount(io) { return io.calls.filter(c => c.method === 'act').length; }

test('known failed trial is restored before repaired generation, then publishes fresh objective proof', async t => {
  const dir = await directory(t), id = `live-repair-${++sequence}`;
  const live = wiring({ verifyExpectedDelta: async ({ before, after, observation, receipts, trialId }) => {
    assert.match(trialId, /^live-/);
    assert.deepEqual(before.position, { x: 0, y: 64, z: 0 });
    assert.equal(observation.own.pos.x, after.position.x);
    assert.equal(observation.act.status, 'done');
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0].op, 'mc.goto');
    assert.equal(receipts[0].receipt.status, 'done');
    assert.deepEqual(await readdir(dir), []);
    assert.equal(skills[id], undefined);
    return after.position.x === 7;
  } });
  const result = await synthesizeSkill({
    request: { text: 'visit marker', requiredOps: ops }, advertisedOps: ops,
    synthesizedDir: dir, maxAttempts: 3, maxTicks: 4, verifyCandidate: live.verifyCandidate,
    simulator: () => { throw new Error('live mode must not invoke fixture/default simulation'); },
    provider: async ({ attempt, feedback, ...inputs }) => {
      assert.equal(inputs.verifyCandidate, undefined);
      assert.equal(inputs.port, undefined);
      assert.deepEqual(live.io.position, { x: 0, y: 64, z: 0 });
      assert.deepEqual(await readdir(dir), []);
      if (attempt === 2) {
        assert.equal(live.events.at(-1), 'cleanup');
        assert.equal(feedback[0].stage, 'live_verification');
        assert.match(feedback[0].reason, /ExpectedDelta/);
      }
      return source(id, attempt === 1 ? 6 : 7);
    },
  });
  assert.equal(result.kind, 'synthesized', JSON.stringify(result));
  assert.equal(result.attempts, 2);
  assert.equal(result.verification.mode, 'live');
  assert.equal(result.verification.successfulActs, 1);
  assert.equal(result.verification.ticks, 2);
  assert.deepEqual(live.events, ['before', 'after', 'objective', 'cleanup', 'before', 'after', 'objective']);
  assert.equal(actCount(live.io), 2);
  assert.deepEqual(await readdir(dir), [`${id}.mjs`]);
  assert.ok(skills[id]);
});

test('never publishes while fresh ExpectedDelta verification is pending or false', async t => {
  const dir = await directory(t), id = `live-pending-${++sequence}`;
  let release, reached;
  const waiting = new Promise(resolve => { reached = resolve; });
  const objective = new Promise(resolve => { release = resolve; });
  const live = wiring({ verifyExpectedDelta: async () => { reached(); return objective; } });
  const pending = synthesizeSkill({
    advertisedOps: ops, provider: async () => source(id), synthesizedDir: dir,
    verifyCandidate: live.verifyCandidate, maxAttempts: 1,
  });
  await waiting;
  assert.equal(actCount(live.io), 1);
  assert.deepEqual(await readdir(dir), []);
  assert.equal(skills[id], undefined);
  release(false);
  const result = await pending;
  assert.equal(result.kind, 'synthesis_failed');
  assert.match(result.failures[0].reason, /ExpectedDelta/);
  assert.deepEqual(await readdir(dir), []);
  assert.deepEqual(live.io.position, { x: 0, y: 64, z: 0 });
});

test('synthesis hard caps attempts at three, cleans final failure and verifier refuses a fourth', async t => {
  let generations = 0;
  const live = wiring({ verifyExpectedDelta: () => false });
  const { result, dir } = await synthesize(t, live, { provider: async ({ attempt }) => {
    generations++;
    assert.equal(live.events.filter(e => e === 'cleanup').length, attempt - 1);
    return source('live-always-fails');
  } });
  assert.equal(result.kind, 'synthesis_failed');
  assert.equal(result.attempts, 3);
  assert.equal(generations, 3);
  assert.equal(actCount(live.io), 3);
  assert.equal(live.events.filter(e => e === 'cleanup').length, 3);
  assert.deepEqual(await readdir(dir), []);
  await assert.rejects(live.verifyCandidate({ skill: sandboxSkill(source('fourth'), ops), advertisedOps: ops }), error => error.fatal === true);
  assert.equal(actCount(live.io), 3);
  const invalid = await synthesize(t, wiring(), { maxAttempts: 4, provider: async () => { throw new Error('must not generate'); } });
  assert.equal(invalid.result.attempts, 0);
  assert.equal(invalid.result.failures[0].stage, 'configuration');
});

for (const outcome of ['terminal-unknown', 'lost-receipt', 'malformed-receipt']) {
  test(`${outcome} permanently stops without rollback, repaired generation or publication`, async t => {
    const io = new FixtureAide(), original = io.act.bind(io);
    io.act = async (...args) => {
      await original(...args); // Mutation really happened in this synthetic IO.
      if (outcome === 'lost-receipt') throw new Error('transport lost after send');
      if (outcome === 'terminal-unknown') return { status: 'failed', code: 'outcome_unknown', note: '', evidence: {} };
      return { accepted: true, jobId: 'not-terminal' };
    };
    const live = wiring({ io });
    let generations = 0;
    const { result, dir } = await synthesize(t, live, { provider: async () => { generations++; return source('live-unknown'); } });
    assert.equal(result.kind, 'synthesis_failed');
    assert.equal(result.fatal, true);
    assert.equal(result.attempts, 1);
    assert.equal(generations, 1);
    assert.match(result.failures[0].reason, /outcome unknown/);
    assert.equal(actCount(io), 1);
    assert.deepEqual(live.events, ['before']);
    assert.deepEqual(await readdir(dir), []);
    await assert.rejects(live.verifyCandidate({ skill: sandboxSkill(source('after-unknown'), ops), advertisedOps: ops }), error => error.fatal === true);
    assert.equal(actCount(io), 1);
  });
}

for (const cleanup of [() => false, () => { throw new Error('cleanup transport lost'); }]) {
  test('unverified or throwing cleanup is fatal and cannot generate a repair', async t => {
    const live = wiring({ cleanup, verifyExpectedDelta: () => false });
    let generations = 0;
    const { result, dir } = await synthesize(t, live, { provider: async () => { generations++; return source('live-bad-cleanup'); } });
    assert.equal(result.kind, 'synthesis_failed');
    assert.equal(result.fatal, true);
    assert.equal(result.attempts, 1);
    assert.equal(generations, 1);
    assert.match(result.failures[0].reason, /live cleanup failed/);
    assert.equal(live.events.filter(e => e === 'cleanup').length, 1);
    assert.deepEqual(await readdir(dir), []);
  });
}

test('failed terminal receipt is cleaned before any later action or objective verification', async t => {
  const io = new FixtureAide();
  io.failures.push({ status: 'failed', code: 'no_path', note: '', evidence: {} });
  const live = wiring({ io });
  const { result } = await synthesize(t, live);
  assert.equal(result.kind, 'synthesized', JSON.stringify(result));
  assert.equal(result.attempts, 2);
  assert.deepEqual(live.events, ['before', 'cleanup', 'before', 'after', 'objective']);
});

test('done without an action receipt cannot qualify even a true objective', async t => {
  const live = wiring({ verifyExpectedDelta: () => true });
  const { result, dir } = await synthesize(t, live, { provider: async () => source('live-noop', 7, 'return {done:true};'), maxAttempts: 1 });
  assert.equal(result.kind, 'synthesis_failed');
  assert.match(result.failures[0].reason, /no successful action receipt/);
  assert.equal(actCount(live.io), 0);
  assert.deepEqual(live.events, ['before', 'cleanup']);
  assert.deepEqual(await readdir(dir), []);
});

test('post-action observation and host snapshot must be fresh, not receipt position', async t => {
  const io = new FixtureAide(), original = io.act.bind(io);
  io.act = async (...args) => {
    const receipt = structuredClone(await original(...args));
    io.position.x = 6; // Authoritative read disagrees with the truthful earlier receipt.
    return receipt;
  };
  const live = wiring({ io, verifyExpectedDelta: ({ after, observation, receipts }) => {
    assert.equal(receipts[0].receipt.evidence.pos.x, 7);
    assert.equal(after.position.x, 6);
    assert.equal(observation.own.pos.x, 6);
    return false;
  } });
  const { result } = await synthesize(t, live, { maxAttempts: 1 });
  assert.equal(result.kind, 'synthesis_failed');
  assert.match(result.failures[0].reason, /ExpectedDelta/);
});

test('publication failure after live success is fatal, not another world trial', async t => {
  const root = await directory(t), notDirectory = join(root, 'file');
  await writeFile(notDirectory, 'not a directory');
  const live = wiring();
  let generations = 0;
  const result = await synthesizeSkill({
    advertisedOps: ops, provider: async () => { generations++; return source('live-save-fails'); },
    verifyCandidate: live.verifyCandidate, synthesizedDir: notDirectory, maxAttempts: 3,
  });
  assert.equal(result.kind, 'synthesis_failed');
  assert.equal(result.fatal, true);
  assert.equal(result.failures[0].stage, 'publication');
  assert.equal(generations, 1);
  assert.equal(actCount(live.io), 1);
});

test('live verifier requires trusted wiring and bounds', () => {
  for (const maxTrials of [0, 4, 1.5]) {
    assert.throws(() => createLiveTrialVerifier({ io: new FixtureAide(), config, port: wiring().port, maxTrials }), /maxTrials/);
  }
  assert.throws(() => createLiveTrialVerifier({ config, port: wiring().port }), /IO requires/);
  assert.throws(() => createLiveTrialVerifier({ io: new FixtureAide(), config, port: {} }), /port requires/);
  assert.ok(new LiveTrialError('known') instanceof Error);
});

test('a successful verifier cannot be reused to mutate the completed request again', async () => {
  const live = wiring();
  const candidate = { skill: sandboxSkill(source('live-once'), ops), advertisedOps: ops };
  assert.equal((await live.verifyCandidate(candidate)).status, 'done');
  await assert.rejects(live.verifyCandidate(candidate), error => error.fatal === true);
  assert.equal(actCount(live.io), 1);
});

test('concurrent verification cannot acquire a second body mutation', async () => {
  let release, reached;
  const waiting = new Promise(resolve => { reached = resolve; });
  const baseline = new Promise(resolve => { release = resolve; });
  const live = wiring({ snapshot: async ({ phase }) => {
    if (phase === 'before') { reached(); await baseline; }
    return { position: structuredClone(live.io.position) };
  } });
  const candidate = { skill: sandboxSkill(source('live-exclusive'), ops), advertisedOps: ops };
  const pending = live.verifyCandidate(candidate);
  await waiting;
  await assert.rejects(live.verifyCandidate(candidate), error => error.fatal === true);
  assert.equal(actCount(live.io), 0);
  release();
  assert.equal((await pending).status, 'done');
  assert.equal(actCount(live.io), 1);
});
