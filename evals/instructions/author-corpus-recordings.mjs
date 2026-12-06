// Explicit authored fixture generation only. Never invoked by replay/tests/CI.
import {mkdir,writeFile} from 'node:fs/promises';
import {canonicalJSON,recordingKey} from '../../minds/model-port/index.js';
import {loadCases,caseSchema} from './corpus.mjs';
import {executeCase,setupTurn} from './execute.mjs';
const directory=new URL('./corpus-recordings/',import.meta.url);
await mkdir(directory,{recursive:true});
const keys=new Set();
for(const c of await loadCases()) {
  await executeCase(c,async(action,stage)=>{
    const request=action.payload,reply=stage==='prior'?setupTurn(c).reply:c.recorded_reply;
    const key=recordingKey(request);keys.add(key);
    await writeFile(new URL(key+'.json',directory),canonicalJSON({version:1,request,reply})+'\n');
    return {kind:'llm.reply',correlation_id:action.correlation_id,payload:{reply}};
  });
}
await writeFile(new URL('./case.schema.json',import.meta.url),JSON.stringify(caseSchema,null,2)+'\n');
console.log(`Authored ${keys.size} exact-request recordings; no live model or provider.`);
