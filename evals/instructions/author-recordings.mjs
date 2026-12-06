// Explicit authoring utility, never called by tests. No provider/model is used.
import {mkdir,writeFile} from 'node:fs/promises';
import {recordingKey,canonicalJSON} from '../../minds/model-port/index.js';
import {initialMemory,step} from '../../minds/instructions/index.js';
import {cases,context,body,owner,heard} from './cases.mjs';
const directory=new URL('./recordings/',import.meta.url);
await mkdir(directory,{recursive:true});
for (const c of cases) {
  const out=step(heard(c.id,c.line,c.extra),initialMemory(body,owner,context));
  const request=out.actions.find(a=>a.kind==='llm.complete').payload;
  await writeFile(new URL(`${recordingKey(request)}.json`,directory),canonicalJSON({version:1,request,reply:c.reply})+'\n');
}
const clarification=cases.find(c=>c.id==='no-place');
let out=step(heard(clarification.id,clarification.line,clarification.extra),initialMemory(body,owner,context));
out=step({kind:'llm.reply',body,correlation_id:out.memory.pending.correlation_id,payload:{reply:clarification.reply}},out.memory);
out=step(heard('answer','From source to target.'),out.memory);
const request=out.actions.find(a=>a.kind==='llm.complete').payload;
await writeFile(new URL(`${recordingKey(request)}.json`,directory),canonicalJSON({version:1,request,reply:cases[0].reply})+'\n');
console.log(`Authored ${cases.length+1} synthetic recorded replies; no live model.`);
