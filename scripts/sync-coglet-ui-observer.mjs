#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const pin = JSON.parse(readFileSync(new URL('scripts/coglet-ui-observer-upstream.json', root)));
const checkout = process.argv[2];
// With a checkout, recover pinned bytes from Git. Without one, verify offline.
const verified = Object.entries(pin.files).map(([path, { source, sha256 }]) => {
  const destination = new URL(path, root);
  const bytes = checkout
    ? execFileSync('git', ['-C', checkout, 'show', `${pin.commit}:${source}`])
    : readFileSync(destination);
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw Error(`Coglet pin mismatch: ${path}`);
  return [destination, bytes];
});
if (checkout) for (const [destination, bytes] of verified) writeFileSync(destination, bytes);
console.log(`Verified ${verified.length} Coglet files at ${pin.commit}`);
