#!/usr/bin/env node
// Owns only the optional upstream presentation bridge, never the resident daemon.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch } from '../examples/flightdeck/run.mjs';

export async function pairSoftmax(env = process.env) {
  const device = env.SOFTMAX_DEVICE_ID;
  if (!/^[0-9a-f]{64}$/.test(device ?? '')) throw Error('SOFTMAX_DEVICE_ID required (Settings > Connections device identity)');
  if (!env.SOFTMAX_BRIDGE_BIN) throw Error('SOFTMAX_BRIDGE_BIN required (upstream softmax-conversation-bridge executable)');
  const deck = await launch(env);
  const child = spawn(env.SOFTMAX_BRIDGE_BIN, [device, deck.origin], { stdio: ['ignore','pipe','inherit'], env });
  const lines = createInterface({ input: child.stdout });
  let closed;
  const close = () => closed ??= (async () => { lines.close(); child.kill('SIGTERM'); await deck.close(); })();
  child.once('exit', () => { void close(); });
  try {
    const pairing = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Softmax bridge pairing timeout')),10000);
      timer.unref();
      const fail = () => { clearTimeout(timer); reject(Error('Softmax bridge exited before pairing')); };
      child.once('error',fail); child.once('exit',fail);
      lines.once('line', line => {
        clearTimeout(timer); child.off('error',fail); child.off('exit',fail);
        try {
          const value = JSON.parse(line);
          if (!/^[0-9a-f]{64}$/.test(value.hub ?? '') || value.device !== device || !Array.isArray(value.addresses) || !value.addresses.length || value.addresses.some(a => !/^127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(a))) throw Error('Invalid upstream pairing');
          resolve(value);
        } catch (error) { reject(error); }
      });
    });
    console.log('Softmax.app > Settings > Connections > Pair router:');
    console.log(JSON.stringify(pairing));
    return { ...deck, pairing, close };
  } catch (error) { await close(); throw error; }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  pairSoftmax().then(session => {
    for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => session.close());
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}
