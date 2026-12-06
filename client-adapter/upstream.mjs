// Load the real body from an operator-provided, exact, clean upstream checkout.
// No copied primitives, private dependency URL or implicit network fetch at runtime.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
export const COWORLD_COMMIT = '5effc0c6668f554775ab3b50255d4ef414305e9a';

export async function loadUpstream(directory) {
  if (!directory) throw new Error('COWORLD_DIR must name a pinned coworld-minecraft checkout');
  const root = realpathSync(directory);
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  if (realpathSync(git('rev-parse', '--show-toplevel')) !== root) throw new Error('COWORLD_DIR must be the checkout root');
  if (git('rev-parse', 'HEAD') !== COWORLD_COMMIT) throw new Error(`coworld-minecraft must be at ${COWORLD_COMMIT}`);
  // Include staged changes and untracked source: an untracked module can affect ESM
  // resolution too. node_modules remains ignored by the upstream checkout.
  if (git('status', '--porcelain', '--untracked-files=all')) throw new Error('coworld-minecraft checkout must be clean');
  const body = await import(pathToFileURL(resolve(root, 'bot/body.js')).href);
  const obs = await import(pathToFileURL(resolve(root, 'bot/obs.js')).href);
  const placement = await import(pathToFileURL(resolve(root, 'bot/placement-support.js')).href);
  const { mayBreak } = await import(pathToFileURL(resolve(root, 'bot/rails.js')).href);
  const { isHostileTarget, nearOthers } = await import(pathToFileURL(resolve(root, 'bot/skills/rails-shim.js')).href);
  // The body relies on its pinned Mineflayer postinstall protocol fixes too;
  // creating the actor from the observer driver's independent dependency silently
  // loses authoritative same-click window reconciliation.
  const { createBot } = createRequire(resolve(root, 'bot/package.json'))('mineflayer');
  return { ...body, createBot, isHostileTarget, mayBreak, nearOthers, observe: obs.observe, placementSupport: placement.placementSupport, root, commit: COWORLD_COMMIT };
}
