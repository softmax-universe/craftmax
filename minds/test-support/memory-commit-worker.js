import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { HelperRuntime } from '../memory/index.js';
const [root, killAt = '0'] = process.argv.slice(2);
const runtime = new HelperRuntime(root, 'commit-helper', {authorId:'p_owner'});
let operations = 0;
for (const name of ['mkdirSync', 'writeFileSync', 'fsyncSync', 'renameSync', 'rmSync']) {
  const original = fs[name];
  fs[name] = function (...args) {
    const out = original.apply(this, args);
    if (++operations === Number(killAt)) process.kill(process.pid, 'SIGKILL');
    return out;
  };
}
syncBuiltinESMExports();
runtime.rememberPreference('reply-style', 'brief');
console.log(operations);
