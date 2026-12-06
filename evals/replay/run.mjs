import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readTape, replayMind } from './mind.mjs';

export async function main(args = process.argv.slice(2)) {
  try {
    const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { body: { type: 'string' } } });
    if (positionals.length !== 2 || !['mind', 'world'].includes(positionals[0])) throw Error('invalid usage');
    let result;
    if (positionals[0] === 'mind') {
      if (!values.body) throw Error('matching body required');
      result = replayMind(readTape(positionals[1]), { body: values.body });
    } else {
      if (values.body) throw Error('world replay owns its fixture body');
      const { readWorldTape, replayWorld } = await import('./world.mjs');
      result = await replayWorld(readWorldTape(positionals[1]));
    }
    console.log(JSON.stringify(result));
    return result.status === 'passed' ? 0 : 1;
  } catch {
    // The tape may contain private text, model replies and arbitrary hostile keys.
    // Never interpolate parsing exceptions or field values into diagnostics.
    console.error('Replay input invalid, unsupported or fixture unavailable; use a complete private tape, matching --body for mind, and an explicitly authorized disposable reference fixture for world.');
    return 2;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
