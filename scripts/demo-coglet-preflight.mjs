// Fail before a download, server launch or native state initialization.
import { accessSync, constants, readFileSync, readdirSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
const root = fileURLToPath(new URL('../', import.meta.url));
export function schemaParity(spec, installedSpec) {
  const files = directory => readdirSync(directory, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? files(join(directory, e.name)) : e.name.endsWith('.json') ? [join(directory, e.name)] : []);
  const catalog = directory => new Map(files(directory).map(file =>
    [relative(directory, file), JSON.parse(readFileSync(file, 'utf8'))]));
  const expected = catalog(spec), actual = catalog(installedSpec);
  if (expected.size !== actual.size || [...expected].some(([name, value]) => !isDeepStrictEqual(value, actual.get(name))))
    throw Error('@softmax/craftmax-client schema parity failed; run npm --prefix driver ci (including prepare)');
}
export async function preflight(env = process.env) {
  if (Number(process.versions.node.split('.')[0]) < 22) throw Error('Node >=22 required');
  if (!env.OPENAI_API_KEY?.trim()) throw Error('OPENAI_API_KEY required for inference and voice');
  if (!(env.CRAFTMAX_SLOW_MODEL ?? env.LLM_MODEL ?? env.OPENAI_MODEL ?? env.OPENROUTER_API_KEY)?.trim()) throw Error('LLM_MODEL or CRAFTMAX_SLOW_MODEL required');
  if (!/^[a-zA-Z0-9_]{1,16}$/.test(env.CRAFTMAX_PLAYER ?? '')) throw Error('CRAFTMAX_PLAYER required (local offline-mode login name)');
  const port = Number(env.COMMAND_DECK_PORT ?? 25800);
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw Error('Invalid COMMAND_DECK_PORT');
  const require = createRequire(new URL('../driver/package.json', import.meta.url));
  const schema = await import(pathToFileURL(require.resolve('@softmax/craftmax-client/schema')));
  schemaParity(join(root, 'spec/v0.1'), schema.SPEC_DIR);
  // The actual connector and model dependencies must be importable, not just directories.
  await import('../connector/index.mjs');
  await import('../examples/aide-command-deck/native-models.mjs');
  accessSync(resolve(env.COGLET_BIN ?? join(root, 'examples/coglet-companion/target/release/craftmax-coglet-companion')), constants.X_OK);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  preflight().then(() => console.log('Native demo preflight passed (inference, voice, SDK schema parity, runtime).'))
    .catch(error => { console.error(`demo-coglet: ${error.message}`); process.exitCode = 1; });
}
