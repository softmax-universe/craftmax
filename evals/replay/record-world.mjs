import { recordWorld } from './world.mjs';
const args = process.argv.slice(2);
try {
  if (args.length < 1 || args.length > 2) throw Error('usage');
  console.log(JSON.stringify(await recordWorld(args[0], { id: args[1] ?? 'build-floor' })));
} catch {
  console.error('Reference world capture failed; require a new private path, supported case and explicitly authorized disposable fixture.');
  process.exitCode = 2;
}
