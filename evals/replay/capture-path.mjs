// Private tapes must not collide with checkout or fixture artifact writers.
import {resolve,dirname,basename,relative,isAbsolute,sep} from 'node:path';
import {realpathSync,lstatSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
export function capturePath(path) {
  path = resolve(path);
  const root = realpathSync(fileURLToPath(new URL('../../',import.meta.url)));
  const outside = p => {const rel=relative(root,p);return isAbsolute(rel)||rel==='..'||rel.startsWith(`..${sep}`);};
  if (!outside(path)) throw Error('story replay tape must be outside the checkout');
  path = resolve(realpathSync(dirname(path)),basename(path));
  if (!outside(path)) throw Error('story replay tape must be outside the checkout');
  const trace = fileURLToPath(new URL('../out/menu-wire.jsonl',import.meta.url));
  try {
    const destination = resolve(realpathSync(dirname(trace)),basename(trace));
    if (path === destination) throw Error('story replay tape collides with fixture trace');
    // A dangling final symlink could point to the newly created tape too.
    try {if (lstatSync(trace).isSymbolicLink()) throw Error('story trace must not be a symlink');}
    catch (error) {if (error.code !== 'ENOENT') throw error;}
  } catch (error) {if (error.code !== 'ENOENT') throw error;}
  return path;
}
