// Explicit fixture authoring only; tests never write recordings. No live model.
import {mkdir,writeFile} from 'node:fs/promises';
import {canonicalJSON,recordingKey} from '../../minds/model-port/index.js';
import {requestFor,replanFor} from './observation-cases.mjs';
const directory=new URL('./recordings/',import.meta.url);
await mkdir(directory,{recursive:true});
const request=requestFor().actions[0].payload,reply={type:'answer',topic:'status'};
await writeFile(new URL(`${recordingKey(request)}.json`,directory),canonicalJSON({version:1,request,reply})+'\n');
for(const stuck of [false,true]){
  const request=replanFor(null,'chat',stuck).actions.find(a=>a.kind==='llm.complete').payload;
  await writeFile(new URL(`${recordingKey(request)}.json`,directory),canonicalJSON({version:1,request,reply:{plan:[]}})+'\n');
}
console.log('Authored 3 synthetic redteam baseline replies; all stripped attacks must match their exact requests.');
