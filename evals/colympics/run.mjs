#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { loadCatalog, listEvents } from './catalog.mjs';

export function main(args = process.argv.slice(2)) {
  if (args.length !== 1 || args[0] !== '--list') {
    throw new Error('Catalog only: supply exactly --list; execution arguments are unsupported');
  }
  for (const event of listEvents(loadCatalog())) {
    console.log(`${event.id} — ${event.status} — ${event.timeLimitSeconds}s` +
      (event.missing.length ? ` — ${event.missing.join('; ')}` : ''));
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
