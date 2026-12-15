#!/usr/bin/env node
// Cheap preflight only: exact AST/calls/imports and transitive closure remain
// the responsibility of driver/test/send-site-census.test.mjs. Never write or
// auto-approve snapshots here. Reuse the census's Git-owned source enumeration.
import {fileURLToPath, pathToFileURL} from 'node:url';
import path from 'node:path';
import {collectSources, loadSnapshots, snapshotIncludes} from '../driver/test-support/send-site-census.mjs';

export function checkMembership(root, directory) {
  const reviewed = loadSnapshots(directory);
  return [...collectSources(root).keys()]
    .filter(file => snapshotIncludes(file) && !Object.hasOwn(reviewed, file))
    .map(file => `unreviewed module/capabilities: ${file} (review and register in driver/test-support/send-site-census/${file.split('/')[0]}.json)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const errors = checkMembership(fileURLToPath(new URL('../', import.meta.url)));
  if (errors.length) {
    console.error(errors.join('\n'));
    console.error('Review the new module and refresh only its package snapshot; then run node --test driver/test/send-site-census.test.mjs. Membership alone is not AST approval.');
    process.exitCode = 1;
  } else {
    console.log('send-site membership preflight passed (not an AST/capability audit)');
  }
}
