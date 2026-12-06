// Trusted driver-side spatial projection. No prompt, owner prose or model output.
import { hash } from '../timeline/journal.mjs';
const exact = (v, keys) => v && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v,k));
export const cellKey = p => `${p.x},${p.y},${p.z}`;
export function planData(value) {
  if (!exact(value,['job_id','cells']) || typeof value.job_id !== 'string' || !/^[a-f0-9]{64}$/.test(value.job_id) ||
      !Array.isArray(value.cells) || !value.cells.length || value.cells.length > 4096) throw Error('invalid spatial plan');
  const seen = new Set();
  const cells = value.cells.map(c => {
    if (!exact(c,['x','y','z','block']) || !['x','y','z'].every(k => Number.isSafeInteger(c[k]) && Math.abs(c[k]) <= 30000000) ||
        typeof c.block !== 'string' || !/^minecraft:[a-z0-9_]{1,100}$/.test(c.block) || seen.has(cellKey(c))) throw Error('invalid spatial cell');
    seen.add(cellKey(c));
    return {x:c.x,y:c.y,z:c.z,block:c.block};
  });
  return {job_id:value.job_id,cells};
}
/** Call only after accepting a trusted typed plan. The same projection is hashed
 * by WireLog and written to this sibling journal; WireLog privacy is unchanged.
 * job_id is fingerprinted here, never free text. Persist record privately.
 */
export function recordPlan(log, trigger, {job_id,cells}) {
  const data = planData({job_id:hash(job_id),cells});
  const trace = log.decision(trigger,data);
  return {trace,record:{version:1,kind:'spatial-plan',session:trace.session,body:trace.body,
    cause_seq:trace.seq,...data,plan_sha256:hash(data)}};
}
export function validatePlans(records, rows) {
  if (!Array.isArray(records) || records.length > 10000) throw Error('invalid plan journal');
  const index = new Map(rows.map((row,i) => [JSON.stringify([row.session,row.seq]),{row,index:i}]));
  const seen = new Set();
  return records.map(record => {
    if (!exact(record,['version','kind','session','body','cause_seq','job_id','cells','plan_sha256']) ||
        record.version !== 1 || record.kind !== 'spatial-plan') throw Error('invalid plan record');
    const data = planData({job_id:record.job_id,cells:record.cells});
    const key = JSON.stringify([record.session,record.cause_seq]), entry = index.get(key);
    if (!entry || seen.has(key) || entry.row.kind !== 'decision' || entry.row.body !== record.body ||
        record.plan_sha256 !== hash(data) || entry.row.payload.data.sha256 !== record.plan_sha256) throw Error('plan decision mismatch');
    seen.add(key);
    return {...record,index:entry.index,server:entry.row.server,generation:entry.row.generation};
  }).sort((a,b) => a.index-b.index);
}
