// Explicit authored-fixture tool, never run by CI. No live model calls.
import {mkdir,writeFile} from 'node:fs/promises';
import {VillageDirector} from '../index.js';
import {createModelPort,recordingKey,canonicalJSON,scriptedBackend} from '../../model-port/index.js';
const directory=new URL('../recordings/',import.meta.url);
await mkdir(directory,{recursive:true});
const lines=['forge','bread','agree','goodbye']; let n=0, time=0;
const port=createModelPort({backend:scriptedBackend(async request=>{
  const reply={line:lines[n++]};
  await writeFile(new URL(`${recordingKey(request)}.json`,directory),canonicalJSON({version:1,request,reply})+'\n');
  return reply;
})});
const director=new VillageDirector({villagers:[{id:'h_tavi',name:'Tavi',x:5,y:78,z:0},{id:'h_mira',name:'Mira',x:0,y:78,z:5}],
  port,now:()=>time,act:async()=>({result:{status:'done',code:'looked',evidence:{}}}),
  speak:async(_body,text)=>({result:{status:'done',code:'shown',evidence:{shown:text,moderation:'passed'}}})});
for(let i=0;i<4;i++){director.setOnlinePlayers(1);director.tick();await director.idle();time+=6_000;}
if(n!==4)throw Error('Expected exactly four authored recordings');
console.log('Wrote four authored village recordings (not provider outputs).');
