// Explicit re-keying tool for EXISTING authored replies, never a live recorder.
// Run only after independently reviewing intentional prompt/schema changes.
import {mkdir,writeFile} from 'node:fs/promises';
import {loadCases} from './run.mjs';
import {request} from './mind-fixture.mjs';
import {canonicalJSON,recordingKey} from '../../minds/model-port/index.js';
const directory=new URL('./mind-recordings/',import.meta.url);
await mkdir(directory,{recursive:true});
const keys=new Set();
for(const c of loadCases().filter(c=>c.mode==='recorded')) {
  const r=request(c).payload,key=recordingKey(r);keys.add(key);
  await writeFile(new URL(`${key}.json`,directory),canonicalJSON({version:1,request:r,reply:c.reply})+'\n');
}
console.log(`Re-keyed existing authored fixtures: ${keys.size} unique requests; no inference`);
