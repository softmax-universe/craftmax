import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// Keep shipped suites explicit. Every client-policy entry must be reclassified
// when a new suite lands; a stale manifest must not silently lose coverage.
export const SUITES = Object.freeze(['connection', 'bodies', 'results', 'movement', 'blocks', 'sight', 'talk', 'kill', 'reconnect', 'containers', 'pointing', 'menu', 'villager', 'optional', 'haul', 'build', 'mine', 'limits', 'opening', 'away', 'border', 'golem', 'faults', 'mcp', 'examples', 'wire-log', 'restart']);
export const CLIENT_REQUIRED = Object.freeze(['connection', 'results', 'movement', 'blocks', 'containers', 'reconnect']);

function object(value, keys, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(k => !keys.includes(k)) || keys.some(k => !Object.hasOwn(value, k))) {
    throw new Error(`${label}: expected only ${keys.join(', ')}`);
  }
}

export function validateClientPolicy(policy) {
  object(policy, ['version', 'profile', 'run', 'skip'], 'suite policy');
  if (policy.version !== 1 || policy.profile !== 'client-adapter') throw new Error('suite policy: unsupported version/profile');
  if (!Array.isArray(policy.run) || !Array.isArray(policy.skip)) throw new Error('suite policy: run and skip must be arrays');
  const seen = new Set();
  function add(suite) {
    if (!SUITES.includes(suite)) throw new Error(`suite policy: unknown suite ${JSON.stringify(suite)}`);
    if (seen.has(suite)) throw new Error(`suite policy: duplicate suite ${suite}`);
    seen.add(suite);
  }
  for (const suite of policy.run) add(suite);
  for (const entry of policy.skip) {
    object(entry, ['suite', 'reason'], 'suite policy skip');
    add(entry.suite);
    if (CLIENT_REQUIRED.includes(entry.suite)) throw new Error(`suite policy: cannot skip required client suite ${entry.suite}`);
    if (typeof entry.reason !== 'string' || !entry.reason.trim() || entry.reason !== entry.reason.trim() ||
        entry.reason.length > 500 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(entry.reason)) {
      throw new Error(`suite policy: ${entry.suite} needs a nonempty single-line reason (max 500 characters)`);
    }
  }
  for (const suite of CLIENT_REQUIRED) if (!policy.run.includes(suite)) throw new Error(`suite policy: missing required client suite ${suite}`);
  const missing = SUITES.filter(s => !seen.has(s));
  if (missing.length) throw new Error(`suite policy: unclassified suites: ${missing.join(', ')}`);
  // Return a new snapshot; callers cannot change the validated input afterward.
  return {
    run: SUITES.filter(s => policy.run.includes(s)),
    skip: SUITES.filter(s => policy.skip.some(e => e.suite === s)).map(s => ({ ...policy.skip.find(e => e.suite === s) })),
  };
}

export function loadSuitePlan(configPath, requested = []) {
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  let policy = null, policyPath = null;
  if (Object.hasOwn(config, 'suite_policy')) {
    if (typeof config.suite_policy !== 'string' || !config.suite_policy.trim()) throw new Error('suite_policy must name a file');
    policyPath = resolve(dirname(configPath), config.suite_policy);
    policy = validateClientPolicy(JSON.parse(readFileSync(policyPath, 'utf8')));
  }
  const transport = process.env.CRAFTMAX_TRANSPORT ?? config.transport ?? 'ws';
  const auth = process.env.ADAPTER_AUTH ?? config.auth ?? 'token';
  const transportSkips = (transport !== 'ws' || auth !== 'token') && SUITES.includes('wire-log') ? [{
    suite: 'wire-log', reason: 'Connector file-log integration uses the owned loopback ws/token reference fixture; TLS, WSS and mTLS use separate transport suites.'
  }] : [];
  for (const suite of requested) {
    if (!SUITES.includes(suite)) throw new Error(`unknown suite ${suite}`);
    if (transportSkips.some(e => e.suite === suite)) throw new Error(`suite ${suite} requires the ws/token reference fixture`);
    if (policy?.skip.some(e => e.suite === suite)) throw new Error(`suite ${suite} is skipped by policy; update the checked-in policy before enabling it`);
  }
  const available = (policy?.run ?? [...SUITES]).filter(s => !transportSkips.some(e => e.suite === s));
  const selected = requested.length ? available.filter(s => requested.includes(s)) : available;
  const skip = [...(policy?.skip ?? [])];
  for (const entry of transportSkips) if (!skip.some(e => e.suite === entry.suite)) skip.push(entry);
  return { policyPath, selected, skip, notSelected: available.filter(s => !selected.includes(s)) };
}

export function formatSuitePlan(plan, { planOnly = false } = {}) {
  return [
    planOnly ? 'CONFORMANCE PLAN ONLY - no suites executed; not acceptance evidence' : 'CONFORMANCE SUITE PLAN - execution follows; this is not a test result',
    `suite policy: ${plan.policyPath ?? 'none (all shipped suites enabled)'}`,
    ...(plan.policyPath ? [`required client suites: ${CLIENT_REQUIRED.join(', ')}`] : []),
    `selected suites (${plan.selected.length}): ${plan.selected.join(', ')}`,
    `policy skips (${plan.skip.length}):`,
    ...plan.skip.map(({ suite, reason }) => `SKIP ${suite}: ${reason}`),
    `not selected by --suite (${plan.notSelected.length}): ${plan.notSelected.join(', ') || 'none'}`,
    ...(plan.notSelected.length ? ['SUBSET RUN - does not establish full configured conformance'] : []),
  ].join('\n');
}
