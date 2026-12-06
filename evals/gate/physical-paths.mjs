#!/usr/bin/env node
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

// Skip only known prose paths. Unknown/new runtime paths fail safe to execution.
// stories.md is executable catalog input, despite living under docs/.
export function needsPhysical(paths) {
  return paths.some(p => p === 'docs/stories.md' ||
    !(/^(docs\/.*\.md|(?:README|OPTIMIZE|AGENTS)\.md|\.repopt\/notes\/[^/]+\.md)$/.test(p)));
}
export function changedPaths(base, head) {
  if (!base || !head) throw Error('physical path selection requires base and head');
  return execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', `${base}...${head}`],
    {encoding:'utf8'}).split('\0').filter(Boolean);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const paths = changedPaths(process.argv[2], process.argv[3]);
  console.log(`physical=${needsPhysical(paths)}`);
}
