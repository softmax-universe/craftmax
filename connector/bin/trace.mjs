#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { traceRecords } from '../wire-log.mjs';
try {
  const [path, id, ...extra] = process.argv.slice(2);
  if (!path || !id || extra.length) throw Error('usage: node connector/bin/trace.mjs LOG ACTION_ID');
  const text = readFileSync(path, 'utf8');
  if (!text.endsWith('\n')) throw Error('incomplete wire log tail');
  const rows = text.trim().split('\n').filter(Boolean).map(JSON.parse);
  for (const row of traceRecords(rows, id)) console.log(JSON.stringify(row));
} catch (error) { console.error(error.message); process.exitCode = 1; }
