// @ts-check
// Reference-fixture placeholders shared with the Java endpoint, never the host server's policy.
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
export const referenceLimits = Object.freeze(JSON.parse(readFileSync(new URL('../../spec/v0.1/reference-limits.json', import.meta.url), 'utf8')));
export function checkedLimits(overrides = {}) {
  if (Object.keys(overrides).some(k => !Object.hasOwn(referenceLimits, k))) throw new Error('unknown limit');
  const limits = { ...referenceLimits, ...overrides };
  if (Object.values(limits).some(n => !Number.isSafeInteger(n) || n < 1)
      || limits.state_bytes_max < 8192 || limits.state_bytes_max > 65536 || limits.state_per_s_max > 20) throw new Error('invalid action/state limits');
  return Object.freeze(limits);
}
export function actionAdmission(limits, now = () => performance.now()) {
  const connection = [], bodies = new Map();
  return body => {
    const at = now();
    const expire = q => { while (q.length && at - q[0] >= 1000) q.shift(); };
    expire(connection);
    for (const [key, q] of bodies) { expire(q); if (!q.length) bodies.delete(key); }
    const q = bodies.get(body) ?? [];
    const retry = Math.max(0,
      connection.length >= limits.actions_per_s_connection ? connection[0] + 1000 - at : 0,
      q.length >= limits.actions_per_s_body ? q[0] + 1000 - at : 0);
    if (retry > 0) return { status: 'rejected', code: 'rate_limited', note: 'rolling-second action limit', evidence: { retry_after_ms: Math.ceil(retry) } };
    connection.push(at); q.push(at); bodies.set(body, q);
    return null;
  };
}
// Cap the complete UTF-8 event, not its data alone. Never mutate producer data.
export function capState(message, cap) {
  const n = structuredClone(message), d = n.params.data;
  const bytes = () => Buffer.byteLength(JSON.stringify(n));
  if (bytes() <= cap && d.scan.length <= 4096 && d.near.length <= 4096 && d.entities.length <= 256) return n;
  d.truncated = true;
  const distance = p => (p.x-d.pos.x)**2 + (p.y-d.pos.y)**2 + (p.z-d.pos.z)**2;
  d.scan.sort((a,b) => distance(a.pos)-distance(b.pos));
  // Schema count bounds are additional to (not substitutes for) the byte cap.
  d.scan = d.scan.slice(0,4096); d.near = d.near.slice(0,4096); d.entities = d.entities.slice(0,256);
  for (const key of ['scan','entities','near']) {
    const original = d[key]; let lo = 0, hi = original.length;
    while (lo < hi) {
      const mid = Math.ceil((lo+hi)/2); d[key] = original.slice(0,mid);
      if (bytes() <= cap) lo = mid; else hi = mid-1;
    }
    d[key] = original.slice(0,lo);
    if (bytes() <= cap) return n;
  }
  throw new Error('mandatory state exceeds byte cap');
}
