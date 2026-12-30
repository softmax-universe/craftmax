// Explicit review aid only; never run by the test suite or package scripts.
// Review the diff of classifications, invocation identities and import routes.
// Snapshot refresh is NOT evidence that a changed sender is safe.
import {fileURLToPath} from 'node:url';
import {audit, buildCensus, loadSnapshots, snapshot, writeSnapshots} from './send-site-census.mjs';
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && !['--check', '--write-reviewed-snapshot'].includes(args[0]))) {
  throw new Error('expected --check, --write-reviewed-snapshot or no argument');
}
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
if (args[0] === '--check') {
  const errors = audit(census, loadSnapshots());
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  }
} else if (args[0] === '--write-reviewed-snapshot') {
  writeSnapshots(reviewed);
}
