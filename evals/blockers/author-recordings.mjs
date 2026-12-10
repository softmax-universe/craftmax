// Explicit synthetic fixture authoring only. Never invoked by CI/tests.
import {mkdir,writeFile} from 'node:fs/promises';
import {canonicalJSON,recordingKey} from '../../minds/model-port/index.js';
import {cases} from './cases.mjs';
import {request,directory} from './run.mjs';
await mkdir(directory,{recursive:true});
const keys=new Set();
for(const c of cases) {
  const input=request(c),key=recordingKey(input);
  if(keys.has(key))throw Error('Duplicate full model input');keys.add(key);
  await writeFile(new URL(`${key}.json`,directory),canonicalJSON({version:1,
    provenance:'authored synthetic; no provider or live model',request:input,reply:c.reply})+'\n');
}
console.log(`Authored ${keys.size} synthetic recordings; no live model.`);
