#!/usr/bin/env node
// Pairing view only: the coglet runtime owns FacePresenceHost; no bridge or Flightdeck is involved.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function pairSoftmax(env = process.env) {
  const device = env.SOFTMAX_DEVICE_ID;
  if (!/^[0-9a-f]{64}$/.test(device ?? '')) throw Error('SOFTMAX_DEVICE_ID required (Settings > Connections device identity)');
  const origin = env.COGLET_DAEMON_URL;
  if (!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(origin ?? '')) throw Error('COGLET_DAEMON_URL required (loopback coglet runtime origin)');
  const deadline = Date.now() + 10_000;
  let pairing;
  while (!pairing) {
    try {
      const response = await fetch(`${origin}/api/overview`, { signal: AbortSignal.timeout(1000) });
      const value = (await response.json()).face_pairing ?? null;
      if (response.ok && value?.device === device) pairing = value;
    } catch { /* runtime may still be starting */ }
    if (!pairing) {
      if (Date.now() > deadline) throw Error('Softmax pairing timeout (runtime did not report face_pairing for SOFTMAX_DEVICE_ID)');
      await new Promise(done => setTimeout(done, 100));
    }
  }
  console.log('Softmax.app > Settings > Connections > Pair router:');
  console.log(JSON.stringify(pairing));
  return { origin, pairing, close: async () => {} };
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  pairSoftmax().catch(error => { console.error(error.message); process.exitCode = 1; });
}
