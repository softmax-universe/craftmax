// Explicit review aid only; never run by the test suite or package scripts.
// Review the diff of classifications, invocation identities and import routes.
// Snapshot refresh is NOT evidence that a changed sender is safe.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {buildCensus, snapshot} from './send-site-census.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
const census = buildCensus(root);
if (census.errors.length) throw new Error(census.errors.join('\n'));
const reviewed = snapshot(census);
const counts = [...census.modules.values()].reduce((out, module) => {
  out[module.classification] = (out[module.classification] ?? 0) + 1;
  return out;
}, {});
console.log(JSON.stringify({parser: census.parserVersion, modules: census.modules.size,
  reachable: census.reachable.size, snapshotted: Object.keys(reviewed).length,
  invocations: Object.values(reviewed).reduce((n, module) => n + module.callCount, 0), classifications: counts}, null, 2));
if (process.argv[2] === '--write-reviewed-snapshot') {
  fs.writeFileSync(new URL('./send-site-census.snapshot.json', import.meta.url), JSON.stringify(reviewed, null, 2) + '\n');
} else if (process.argv[2]) throw new Error('expected --write-reviewed-snapshot or no argument');
