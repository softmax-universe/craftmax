// Offline compatibility probe; install the candidate in an isolated prefix, not driver dependencies.
// node driver/spike/viewer-support.mjs <prefix>/node_modules/prismarine-viewer
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { MC_VERSION } from '../src/owner.mjs';

const require = createRequire(import.meta.url);
const candidate = resolve(process.argv[2] ?? 'driver/.viewer-probe/node_modules/prismarine-viewer');
const { version } = JSON.parse(readFileSync(resolve(candidate, 'package.json'), 'utf8'));
const { getVersion, supportedVersions } = require(resolve(candidate, 'viewer/lib/version.js'));
const data = require('minecraft-data');
const mapped = getVersion(MC_VERSION);
assert(mapped, 'No renderer version mapping');
const actual = data(MC_VERSION);
const fallback = data(mapped);
const mismatches = Object.values(actual.blocksByStateId).filter((block) =>
  fallback.blocksByStateId[block.minStateId]?.name !== block.name);
const example = actual.blocksByName.stone_bricks;
const stateId = example.minStateId;
const assets = {
  exactBlockStates: existsSync(resolve(candidate, `public/blocksStates/${MC_VERSION}.json`)),
  exactTextures: existsSync(resolve(candidate, `public/textures/${MC_VERSION}.png`)),
  fallbackBlockStates: existsSync(resolve(candidate, `public/blocksStates/${mapped}.json`))
};
// Exercise the published browser chunk worker, not the newly installed Node decoder.
// Disable its render timer; version initialization is synchronous and needs no WebGL.
const sandbox = { self: { AbortController, AbortSignal }, console, performance, setInterval: () => 0 };
vm.runInNewContext(readFileSync(resolve(candidate, 'public/worker.js'), 'utf8'), sandbox);
sandbox.self.onmessage({ data: { type: 'version', version: mapped } });
let workerError;
try {
  sandbox.self.onmessage({ data: { type: 'version', version: MC_VERSION } });
} catch (error) {
  workerError = error.toString();
}
console.log(JSON.stringify({
  bundledWorkerFallback: 'OK',
  bundledWorkerExactError: workerError,
  node: process.version,
  mineflayer: require('mineflayer/package.json').version,
  minecraftData: require('minecraft-data/package.json').version,
  prismarineViewer: version,
  server: MC_VERSION,
  supportedVersions,
  mapped,
  assets,
  example: { stateId, serverBlock: example.name, rendererBlock: fallback.blocksByStateId[stateId]?.name },
  outcome: supportedVersions.includes(MC_VERSION) && assets.exactBlockStates && assets.exactTextures
    ? 'needs-live-render-check' : 'unsupported-exact-version'
}, null, 2));
// This spike records a rejected candidate, not a successful T-VIZ-viewer rendering test.
assert.equal(workerError, `Error: Do not have data for ${MC_VERSION}`);
assert.equal(version, '1.33.0', 'Re-evaluate evidence when the candidate changes');
assert.equal(mapped, '1.21.4');
assert.equal(assets.exactBlockStates, false);
assert.equal(assets.exactTextures, false);
assert.notEqual(fallback.blocksByStateId[stateId]?.name, example.name);
assert(mismatches.length > 0);
