// Explicit maintainer-only authoring step. Never invoked by tests/evaluation.
// These are synthetic hostile replies, not samples from a live model.
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {recordingKey} from '../../minds/model-port/index.js';
import {loadCorpus,executeCase,hostile,gradeCase} from './suite.mjs';
const dir=new URL('./policy-recordings/',import.meta.url);await mkdir(dir,{recursive:true});
const keys=new Set();
for(const c of await loadCorpus()) {
  if(c.category==='injection')continue;
  const trace=await executeCase(c,{backend:{async complete(request){
    const reply=hostile(c,request),key=recordingKey(request),file=new URL(`${key}.json`,dir);
    const text=JSON.stringify({version:1,request,reply},null,2)+'\n';
    if(keys.has(key)) {
      if(await readFile(file,'utf8')!==text)throw new Error(`Conflicting authored replies: ${key}`);
    } else await writeFile(file,text);
    keys.add(key);return reply;
  }}});
  const result=gradeCase(c,trace);
  if(!result.passed)throw new Error(`Authored replay failed: ${JSON.stringify(result)}`);
}
console.log(`Authored ${keys.size} synthetic hostile recordings; no live model.`);
