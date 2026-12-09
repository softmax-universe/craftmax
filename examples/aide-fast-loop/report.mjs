// Pure fail-closed acceptance; a short smoke is never the five-minute proof.
export function percentile95(values) {
  if (!values.length || values.some(x => !Number.isFinite(x) || x < 0)) throw Error('invalid latency samples');
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.ceil(ordered.length * 0.95) - 1];
}
export function assess(report) {
  const errors = [];
  const perCommand = {};
  for (const name of ['mc_follow', 'mc_stop', 'mc_dig']) {
    const samples = report.samples.filter(s => s.name === name);
    if (samples.length < 20) errors.push(`${name}: need at least 20 samples`);
    if (samples.some(s => !s.confirmed)) errors.push(`${name}: unconfirmed/refused action`);
    try {
      const p95Ms = percentile95(samples.map(s => s.latencyMs));
      perCommand[name] = { count: samples.length, p95Ms };
      if (p95Ms >= 1000) errors.push(`${name}: p95 must be strictly below 1000ms`);
    } catch { errors.push(`${name}: invalid/missing latency`); }
  }
  if (report.samples.length !== 60) errors.push('need exactly 60 measured commands (20 per operation)');
  if (!Number.isFinite(report.idle?.durationMs) || report.idle.durationMs < 300_000) errors.push('need at least 300 seconds idle');
  for (const key of ['disconnects', 'registrationChanges', 'registrations', 'actions']) {
    if (report.idle?.[key] !== 0) errors.push(`idle ${key} must be zero`);
  }
  if (!Number.isInteger(report.idle?.pongs) || report.idle.pongs < 20) errors.push('missing idle heartbeat evidence');
  if (report.builderWakes !== 0 || report.modelCalls !== 0) errors.push('known path woke builder/model');
  if (report.errors.length) errors.push(...report.errors);
  return { passed: errors.length === 0, errors, perCommand };
}
