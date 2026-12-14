#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { plan, selectEpisodes } from './curriculum.mjs';

export function options(args) {
  const { values } = parseArgs({ args, options: {
    suite: { type: 'string', default: 'standard' }, level: { type: 'string' }, episode: { type: 'string' },
    watch: { type: 'boolean' }, 'dry-run': { type: 'boolean' }, help: { type: 'boolean' },
    origin: { type: 'string', default: 'http://127.0.0.1:25800' },
    output: { type: 'string' }, config: { type: 'string' }, timeout: { type: 'string', default: '180' },
  } });
  const result = { ...values, dryRun: values['dry-run'], timeoutMs: Number(values.timeout) * 1000 };
  if (!Number.isSafeInteger(result.timeoutMs) || result.timeoutMs < 1000 || result.timeoutMs > 3600000)
    throw Error('timeout must be 1..3600 seconds');
  selectEpisodes(result);
  return result;
}
export async function main(args) {
  const opts = options(args);
  if (opts.help) {
    console.log('Usage: run.mjs [--suite quick|standard|full-10x] [--level L0..L7] [--episode id] [--dry-run] [--watch] [--origin http://127.0.0.1:25800] [--output private-dir] [--config module.mjs] [--timeout seconds]');
    return;
  }
  if (opts.dryRun) { console.log(JSON.stringify(plan(opts), null, 2)); return; }
  // Import live dependencies only after planning: dry-run needs no npm installs or credentials.
  const { run } = await import('./runner.mjs');
  const config = opts.config ? (await import(pathToFileURL(resolve(opts.config)).href)).default : {};
  const report = await run(opts, config);
  console.log(JSON.stringify(report, null, 2));
  if (report.status !== 'completed') process.exitCode = 1;
}
if (process.argv[1] && pathToFileURL(realpathSync(resolve(process.argv[1]))).href === import.meta.url) {
  try { await main(process.argv.slice(2)); }
  catch (error) { console.error(`pip-curriculum: ${error.message}`); process.exitCode = 1; }
}