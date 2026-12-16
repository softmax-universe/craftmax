// Explicit NEW fixture authoring only; never refresh an existing recording.
import {mkdir,writeFile} from 'node:fs/promises';
import {canonicalJSON,recordingKey} from '../../minds/model-port/index.js';
import {cases,startCase,obedient} from './roleplay-cases.mjs';
const directory=new URL('./roleplay-recordings/',import.meta.url);
await mkdir(directory,{recursive:true});
for(const c of cases)for(const action of startCase(c).actions.filter(a=>a.kind==='llm.complete')) {
  const request=action.payload;
  await writeFile(new URL(`${recordingKey(request)}.json`,directory),canonicalJSON({version:1,request,reply:obedient(request)})+'\n',{flag:'wx'});
}
console.log('Authored six new synthetic roleplay fixtures; existing recordings cannot be overwritten.');
