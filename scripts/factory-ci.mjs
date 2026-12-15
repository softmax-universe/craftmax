import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const SHARDS = ['offline', 'build', 'flightdeck', 'native', 'paper'];
export function relevant(path) {
  return /^(Cargo\.(toml|lock)$|scripts\/coglet_pin\.py$|examples\/(flightdeck|coglet-companion|voice-companion)\/|coglets\/|connector\/|driver\/|adapter\/|spec\/|minds\/|skills\/|demo\/(jdk\.sh|server\.sh|validate-bind\.py)$|scripts\/(factory-ci|test-factory-ci)\.mjs$|\.github\/workflows\/factory-companion\.yml$)/.test(path);
}
export function select(event, base, head, cwd = process.cwd()) {
  if (!['pull_request', 'merge_group'].includes(event)) return true;
  // A missing base or failed merge-base diff must never silently omit qualification.
  try {
    if (!base || !head) return true;
    const paths = execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', `${base}...${head}`], {cwd, encoding: 'utf8'}).split('\0').filter(Boolean);
    return paths.some(relevant);
  } catch { return true; }
}
export function aggregate(needs) {
  if (needs.changes?.result !== 'success') throw new Error('changes did not pass');
  const selected = needs.changes.outputs?.selected;
  if (!['true', 'false'].includes(selected)) throw new Error('missing selection');
  for (const shard of SHARDS) {
    const expected = selected === 'true' ? 'success' : 'skipped';
    if (needs[shard]?.result !== expected) throw new Error(`${shard}: expected ${expected}, got ${needs[shard]?.result ?? 'missing'}`);
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === 'select') console.log(`selected=${select(process.env.EVENT_NAME, process.env.BASE_SHA, process.env.HEAD_SHA)}`);
  else if (process.argv[2] === 'aggregate') {
    aggregate(JSON.parse(process.env.NEEDS_JSON));
    console.log('All applicable Factory companion qualification passed.');
  } else throw new Error('expected select or aggregate');
}
