// Host configuration loader; reusable static model I/O lives in port.js.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DEFAULT_RECORDINGS, recordedBackend, scriptedBackend, liveBackend, createModelPort } from './port.js';
export * from './port.js';

/** Configuration is supplied by the host, never by mind events or the repository.
 * CRAFTMAX_MODEL_BACKEND=live CRAFTMAX_MODEL_ADAPTER=/absolute/adapter.mjs
 * selects an external ESM module exporting default { complete(request) }.
 */
export async function modelPortFromConfig({ env = process.env, config = {}, scripted, adapter } = {}) {
  const mode = config.backend ?? env.CRAFTMAX_MODEL_BACKEND ?? 'recorded';
  const directory = config.recordings ?? env.CRAFTMAX_MODEL_RECORDINGS ?? DEFAULT_RECORDINGS;
  const flag = config.record ?? env.CRAFTMAX_MODEL_RECORD ?? false;
  if (![true, false, '1', '0'].includes(flag)) throw new TypeError('record must be a boolean or 1/0');
  const record = flag === true || flag === '1';
  let backend;
  if (mode === 'recorded') backend = recordedBackend({ directory });
  else if (mode === 'scripted') backend = scriptedBackend(scripted);
  else if (mode === 'live') {
    const modulePath = config.adapter ?? env.CRAFTMAX_MODEL_ADAPTER;
    if (!adapter && modulePath) {
      // Host-only local module path: do not import network URLs.
      adapter = (await import(pathToFileURL(resolve(modulePath)).href)).default;
    }
    backend = liveBackend(adapter);
  } else throw new TypeError(`Unknown model backend: ${mode}`);
  return createModelPort({ backend, record, directory, mode, routeReasoning: config.routeReasoning, usageLogger:config.usageLogger,
    inactivityTimeoutMs: config.inactivityTimeoutMs, maxWallMs: config.maxWallMs, clock: config.clock });
}