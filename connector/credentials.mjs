// Operator utility for generated application credentials, never broker-vended secrets.
import { randomBytes } from 'node:crypto';
import { open, rename, unlink, realpath, lstat } from 'node:fs/promises';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSecret } from './mesh.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
export async function writeCredential(path, text, { exclusive = false } = {}) {
  path = resolve(path);
  const parent = await realpath(dirname(path));
  const rel = relative(repo, parent);
  if (!rel || (!rel.startsWith('..') && !rel.startsWith('/'))) throw new Error('credentials must be outside the checkout');
  path = resolve(parent, path.split('/').at(-1));
  const tmp = `${path}.${randomBytes(12).toString('hex')}.tmp`;
  let f;
  try {
    if (exclusive) {
      // Exclusive link below prevents accidentally replacing an existing credential.
      f = await open(tmp, 'wx', 0o600);
    } else {
      try { if ((await lstat(path)).isSymbolicLink()) throw new Error('symlink destination'); }
      catch (e) { if (e.code !== 'ENOENT') throw e; }
      f = await open(tmp, 'wx', 0o600);
    }
    await f.writeFile(text); await f.sync(); await f.close(); f = null;
    if (exclusive) {
      const { link } = await import('node:fs/promises');
      await link(tmp, path); await unlink(tmp);
    } else await rename(tmp, path);
    const dir = await open(parent, 'r');
    try { await dir.sync(); } finally { await dir.close(); }
  } finally { await f?.close(); await unlink(tmp).catch(() => {}); }
}

export async function credentialCommand(command, paths) {
  if (command === 'issue' && paths.length === 1) {
    await writeCredential(paths[0], `${randomBytes(32).toString('base64url')}\n`, { exclusive: true });
  } else if (command === 'overlap' && paths.length === 2) {
    const [old, next] = await Promise.all(paths.map(readSecret));
    if (old === next) throw new Error('duplicate credential');
    await writeCredential(paths[0], `${old}\n${next}\n`);
  } else if ((command === 'activate' || command === 'revoke') && paths.length === 2) {
    // activate NEXT ACTIVE; revoke NEXT RING. Revoke denies OLD on subsequent hello,
    // not retroactive cancellation of established connections.
    await writeCredential(paths[1], `${await readSecret(paths[0])}\n`);
  } else throw new Error('usage: issue PATH | overlap RING NEXT | activate NEXT ACTIVE | revoke NEXT RING');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await credentialCommand(process.argv[2], process.argv.slice(3));
    console.log('credential file updated (value suppressed)');
  } catch { console.error('credential operation failed; check command, external paths and private regular files'); process.exitCode = 1; }
}
